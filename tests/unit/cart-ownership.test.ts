import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { readFileSync } from "node:fs"

const SECRET = "a".repeat(40)

async function load() {
  vi.resetModules()
  return import("@/lib/orders/cart-ownership")
}

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
}

describe("a cart id alone proves nothing", () => {
  const saved = { ...process.env }
  beforeEach(() => {
    process.env.GUEST_ORDER_TOKEN_SECRET = SECRET
  })
  afterEach(() => {
    process.env = { ...saved }
    vi.useRealTimers()
  })

  it("accepts a token for the cart it was minted for", async () => {
    const m = await load()
    const token = m.mintCartToken("cart-mine")!
    expect(m.verifyCartToken(token, "cart-mine")).toBe(true)
  })

  it("REFUSES a valid token against a different cart", async () => {
    // The attack this exists for: hold your own cart's token, name someone
    // else's cart id. Without the cart comparison the signature alone would
    // wave it through.
    const m = await load()
    const token = m.mintCartToken("cart-mine")!
    expect(m.verifyCartToken(token, "cart-victim")).toBe(false)
  })

  it("refuses a missing token", async () => {
    const m = await load()
    expect(m.verifyCartToken(undefined, "cart-mine")).toBe(false)
    expect(m.verifyCartToken(null, "cart-mine")).toBe(false)
    expect(m.verifyCartToken("", "cart-mine")).toBe(false)
  })

  it("refuses a forged or tampered token", async () => {
    const m = await load()
    const token = m.mintCartToken("cart-mine")!
    const parts = token.split(".")
    const swapped = [
      parts[0],
      Buffer.from("cart-victim", "utf8").toString("base64url"),
      parts[2],
      parts[3],
    ].join(".")
    expect(m.verifyCartToken(swapped, "cart-victim")).toBe(false)
    expect(m.verifyCartToken(token.slice(0, -3) + "aaa", "cart-mine")).toBe(false)
    expect(m.verifyCartToken("garbage", "cart-mine")).toBe(false)
  })

  it("expires", async () => {
    vi.useFakeTimers()
    const m = await load()
    const token = m.mintCartToken("cart-mine")!
    expect(m.verifyCartToken(token, "cart-mine")).toBe(true)
    vi.advanceTimersByTime(31 * 24 * 60 * 60 * 1000)
    expect(m.verifyCartToken(token, "cart-mine")).toBe(false)
  })

  it("proves nothing when the store has no signing key", async () => {
    delete process.env.GUEST_ORDER_TOKEN_SECRET
    delete process.env.THROTTLE_API_KEY
    const m = await load()
    expect(m.mintCartToken("cart-mine")).toBeNull()
    expect(m.verifyCartToken("anything", "cart-mine")).toBe(false)
  })
})

describe("the two token purposes cannot be swapped", () => {
  const saved = { ...process.env }
  beforeEach(() => {
    process.env.GUEST_ORDER_TOKEN_SECRET = SECRET
  })
  afterEach(() => {
    process.env = { ...saved }
  })

  it("a cart token is not an order-confirmation token", async () => {
    vi.resetModules()
    const cartMod = await import("@/lib/orders/cart-ownership")
    const confMod = await import("@/lib/orders/confirmation-token")
    const cartToken = cartMod.mintCartToken("cart-1")!
    expect(() => confMod.readConfirmationToken(cartToken)).toThrow()
  })

  it("the two purposes derive different keys", async () => {
    vi.resetModules()
    const { deriveSigningKey } = await import("@/lib/orders/signing")
    const a = deriveSigningKey("cart-ownership/v1")!
    const b = deriveSigningKey("guest-order-confirmation/v1")!
    expect(a.equals(b)).toBe(false)
  })
})

describe("the checkout route will not sign a cart it cannot vouch for", () => {
  const ROUTE = "src/app/api/throttle/checkout-session/route.ts"

  it("verifies ownership before passing the cart id to the provider", () => {
    const src = code(ROUTE)
    expect(src).toMatch(/verifyCartToken\(/)
    // The client's cart id must be gated, never passed straight through.
    expect(src).toMatch(
      /throttleCartId:\s*cartOwnershipProven\s*\?\s*parsed\.data\.throttleCartId\s*:\s*undefined/
    )
  })

  it("never passes the raw client cart id to the provider", () => {
    const src = code(ROUTE)
    expect(src).not.toMatch(/throttleCartId:\s*parsed\.data\.throttleCartId\s*,/)
  })

  it("mints the cart token where the server creates the cart", () => {
    const src = code("src/app/api/throttle/cart/route.ts")
    expect(src).toMatch(/mintCartToken\(cart\.id\)/)
  })

  it("the store drops the token whenever it drops the cart", () => {
    // A token outliving its cart would be offered for whatever id came next.
    const src = code("src/store/cart.ts")
    const clears = src.match(/throttleCartId:\s*null/g) ?? []
    const tokenClears = src.match(/throttleCartToken:\s*null/g) ?? []
    expect(tokenClears.length).toBeGreaterThanOrEqual(clears.length)
  })
})
