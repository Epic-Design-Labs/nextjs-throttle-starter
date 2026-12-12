import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { readFileSync } from "node:fs"
import { NextRequest } from "next/server"

/**
 * The cart routes take a cart id straight out of the URL path. Knowing a
 * stranger's cart id used to be enough to add items to it, change a
 * quantity, delete a line, apply or strip a discount, and drive its shipping
 * quote. These drive the REAL routes and assert that a cart id alone now
 * buys nothing - and, just as importantly, that the refusal happens before
 * anything reaches the backend, so the response cannot be read as "that cart
 * exists".
 */

const SECRET = "a".repeat(40)
const VICTIM = "11111111-1111-4111-8111-111111111111"
const MINE = "22222222-2222-4222-8222-222222222222"
const ITEM = "33333333-3333-4333-8333-333333333333"

// Every backend door a cart route can open.
const addCartItem = vi.fn()
const updateCartItem = vi.fn()
const removeCartItem = vi.fn()
const applyDiscount = vi.fn()
const removeDiscount = vi.fn()
const calculateShippingTax = vi.fn()
const selectShippingMethod = vi.fn()
const repriceLine = vi.fn()

vi.mock("@/lib/throttle", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@/lib/throttle")
  return {
    ...actual,
    addCartItem: (...a: unknown[]) => addCartItem(...a),
    updateCartItem: (...a: unknown[]) => updateCartItem(...a),
    removeCartItem: (...a: unknown[]) => removeCartItem(...a),
    applyDiscount: (...a: unknown[]) => applyDiscount(...a),
    removeDiscount: (...a: unknown[]) => removeDiscount(...a),
  }
})
vi.mock("@/lib/throttle/shipping-tax", () => ({
  calculateShippingTax: (...a: unknown[]) => calculateShippingTax(...a),
  selectShippingMethod: (...a: unknown[]) => selectShippingMethod(...a),
}))
vi.mock("@/lib/checkout/reprice", async () => {
  const actual = await vi.importActual<Record<string, unknown>>(
    "@/lib/checkout/reprice"
  )
  return { ...actual, repriceLine: (...a: unknown[]) => repriceLine(...a) }
})

const backends = [
  addCartItem,
  updateCartItem,
  removeCartItem,
  applyDiscount,
  removeDiscount,
  calculateShippingTax,
  selectShippingMethod,
  repriceLine,
]

/** The shape Next.js calls a route handler with. */
type RouteHandler = (
  req: NextRequest,
  ctx: { params: Promise<Record<string, string>> }
) => Promise<Response>
type RouteModule = Record<string, RouteHandler>

