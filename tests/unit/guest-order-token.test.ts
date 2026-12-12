import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

const SECRET = "a".repeat(40)

async function load() {
  vi.resetModules()
  return import("@/lib/orders/confirmation-token")
}

describe("the token binds a cart, and nothing else opens an order", () => {
  const saved = { ...process.env }
  beforeEach(() => {
    process.env.GUEST_ORDER_TOKEN_SECRET = SECRET
    delete process.env.GUEST_ORDER_TOKEN_TTL_SECONDS
  })
  afterEach(() => {
    process.env = { ...saved }
    vi.useRealTimers()
  })

  it("round-trips the cart it was minted for", async () => {
    const m = await load()
    const token = m.mintConfirmationToken("cart-123")!
    expect(token).toBeTruthy()
    expect(m.readConfirmationToken(token)).toEqual({ cartId: "cart-123" })
  })

  it("never puts the cart id in the clear", async () => {
    // Not a secret exactly, but a token that reads as its own payload invites
    // someone to edit it and see what happens.
    const m = await load()
    const token = m.mintConfirmationToken("cart-123")!
    expect(token).not.toContain("cart-123")
  })

  it("refuses a token whose cart id was swapped", async () => {
    const m = await load()
    const token = m.mintConfirmationToken("cart-123")!
    const parts = token.split(".")
    parts[1] = Buffer.from("cart-999", "utf8").toString("base64url")
    expect(() => m.readConfirmationToken(parts.join("."))).toThrow(
      m.ConfirmationTokenError
    )
  })

  it("refuses a token whose expiry was pushed out", async () => {
    const m = await load()
    const token = m.mintConfirmationToken("cart-123")!
    const parts = token.split(".")
    parts[2] = String(Number(parts[2]) + 86400)
    expect(() => m.readConfirmationToken(parts.join("."))).toThrow(
      m.ConfirmationTokenError
    )
  })

  it("refuses a token signed with a different key", async () => {
    const m1 = await load()
    const token = m1.mintConfirmationToken("cart-123")!
    process.env.GUEST_ORDER_TOKEN_SECRET = "b".repeat(40)
    const m2 = await load()
    expect(() => m2.readConfirmationToken(token)).toThrow(
      m2.ConfirmationTokenError
    )
  })

  it("refuses an unsigned token", async () => {
    const m = await load()
    const body = `v1.${Buffer.from("cart-123", "utf8").toString("base64url")}.${
      Math.floor(Date.now() / 1000) + 600
    }`
    expect(() => m.readConfirmationToken(`${body}.`)).toThrow(
      m.ConfirmationTokenError
    )
    expect(() => m.readConfirmationToken(body)).toThrow(m.ConfirmationTokenError)
  })

  it("expires", async () => {
    vi.useFakeTimers()
    process.env.GUEST_ORDER_TOKEN_TTL_SECONDS = "60"
    const m = await load()
    const token = m.mintConfirmationToken("cart-123")!
    expect(m.readConfirmationToken(token)).toEqual({ cartId: "cart-123" })
    vi.advanceTimersByTime(61_000)
    expect(() => m.readConfirmationToken(token)).toThrow(
      m.ConfirmationTokenError
    )
  })

  it("falls back to the default TTL rather than minting a forever token", async () => {
    for (const bad of ["0", "-1", "nonsense", ""]) {
      process.env.GUEST_ORDER_TOKEN_TTL_SECONDS = bad
      const m = await load()
      const token = m.mintConfirmationToken("cart-123")!
      const expiry = Number(token.split(".")[2])
      const seconds = expiry - Math.floor(Date.now() / 1000)
      expect(seconds, `TTL "${bad}"`).toBeGreaterThan(60)
      expect(seconds, `TTL "${bad}"`).toBeLessThanOrEqual(2 * 60 * 60)
    }
  })

  it("rejects garbage without throwing something other than its own error", async () => {
    const m = await load()
    for (const junk of ["", ".", "a.b.c.d", "v2.x.1.y", "....", "v1..1."]) {
      expect(() => m.readConfirmationToken(junk), junk).toThrow(
        m.ConfirmationTokenError
      )
    }
  })
})

