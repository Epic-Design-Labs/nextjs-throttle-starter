import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"

/**
 * Drives the real route handler. The ownership check is the whole security
 * property, and a source-grep can only say the line is present - this says it
 * actually refuses.
 */

const SECRET = "a".repeat(40)
const getOrderConfirmation = vi.fn()

vi.mock("@/lib/throttle/orders", () => ({
  getOrderConfirmation: (id: string) => getOrderConfirmation(id),
}))

async function loadRoute() {
  vi.resetModules()
  return import("@/app/api/orders/confirmation/route")
}

async function mint(cartId: string) {
  vi.resetModules()
  const m = await import("@/lib/orders/confirmation-token")
  return m.mintConfirmationToken(cartId)!
}

function post(body: unknown, ip = "1.2.3.4") {
  return new Request("http://localhost/api/orders/confirmation", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  })
}

let ipCounter = 0
/** A fresh client ip per test, so the shared rate-limit bucket doesn't leak
 *  between them. */
function freshIp() {
  ipCounter += 1
  return `10.0.0.${ipCounter}`
}

describe("the guest confirmation route", () => {
  const saved = { ...process.env }
  beforeEach(() => {
    process.env.GUEST_ORDER_TOKEN_SECRET = SECRET
    getOrderConfirmation.mockReset()
  })
  afterEach(() => {
    process.env = { ...saved }
  })

  it("returns the order when the token's cart matches", async () => {
    getOrderConfirmation.mockResolvedValue({
      id: "ORD-1",
      cartId: "cart-abc",
      total: 1000,
    })
    const token = await mint("cart-abc")
    const { POST } = await loadRoute()
    const res = await POST(post({ orderId: "ORD-1", token }, freshIp()))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { order: { id: string } }
    expect(body.order.id).toBe("ORD-1")
    expect(res.headers.get("cache-control")).toBe("no-store")
  })

  it("REFUSES an order belonging to a different cart", async () => {
    // The attack: a real buyer's own valid token, pointed at somebody else's
    // order id.
    getOrderConfirmation.mockResolvedValue({
      id: "ORD-VICTIM",
      cartId: "cart-someone-else",
      total: 99999,
    })
    const token = await mint("cart-mine")
    const { POST } = await loadRoute()
    const res = await POST(post({ orderId: "ORD-VICTIM", token }, freshIp()))
    expect(res.status).toBe(403)
    expect(await res.text()).not.toContain("99999")
  })

  it("refuses an order with no cart at all", async () => {
    getOrderConfirmation.mockResolvedValue({ id: "ORD-2", total: 500 })
    const token = await mint("cart-abc")
    const { POST } = await loadRoute()
    const res = await POST(post({ orderId: "ORD-2", token }, freshIp()))
    expect(res.status).toBe(403)
  })

  it("answers a forged token and a stranger's order identically", async () => {
    getOrderConfirmation.mockResolvedValue({
      id: "ORD-X",
      cartId: "cart-other",
    })
    const good = await mint("cart-mine")
    const { POST } = await loadRoute()

    const wrongCart = await POST(post({ orderId: "ORD-X", token: good }, freshIp()))
    const forged = await POST(
      post({ orderId: "ORD-X", token: good.slice(0, -4) + "aaaa" }, freshIp())
    )

    expect(wrongCart.status).toBe(forged.status)
    expect(await wrongCart.text()).toBe(await forged.text())
  })

  it("never reaches the backend without a valid token", async () => {
    const { POST } = await loadRoute()
    const res = await POST(
      post({ orderId: "ORD-1", token: "v1.aaaa.9999999999.bbbb" }, freshIp())
    )
    expect(res.status).toBe(403)
    // A credentialed lookup for an id a stranger supplied is the thing to
    // avoid, even when the answer is thrown away.
    expect(getOrderConfirmation).not.toHaveBeenCalled()
  })

  it("rejects a malformed body without calling the backend", async () => {
    const { POST } = await loadRoute()
    for (const body of [{}, { orderId: "x" }, { token: "y" }, { orderId: 1, token: 2 }]) {
      const res = await POST(post(body, freshIp()))
      expect(res.status, JSON.stringify(body)).toBe(400)
    }
    expect(getOrderConfirmation).not.toHaveBeenCalled()
  })

  it("503s when the store has no signing key", async () => {
    delete process.env.GUEST_ORDER_TOKEN_SECRET
    delete process.env.THROTTLE_API_KEY
    const { POST } = await loadRoute()
    const res = await POST(post({ orderId: "ORD-1", token: "x" }, freshIp()))
    expect(res.status).toBe(503)
    expect(getOrderConfirmation).not.toHaveBeenCalled()
  })

  it("a MISSING order is indistinguishable from someone else's", async () => {
    // Otherwise the response says which order ids are real, which is the one
    // bit an enumeration run wants.
    const { ThrottleApiError } = await import("@/lib/throttle")
    const token = await mint("cart-mine")
    const { POST } = await loadRoute()

    getOrderConfirmation.mockRejectedValueOnce(
      new ThrottleApiError(404, "not_found", "No such order")
    )
    const missing = await POST(post({ orderId: "ORD-NOPE", token }, freshIp()))

    getOrderConfirmation.mockResolvedValueOnce({
      id: "ORD-REAL",
      cartId: "someone-else",
    })
    const notMine = await POST(post({ orderId: "ORD-REAL", token }, freshIp()))

    expect(missing.status).toBe(notMine.status)
    expect(await missing.text()).toBe(await notMine.text())
  })

  it("an outage is a 502, not a refusal", async () => {
    // Telling a buyer their own order is not theirs is the worse of the two
    // lies, and it is the one that generates the support ticket.
    const token = await mint("cart-mine")
    const { POST } = await loadRoute()
    getOrderConfirmation.mockRejectedValueOnce(new Error("ECONNREFUSED"))
    const res = await POST(post({ orderId: "ORD-1", token }, freshIp()))
    expect(res.status).toBe(502)
    expect(res.headers.get("cache-control")).toBe("no-store")
  })

  it("rate limits a run of attempts from one client", async () => {
    getOrderConfirmation.mockResolvedValue({ id: "O", cartId: "nope" })
    const token = await mint("cart-mine")
    const { POST } = await loadRoute()
    const ip = freshIp()
    let sawLimit = false
    for (let i = 0; i < 40; i++) {
      const res = await POST(post({ orderId: `ORD-${i}`, token }, ip))
      if (res.status === 429) {
        sawLimit = true
        expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0)
        break
      }
    }
    expect(sawLimit, "guessing order ids was never rate limited").toBe(true)
  })
})
