import { describe, it, expect, beforeEach, afterAll, vi } from "vitest"
import { NextRequest } from "next/server"

/**
 * Rate limiting on the cart routes.
 *
 * Unlike every other limiter in this repository, the per-cart one is keyed on
 * the CART rather than the caller's IP. These are the chattiest routes in the
 * store, and an IP-keyed limit on them means a mobile carrier's or an office
 * NAT's customers stop being able to shop - a silent failure that looks like
 * the store being broken. Keying on the cart is only safe because the limit
 * runs after ownership is proven, and the tests below pin exactly that: a
 * refused caller must not be able to spend a stranger's budget.
 *
 * These deliberately do NOT reset modules between requests - the counter
 * lives in module state, and resetting it would make every assertion here
 * vacuous.
 */

const SECRET = "a".repeat(40)
process.env.THROTTLE_API_KEY = "sk_test_cart_rate_limit"
process.env.THROTTLE_STORE_ID = "44444444-4444-4444-8444-444444444444"
process.env.GUEST_ORDER_TOKEN_SECRET = SECRET

const CART_A = "11111111-1111-4111-8111-111111111111"
const CART_B = "22222222-2222-4222-8222-222222222222"

const applyDiscount = vi.fn()
const createCart = vi.fn()

vi.mock("@/lib/throttle", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@/lib/throttle")
  return {
    ...actual,
    applyDiscount: (...a: unknown[]) => applyDiscount(...a),
    createCart: (...a: unknown[]) => createCart(...a),
  }
})

// Imported ONCE. Every request below shares one limiter.
const { POST: discountPost } = await import(
  "@/app/api/throttle/cart/[cartId]/discount/route"
)
const { POST: cartCreatePost } = await import("@/app/api/throttle/cart/route")
const { mintCartToken } = await import("@/lib/orders/cart-ownership")
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit")
const { CART_LIMIT, REFUSED_LIMIT } = await import("@/lib/orders/cart-guard")

function discount(cartId: string, token: string | null, ip = "203.0.113.9") {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-forwarded-for": ip,
  }
  if (token) headers["x-throttle-cart-token"] = token
  return discountPost(
    new NextRequest(
      new Request(`http://localhost/api/throttle/cart/${cartId}/discount`, {
        method: "POST",
        headers,
        body: JSON.stringify({ code: "SAVE10" }),
      })
    ),
    { params: Promise.resolve({ cartId }) }
  )
}

function createCartReq(ip = "203.0.113.9") {
  return cartCreatePost(
    new NextRequest(
      new Request("http://localhost/api/throttle/cart", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify({}),
      })
    )
  )
}

/** Send n requests, return the statuses. */
async function burst(n: number, send: () => Promise<Response>) {
  const out: number[] = []
  for (let i = 0; i < n; i++) out.push((await send()).status)
  return out
}

const tokenA = mintCartToken(CART_A)!
const tokenB = mintCartToken(CART_B)!