describe("absent rather than half-built when unconfigured", () => {
  const saved = { ...process.env }
  afterEach(() => {
    process.env = { ...saved }
  })

  it("mints nothing with no secret and no API key", async () => {
    delete process.env.GUEST_ORDER_TOKEN_SECRET
    delete process.env.THROTTLE_API_KEY
    const m = await load()
    expect(m.isConfirmationTokenConfigured()).toBe(false)
    expect(m.mintConfirmationToken("cart-123")).toBeNull()
  })

  it("derives a key from the Throttle API key when no secret is set", async () => {
    delete process.env.GUEST_ORDER_TOKEN_SECRET
    process.env.THROTTLE_API_KEY = "sk_test_" + "x".repeat(24)
    const m = await load()
    expect(m.isConfirmationTokenConfigured()).toBe(true)
    const token = m.mintConfirmationToken("cart-123")!
    expect(m.readConfirmationToken(token)).toEqual({ cartId: "cart-123" })
  })

  it("the derived key is NOT the API key itself", async () => {
    // Key separation: a token must never be forgeable by anyone who has seen
    // something else signed with that key, and vice versa.
    delete process.env.GUEST_ORDER_TOKEN_SECRET
    const apiKey = "sk_test_" + "x".repeat(24)
    process.env.THROTTLE_API_KEY = apiKey
    const m = await load()
    expect(m.getSigningKey()!.toString("utf8")).not.toBe(apiKey)
  })

  it("mints nothing for an empty cart id", async () => {
    process.env.GUEST_ORDER_TOKEN_SECRET = SECRET
    const m = await load()
    expect(m.mintConfirmationToken("")).toBeNull()
  })
})

/** Source with comments stripped: a guard that matches its own explanation
 *  passes against the bug it is guarding. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
}

describe("the route cannot be talked out of the ownership check", () => {
  const ROUTE = "src/app/api/orders/confirmation/route.ts"

  it("compares the order's cart against the signed one", () => {
    const src = code(ROUTE)
    expect(src).toMatch(/orderCartId\s*!==\s*cartId/)
  })

  it("answers the same way for a bad token and someone else's order", () => {
    // Different wording would confirm whether an order id is real, which is
    // what an enumeration attempt is after.
    const src = code(ROUTE)
    const messages = [...src.matchAll(/error:\s*"([^"]+)"/g)].map((m) => m[1])
    const forbidden = messages.filter((m) =>
      /not yours|does not belong|expired|signature|forbidden/i.test(m)
    )
    expect(forbidden).toEqual([])
  })

  it("never caches a response carrying someone's order", () => {
    const src = code(ROUTE)
    const responses = src.match(/status:\s*\d+/g) ?? []
    const noStores = src.match(/"cache-control":\s*"no-store"/g) ?? []
    expect(responses.length).toBeGreaterThan(3)
    expect(noStores.length).toBeGreaterThanOrEqual(responses.length)
  })

  it("is rate limited", () => {
    expect(code(ROUTE)).toMatch(/checkRateLimit/)
  })

  it("503s rather than pretending when unconfigured", () => {
    const src = code(ROUTE)
    expect(src).toMatch(/isConfirmationTokenConfigured\(\)/)
    expect(src).toMatch(/status:\s*503/)
  })
})

describe("the token never travels in a URL", () => {
  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) return walk(full)
      return /\.tsx?$/.test(entry) ? [full] : []
    })
  }

  it("no call site puts it in a query string or a path", () => {
    // A credential in a URL is in the history, the referrer, and every proxy
    // log on the way. This repository has already had to close the referrer
    // path once.
    for (const file of walk("src")) {
      const src = code(file)
      expect(src, file).not.toMatch(/[?&](token|confirmation_token)=/)
      expect(src, file).not.toMatch(/success\?[^`"']*token/)
    }
  })

  it("the handoff uses sessionStorage, not the URL", () => {
    const src = code("src/lib/orders/confirmation-handoff.ts")
    expect(src).toMatch(/sessionStorage/)
    expect(src).not.toMatch(/searchParams|location\.search|router\.push/)
  })

  it("the route takes the token from the body, not the query", () => {
    const src = code("src/app/api/orders/confirmation/route.ts")
    expect(src).toMatch(/request\.json\(\)/)
    expect(src).not.toMatch(/searchParams\.get\(\s*["']token["']/)
  })
})
