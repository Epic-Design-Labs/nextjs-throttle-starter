import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { NextRequest } from "next/server"

/**
 * Drives the real checkout-session route and inspects exactly what reaches
 * the provider. The gate is the whole fix: a source-grep says the line is
 * there, this says a stranger's cart id does not get through it.
 */

const createSession = vi.fn()

vi.mock("@/lib/checkout", () => ({
  checkoutProvider: {
    createSession: (...args: unknown[]) => createSession(...args),
  },
}))
vi.mock("@/lib/checkout/reprice", async () => {
  const actual = await vi.importActual<Record<string, unknown>>(
    "@/lib/checkout/reprice"
  )
  return actual
})

const SECRET = "a".repeat(40)
const VICTIM_CART = "11111111-1111-4111-8111-111111111111"

function body(extra: Record<string, unknown>) {
  return {
    items: [
      {
        id: "var-1-1",
        variantId: "var-1-1",
        productId: "prod-1",
        name: "Thing",
        variantName: "Default",
        image: { url: "/x.jpg", alt: "x" },
        slug: "wireless-over-ear-headphones",
        price: 7999,
        quantity: 1,
        lineTotal: 7999,
      },
    ],
    customer: {
      email: "someone@example.com",
      shippingAddress: {
        firstName: "A",
        lastName: "B",
        line1: "1 St",
        city: "C",
        state: "CA",
        postalCode: "94000",
        country: "US",
      },
    },
    ...extra,
  }
}

function req(payload: unknown) {
  // NextRequest, not Request: the route reads `req.nextUrl.origin` to build
  // the return/cancel URLs.
  return new NextRequest(
    new Request("http://localhost/api/throttle/checkout-session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    })
  )
}

describe("the checkout route gates a client-supplied cart id", () => {
  const saved = { ...process.env }
  beforeEach(() => {
    process.env.GUEST_ORDER_TOKEN_SECRET = SECRET
    createSession.mockReset()
    createSession.mockResolvedValue({
      id: "sess_1",
      url: "/x",
      status: "open",
      metadata: { throttleCartId: "server-made-cart" },
    })
  })
  afterEach(() => {
    process.env = { ...saved }
  })

  async function post(payload: unknown) {
    vi.resetModules()
    const { POST } = await import("@/app/api/throttle/checkout-session/route")
    return POST(req(payload))
  }

  it("DROPS a stranger's cart id when no ownership token is sent", async () => {
    // The attack. Before the fix this reused the victim's cart and wrote the
    // attacker's shipping address onto it.
    const res = await post(body({ throttleCartId: VICTIM_CART }))
    expect(res.status).toBe(201)
    const passed = createSession.mock.calls[0][1] as {
      throttleCartId?: string
    }
    expect(passed.throttleCartId).toBeUndefined()
  })

  it("DROPS it when the token is for a different cart", async () => {
    vi.resetModules()
    const { mintCartToken } = await import("@/lib/orders/cart-ownership")
    const mine = mintCartToken("my-own-cart")!
    await post(body({ throttleCartId: VICTIM_CART, throttleCartToken: mine }))
    const passed = createSession.mock.calls[0][1] as {
      throttleCartId?: string
    }
    expect(passed.throttleCartId).toBeUndefined()
  })

  it("PASSES it through when ownership is proven", async () => {
    vi.resetModules()
    const { mintCartToken } = await import("@/lib/orders/cart-ownership")
    const token = mintCartToken(VICTIM_CART)!
    await post(body({ throttleCartId: VICTIM_CART, throttleCartToken: token }))
    const passed = createSession.mock.calls[0][1] as {
      throttleCartId?: string
    }
    expect(passed.throttleCartId).toBe(VICTIM_CART)
  })

  it("only ever signs the cart the provider actually used", async () => {
    const res = await post(body({ throttleCartId: VICTIM_CART }))
    const json = (await res.json()) as { confirmationToken: string | null }
    expect(json.confirmationToken).toBeTruthy()

    vi.resetModules()
    const { readConfirmationToken } = await import(
      "@/lib/orders/confirmation-token"
    )
    // Signed for the cart the server made, never the one the client named.
    expect(readConfirmationToken(json.confirmationToken!)).toEqual({
      cartId: "server-made-cart",
    })
  })
})