function request(
  url: string,
  method: string,
  token: string | null,
  body?: unknown
) {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers["content-type"] = "application/json"
  if (token) headers["x-throttle-cart-token"] = token
  return new NextRequest(
    new Request(`http://localhost${url}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  )
}

/**
 * One row per handler that accepts a cart id in its path. A handler added
 * later and left out of this table is the bug this file exists to prevent,
 * so a source scan below checks the count too.
 */
const HANDLERS = [
  {
    name: "POST /items (add an item to someone's cart)",
    module: "@/app/api/throttle/cart/[cartId]/items/route",
    method: "POST" as const,
    call: (mod: RouteModule, token: string | null) =>
      mod.POST(
        request(`/api/throttle/cart/${VICTIM}/items`, "POST", token, {
          variantId: "var-1-1",
          quantity: 1,
        }),
        { params: Promise.resolve({ cartId: VICTIM }) }
      ),
  },
  {
    name: "PATCH /items/:id (change a line's quantity)",
    module: "@/app/api/throttle/cart/[cartId]/items/[itemId]/route",
    method: "PATCH" as const,
    call: (mod: RouteModule, token: string | null) =>
      mod.PATCH(
        request(
          `/api/throttle/cart/${VICTIM}/items/${ITEM}`,
          "PATCH",
          token,
          { quantity: 7 }
        ),
        { params: Promise.resolve({ cartId: VICTIM, itemId: ITEM }) }
      ),
  },
  {
    name: "DELETE /items/:id (delete someone's line)",
    module: "@/app/api/throttle/cart/[cartId]/items/[itemId]/route",
    method: "DELETE" as const,
    call: (mod: RouteModule, token: string | null) =>
      mod.DELETE(
        request(`/api/throttle/cart/${VICTIM}/items/${ITEM}`, "DELETE", token),
        { params: Promise.resolve({ cartId: VICTIM, itemId: ITEM }) }
      ),
  },
  {
    name: "POST /discount (burn a single-use code on someone's cart)",
    module: "@/app/api/throttle/cart/[cartId]/discount/route",
    method: "POST" as const,
    call: (mod: RouteModule, token: string | null) =>
      mod.POST(
        request(`/api/throttle/cart/${VICTIM}/discount`, "POST", token, {
          code: "SAVE10",
        }),
        { params: Promise.resolve({ cartId: VICTIM }) }
      ),
  },
  {
    name: "DELETE /discount (strip someone's discount)",
    module: "@/app/api/throttle/cart/[cartId]/discount/route",
    method: "DELETE" as const,
    call: (mod: RouteModule, token: string | null) =>
      mod.DELETE(
        request(`/api/throttle/cart/${VICTIM}/discount`, "DELETE", token),
        { params: Promise.resolve({ cartId: VICTIM }) }
      ),
  },
  {
    name: "POST /shipping-tax (quote against an address of my choosing)",
    module: "@/app/api/throttle/cart/[cartId]/shipping-tax/route",
    method: "POST" as const,
    call: (mod: RouteModule, token: string | null) =>
      mod.POST(
        request(`/api/throttle/cart/${VICTIM}/shipping-tax`, "POST", token, {
          shippingAddress: {
            addressLine1: "1 St",
            city: "C",
            postalCode: "94000",
            countryCode: "US",
          },
        }),
        { params: Promise.resolve({ cartId: VICTIM }) }
      ),
  },
  {
    name: "PATCH /shipping-tax (lock a shipping method on someone's cart)",
    module: "@/app/api/throttle/cart/[cartId]/shipping-tax/route",
    method: "PATCH" as const,
    call: (mod: RouteModule, token: string | null) =>
      mod.PATCH(
        request(`/api/throttle/cart/${VICTIM}/shipping-tax`, "PATCH", token, {
          methodId: "std",
        }),
        { params: Promise.resolve({ cartId: VICTIM }) }
      ),
  },
]

async function run(
  handler: (typeof HANDLERS)[number],
  token: string | null
): Promise<Response> {
  vi.resetModules()
  const mod = (await import(handler.module)) as RouteModule
  return handler.call(mod, token)
}

async function mint(cartId: string): Promise<string> {
  vi.resetModules()
  const { mintCartToken } = await import("@/lib/orders/cart-ownership")
  const token = mintCartToken(cartId)
  // If this is ever null the routes would be open: the guard has no
  // "unconfigured" branch precisely because a reachable cart route always
  // has a signing key.
  expect(token).toBeTruthy()
  return token!
}

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
}

const ROUTES = [
  "src/app/api/throttle/cart/[cartId]/items/route.ts",
  "src/app/api/throttle/cart/[cartId]/items/[itemId]/route.ts",
  "src/app/api/throttle/cart/[cartId]/discount/route.ts",
  "src/app/api/throttle/cart/[cartId]/shipping-tax/route.ts",
]

describe("a cart id in the URL is not permission to use that cart", () => {
  const saved = { ...process.env }

  beforeEach(() => {
    process.env.THROTTLE_API_KEY = "sk_test_cart_ownership"
    process.env.THROTTLE_STORE_ID = "44444444-4444-4444-8444-444444444444"
    process.env.GUEST_ORDER_TOKEN_SECRET = SECRET
    for (const fn of backends) fn.mockReset()
    addCartItem.mockResolvedValue({ id: ITEM })
    updateCartItem.mockResolvedValue({ id: ITEM })
    removeCartItem.mockResolvedValue(undefined)
    applyDiscount.mockResolvedValue({ discount: null })
    removeDiscount.mockResolvedValue({ id: VICTIM })
    calculateShippingTax.mockResolvedValue({ methods: [] })
    selectShippingMethod.mockResolvedValue({ methods: [] })
    repriceLine.mockResolvedValue({
      variantId: "var-1-1",
      quantity: 1,
      unitPrice: 7999,
      name: "Thing",
    })
  })
  afterEach(() => {
    process.env = { ...saved }
  })

  for (const handler of HANDLERS) {
    describe(handler.name, () => {
      it("REFUSES a cart id with no ownership token", async () => {
        const res = await run(handler, null)
        expect(res.status).toBe(403)
        expect(await res.json()).toEqual({
          error: {
            code: "cart_not_owned",
            message: "This cart is not available to you.",
          },
        })
      })

      it("REFUSES a valid token minted for a different cart", async () => {
        // The attack the signature alone would not stop: hold your own
        // cart's token, name someone else's cart id.
        const res = await run(handler, await mint(MINE))
        expect(res.status).toBe(403)
      })

      it("refuses a forged or tampered token", async () => {
        const token = await mint(VICTIM)
        const res = await run(handler, token.slice(0, -3) + "aaa")
        expect(res.status).toBe(403)
      })

      it("refuses an expired token", async () => {
        const token = await mint(VICTIM)
        vi.useFakeTimers()
        vi.setSystemTime(Date.now() + 31 * 24 * 60 * 60 * 1000)
        try {
          expect((await run(handler, token)).status).toBe(403)
        } finally {
          vi.useRealTimers()
        }
      })

      it("never reaches the backend when ownership is unproven", async () => {
        // Not only "an unauthorised request should cost nothing": a check
        // that ran after the lookup would answer 404 for an invented cart
        // id and something else for a real one, which is an enumeration
        // oracle with a refusal wrapped around it.
        await run(handler, null)
        for (const fn of backends) expect(fn).not.toHaveBeenCalled()
      })

      it("lets the cart's own browser through", async () => {
        const res = await run(handler, await mint(VICTIM))
        expect(res.status).toBeLessThan(400)
        expect(backends.some((fn) => fn.mock.calls.length > 0)).toBe(true)
      })
    })
  }

  it("answers identically whether or not the named cart is real", async () => {
    // Two different cart ids, neither proven. The backend is never asked, so
    // there is nothing for the two answers to differ on.
    const [a, b] = await Promise.all([
      run(HANDLERS[0], null),
      run(HANDLERS[0], await mint(MINE)),
    ])
    expect(a.status).toBe(b.status)
    expect(await a.json()).toEqual(await b.json())
  })

  it("every cart route guards every handler it exports", () => {
    // The table above can fall behind the routes; this cannot.
    let handlers = 0
    let guards = 0
    for (const path of ROUTES) {
      const src = code(path)
      expect(src).toMatch(/requireCartOwnership\(/)
      handlers += (src.match(/^export async function [A-Z]+\(/gm) ?? []).length
      guards += (src.match(/requireCartOwnership\(req,\s*cartId\)/g) ?? []).length
    }
    expect(handlers).toBe(HANDLERS.length)
    expect(guards).toBe(handlers)
  })

  it("guards before the backend call in the source, not after", () => {
    for (const path of ROUTES) {
      const src = code(path)
      const firstGuard = src.indexOf("requireCartOwnership(req")
      // Every `await <something>(cartId` in these files is a backend call.
      const firstBackend = src.search(/await \w+\(\s*cartId/)
      expect(firstGuard).toBeGreaterThan(-1)
      if (firstBackend > -1) expect(firstGuard).toBeLessThan(firstBackend)
    }
  })

  it("the browser and the server agree on one header name", () => {
    // Two literals would drift, the proof would stop being sent, and every
    // shopper would silently be rebuilt into a fresh cart on every action.
    const header = code("src/lib/orders/cart-token-header.ts")
    expect(header).toMatch(/CART_TOKEN_HEADER = "x-throttle-cart-token"/)
    for (const path of [
      "src/store/cart.ts",
      "src/app/[locale]/(store)/checkout/page.tsx",
    ]) {
      const src = code(path)
      expect(src).toMatch(/cartTokenHeaders\(/)
      expect(src).not.toMatch(/"x-throttle-cart-token"/)
    }
  })
})
