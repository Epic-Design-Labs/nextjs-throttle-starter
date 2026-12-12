import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"

/**
 * The server half of cart ownership is only half the feature. If the browser
 * does not send the proof, every shopper is refused; if it sends the WRONG
 * proof - the previous cart's, during a rebuild - the rebuild itself fails
 * line by line and the buyer silently ends up with an empty server cart.
 *
 * These drive the real store against a recording fetch.
 */

const CART_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const CART_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const HEADER = "x-throttle-cart-token"

interface Call {
  url: string
  method: string
  token: string | undefined
}

let calls: Call[] = []
let respond: (call: Call) => Response

function headerOf(init: RequestInit | undefined): string | undefined {
  const h = (init?.headers ?? {}) as Record<string, string>
  return h[HEADER]
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

async function load() {
  vi.resetModules()
  const mod = await import("@/store/cart")
  return mod.useCartStore
}

/** Wait for the store's fire-and-forget sync queue to settle. */
async function settle(store: { getState: () => { syncing: boolean } }) {
  for (let i = 0; i < 200; i++) {
    await new Promise((r) => setTimeout(r, 0))
    if (!store.getState().syncing) return
  }
  throw new Error("cart sync never settled")
}

const ITEM = {
  variantId: "var-1-1",
  productId: "prod-1",
  name: "Thing",
  variantName: "Default",
  image: { url: "/x.jpg", alt: "x" },
  slug: "thing",
  price: 7999,
}

describe("the browser proves the cart is its own", () => {
  beforeEach(() => {
    calls = []
    const storage = new Map<string, string>()
    const localStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    }
    // zustand's persist middleware resolves storage off `window`, so both.
    vi.stubGlobal("localStorage", localStorage)
    vi.stubGlobal("window", { localStorage })
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      const call = {
        url: String(url),
        method: init?.method ?? "GET",
        token: headerOf(init),
      }
      calls.push(call)
      return Promise.resolve(respond(call))
    })
    // Default: a happy store that minted token-for-A and accepts it.
    respond = (call) => {
      if (call.url.endsWith("/api/throttle/cart")) {
        return json({ cart: { id: CART_A }, cartToken: "token-for-A" }, 201)
      }
      if (call.token !== "token-for-A") {
        return json(
          { error: { code: "cart_not_owned", message: "nope" } },
          403
        )
      }
      return json({ item: { id: "line-1" } }, 201)
    }
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("sends the token on every call that touches a named cart", async () => {
    const store = await load()
    store.getState().addItem(ITEM)
    await settle(store)
    await store.getState().applyDiscountCode("SAVE10")
    await store.getState().removeDiscountCode()
    store.getState().updateQuantity(ITEM.variantId, 3)
    await settle(store)
    store.getState().removeItem(ITEM.variantId)
    await settle(store)

    const named = calls.filter((c) => c.url.includes(`/cart/${CART_A}`))
    expect(named.length).toBeGreaterThanOrEqual(5)
    for (const call of named) expect(call.token).toBe("token-for-A")
  })

  it("stores the token the server minted with the cart", async () => {
    const store = await load()
    store.getState().addItem(ITEM)
    await settle(store)
    expect(store.getState().throttleCartToken).toBe("token-for-A")
  })

  it("rebuilds rather than stranding a cart it cannot prove", async () => {
    // The real case: a cart persisted in localStorage before ownership
    // tokens existed, or one whose token has aged out. The shopper must not
    // see an error - they get a fresh cart carrying their local items.
    const store = await load()
    store.setState({ throttleCartId: CART_B, throttleCartToken: null })
    let created = 0
    respond = (call) => {
      if (call.url.endsWith("/api/throttle/cart")) {
        created++
        return json({ cart: { id: CART_A }, cartToken: "token-for-A" }, 201)
      }
      if (call.token !== "token-for-A") {
        return json({ error: { code: "cart_not_owned", message: "nope" } }, 403)
      }
      return json({ item: { id: "line-1" } }, 201)
    }

    store.getState().addItem(ITEM)
    await settle(store)

    expect(created).toBe(1)
    expect(store.getState().throttleCartId).toBe(CART_A)
    expect(store.getState().throttleCartToken).toBe("token-for-A")
    expect(store.getState().syncError).toBeNull()
    // The item the buyer added is on the new cart, not lost with the old one.
    expect(store.getState().throttleItemIds[ITEM.variantId]).toBe("line-1")
  })

  it("rebuilds on a bare 403 with no body at all", async () => {
    // Not every 403 comes from our own guard with its code attached - a CDN,
    // WAF or reverse proxy in front of the app answers with no JSON body.
    // The status alone has to be enough, or that shopper is stranded with a
    // toast they cannot act on.
    const store = await load()
    store.setState({ throttleCartId: CART_B, throttleCartToken: "stale" })
    respond = (call) => {
      if (call.url.endsWith("/api/throttle/cart")) {
        return json({ cart: { id: CART_A }, cartToken: "token-for-A" }, 201)
      }
      if (call.token !== "token-for-A") return new Response("Forbidden", { status: 403 })
      return json({ item: { id: "line-1" } }, 201)
    }
    store.getState().addItem(ITEM)
    await settle(store)
    expect(store.getState().throttleCartId).toBe(CART_A)
    expect(store.getState().syncError).toBeNull()
  })

  it("rebuilds on an unprovable cart for a quantity change too", async () => {
    const store = await load()
    store.setState({
      throttleCartId: CART_B,
      throttleCartToken: "stale",
      items: [{ ...ITEM, id: ITEM.variantId, quantity: 1, lineTotal: 7999 }],
      throttleItemIds: { [ITEM.variantId]: "old-line" },
    })
    store.getState().updateQuantity(ITEM.variantId, 4)
    await settle(store)
    expect(store.getState().throttleCartId).toBe(CART_A)
    expect(store.getState().syncError).toBeNull()
    // The rebuild carried the quantity the buyer just asked for.
    const added = calls.find((c) => c.url.includes(`/cart/${CART_A}/items`))
    expect(added).toBeTruthy()
    expect(store.getState().items[0].quantity).toBe(4)
  })

  it("rebuilds on an unprovable cart when removing a line", async () => {
    const store = await load()
    store.setState({
      throttleCartId: CART_B,
      throttleCartToken: "stale",
      items: [{ ...ITEM, id: ITEM.variantId, quantity: 1, lineTotal: 7999 }],
      throttleItemIds: { [ITEM.variantId]: "old-line" },
    })
    store.getState().removeItem(ITEM.variantId)
    await settle(store)
    expect(store.getState().throttleCartId).toBe(CART_A)
    expect(store.getState().syncError).toBeNull()
    // Nothing was re-added: the rebuild runs off local items, which no
    // longer contain the removed line.
    expect(calls.some((c) => c.url.includes(`/cart/${CART_A}/items`))).toBe(
      false
    )
  })

  it("a rebuild sends the NEW cart's token, never the old one", async () => {
    // The store still holds the previous cart's token until the swap at the
    // end of recreateCart. Reading it there would fail ownership on every
    // line of the rebuild and leave the buyer with an empty server cart and
    // no error.
    const store = await load()
    store.setState({
      throttleCartId: CART_B,
      throttleCartToken: "token-for-B",
      items: [{ ...ITEM, id: ITEM.variantId, quantity: 2, lineTotal: 15998 }],
    })
    await store.getState().recreateCart()

    const adds = calls.filter((c) => c.url.includes(`/cart/${CART_A}/items`))
    expect(adds.length).toBe(1)
    expect(adds[0].token).toBe("token-for-A")
    expect(calls.some((c) => c.token === "token-for-B")).toBe(false)
    expect(store.getState().throttleItemIds[ITEM.variantId]).toBe("line-1")
  })

  it("rebuilds rather than toasting when a discount hits an unprovable cart", async () => {
    const store = await load()
    store.setState({
      throttleCartId: CART_B,
      throttleCartToken: "stale",
      items: [{ ...ITEM, id: ITEM.variantId, quantity: 1, lineTotal: 7999 }],
    })
    respond = (call) => {
      if (call.url.endsWith("/api/throttle/cart")) {
        return json({ cart: { id: CART_A }, cartToken: "token-for-A" }, 201)
      }
      if (call.token !== "token-for-A") {
        return json({ error: { code: "cart_not_owned", message: "nope" } }, 403)
      }
      if (call.url.includes("/discount")) {
        return json({ discount: { code: "SAVE10", amount: 1000 } })
      }
      return json({ item: { id: "line-1" } }, 201)
    }
    await expect(
      store.getState().applyDiscountCode("SAVE10")
    ).resolves.toBeUndefined()
    expect(store.getState().throttleCartId).toBe(CART_A)
    expect(store.getState().appliedDiscount?.code).toBe("SAVE10")
  })

  it("still reports a genuinely bad discount code as a bad code", async () => {
    // The rebuild must not swallow the real answer: retried once, then the
    // server's own message reaches the buyer.
    const store = await load()
    respond = (call) => {
      if (call.url.endsWith("/api/throttle/cart")) {
        return json({ cart: { id: CART_A }, cartToken: "token-for-A" }, 201)
      }
      return json(
        { error: { code: "invalid_code", message: "That code is not valid." } },
        400
      )
    }
    await expect(
      store.getState().applyDiscountCode("NOPE")
    ).rejects.toThrow("That code is not valid.")
  })

  it("does not offer a token for a cart it no longer has", async () => {
    const store = await load()
    store.getState().addItem(ITEM)
    await settle(store)
    store.getState().clearCart()
    expect(store.getState().throttleCartToken).toBeNull()
    expect(store.getState().throttleCartId).toBeNull()
  })

  it("omits the header entirely when there is no token", async () => {
    // An empty string would be a header the server has to reason about;
    // absent is unambiguous.
    const { cartTokenHeaders } = await import("@/lib/orders/cart-token-header")
    expect(cartTokenHeaders(null)).toEqual({})
    expect(cartTokenHeaders(undefined)).toEqual({})
    expect(cartTokenHeaders("")).toEqual({})
    expect(cartTokenHeaders("t")).toEqual({ [HEADER]: "t" })
  })
})