describe("the cart routes refuse to be hammered", () => {
  beforeEach(() => {
    resetRateLimitsForTests()
    applyDiscount.mockReset()
    applyDiscount.mockResolvedValue({ discount: null })
    createCart.mockReset()
    createCart.mockResolvedValue({ id: CART_A })
  })
  afterAll(() => {
    resetRateLimitsForTests()
  })

  it("lets a real shopper's whole session through", async () => {
    // The number that matters most: a limit a buyer trips is worse than no
    // limit, because the failure is silent and looks like the store.
    //
    // Asserted against a CONCRETE count, never against CART_LIMIT itself -
    // `burst(CART_LIMIT)` would pass at any limit, including one a buyer
    // trips in ten seconds. A generous real minute: ~20 quantity clicks,
    // ~10 checkout address calcs (debounced at 500ms), a handful of method
    // selections, adds and removes.
    const BUSIEST_REAL_MINUTE = 60
    expect(CART_LIMIT).toBeGreaterThanOrEqual(BUSIEST_REAL_MINUTE)
    const statuses = await burst(BUSIEST_REAL_MINUTE, () =>
      discount(CART_A, tokenA)
    )
    expect(statuses.every((s) => s === 200)).toBe(true)
  })

  it("refuses the request after the budget is spent", async () => {
    await burst(CART_LIMIT, () => discount(CART_A, tokenA))
    const res = await discount(CART_A, tokenA)
    expect(res.status).toBe(429)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0)
  })

  it("speaks the error shape the cart store actually reads", async () => {
    // The other routes answer `{ error: "Too many requests." }`. The store
    // reads `payload.error.message`, so that shape would reach the buyer as
    // "undefined".
    await burst(CART_LIMIT, () => discount(CART_A, tokenA))
    const body = (await (await discount(CART_A, tokenA)).json()) as {
      error: { code: string; message: string }
    }
    expect(body.error.code).toBe("rate_limited")
    expect(body.error.message).toMatch(/\w/)
  })

  it("does not call the backend once the budget is spent", async () => {
    await burst(CART_LIMIT, () => discount(CART_A, tokenA))
    applyDiscount.mockClear()
    await discount(CART_A, tokenA)
    expect(applyDiscount).not.toHaveBeenCalled()
  })

  it("gives each cart its own budget", async () => {
    // One busy cart must not stop an unrelated shopper.
    await burst(CART_LIMIT + 5, () => discount(CART_A, tokenA))
    expect((await discount(CART_B, tokenB)).status).toBe(200)
  })

  it("follows the cart, not the IP", async () => {
    // The whole point of keying on the cart: a shared carrier IP is not a
    // shared budget. Two carts, one address, both fine.
    await burst(CART_LIMIT, () => discount(CART_A, tokenA, "198.51.100.7"))
    expect(
      (await discount(CART_B, tokenB, "198.51.100.7")).status
    ).toBe(200)
  })

  it("REFUSED callers cannot spend a stranger's cart budget", async () => {
    // The reason the cart-keyed limit runs AFTER the ownership check. If a
    // refused request counted against the cart, anyone who knew a cart id
    // could lock its owner out of their own cart - a rate limit turned into
    // a denial of service aimed at one shopper.
    //
    // Rotating IPs is the attack as it would actually be run: the refusal
    // bucket caps one address at REFUSED_LIMIT, so a single address cannot
    // spend a cart's whole budget even if the order were wrong. Enough
    // addresses to push PAST the cart budget is what makes the ordering
    // observable, and is cheap for anyone who wants it.
    let refusals = 0
    for (let ip = 0; refusals <= CART_LIMIT; ip++) {
      const sent = await burst(REFUSED_LIMIT, () =>
        discount(CART_A, null, `198.51.100.${100 + ip}`)
      )
      expect(sent.every((s) => s === 403)).toBe(true)
      refusals += sent.length
    }
    expect(refusals).toBeGreaterThan(CART_LIMIT)

    // The owner's cart is untouched by all of it.
    expect((await discount(CART_A, tokenA, "203.0.113.9")).status).toBe(200)
  })

  it("limits unproven attempts, so walking cart ids is not free", async () => {
    const statuses = await burst(REFUSED_LIMIT + 1, () =>
      discount(CART_A, null, "198.51.100.1")
    )
    expect(statuses.slice(0, REFUSED_LIMIT).every((s) => s === 403)).toBe(true)
    expect(statuses[REFUSED_LIMIT]).toBe(429)
  })

  it("gives each prober their own refusal budget", async () => {
    await burst(REFUSED_LIMIT + 1, () => discount(CART_A, null, "198.51.100.2"))
    expect((await discount(CART_A, null, "198.51.100.3")).status).toBe(403)
  })

  it("a proven shopper never touches the refusal budget", async () => {
    // Otherwise ordinary shopping would eventually lock the shopper out
    // through a bucket they had no way to know about.
    await burst(CART_LIMIT, () => discount(CART_A, tokenA, "198.51.100.4"))
    expect((await discount(CART_B, null, "198.51.100.4")).status).toBe(403)
  })

  it("limits cart creation per IP, the one route with no cart to key on", async () => {
    const statuses = await burst(31, () => createCartReq("198.51.100.5"))
    expect(statuses.slice(0, 30).every((s) => s === 201)).toBe(true)
    expect(statuses[30]).toBe(429)
    expect((await createCartReq("198.51.100.6")).status).toBe(201)
  })

  it("does not create a cart once the creation budget is spent", async () => {
    await burst(30, () => createCartReq("198.51.100.8"))
    createCart.mockClear()
    await createCartReq("198.51.100.8")
    expect(createCart).not.toHaveBeenCalled()
  })

  it("never lets a minted cart token be cached by a proxy", async () => {
    const res = await createCartReq("198.51.100.9")
    expect(res.status).toBe(201)
    expect(res.headers.get("cache-control")).toBe("no-store")
  })
})

describe("a 429 must not make the client rebuild its cart", () => {
  it("is not treated as an unusable cart", async () => {
    // The dangerous interaction. If 429 counted as unusable, a client under
    // load would rebuild its cart on every refusal - and a rebuild POSTs a
    // new cart plus one request per line, so the rate limit would become an
    // amplifier pointed at the backend.
    const { isCartUnusableError } = await import("@/store/cart")
    expect(
      isCartUnusableError(429, { error: { code: "rate_limited" } })
    ).toBe(false)
    expect(isCartUnusableError(429, null)).toBe(false)
  })
})
