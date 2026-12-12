import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { contactFormSchema } from "@/lib/validators"
import { clientKeyFromHeaders, resetRateLimitsForTests } from "@/lib/http/rate-limit"

const send = vi.fn()

vi.mock("@/lib/mail", async () => {
  const actual = await vi.importActual<typeof import("@/lib/mail")>("@/lib/mail")
  return { ...actual, getMailer: () => ({ name: "test", send }) }
})

vi.mock("@/lib/config", async () => {
  const actual = await vi.importActual<typeof import("@/lib/config")>("@/lib/config")
  return { ...actual, contactInbox: () => "store@example.com" }
})

const VALID = {
  name: "Dana",
  email: "dana@example.com",
  subject: "Order question",
  message: "I would like to know about my order status please.",
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/contact", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })
}

async function route() {
  return (await import("@/app/api/contact/route")).POST
}

beforeEach(() => {
  resetRateLimitsForTests()
  send.mockReset()
  send.mockResolvedValue(undefined)
})

afterEach(() => {
  delete process.env.TRUSTED_PROXY_HOPS
  vi.restoreAllMocks()
})

describe("mail header injection", () => {
  // `subject` becomes a mail header. A newline in a header value is how an
  // injected Bcc: is added, and the mailer is provider-agnostic, so nothing
  // downstream can be relied on to strip it.
  const CRLF_PAYLOADS = [
    "Order\r\nBcc: attacker@example.com",
    "Order\nBcc: attacker@example.com",
    "Order\rBcc: attacker@example.com",
  ]

  it.each(CRLF_PAYLOADS)("rejects a line break in subject: %j", (subject) => {
    expect(contactFormSchema.safeParse({ ...VALID, subject }).success).toBe(false)
  })

  it.each(CRLF_PAYLOADS)("rejects a line break in name: %j", (name) => {
    expect(contactFormSchema.safeParse({ ...VALID, name }).success).toBe(false)
  })

  it("rejects a line break in the email address", () => {
    const email = "dana@example.com\r\nBcc: attacker@example.com"
    expect(contactFormSchema.safeParse({ ...VALID, email }).success).toBe(false)
  })

  it("never reaches the mailer with an injected header", async () => {
    const POST = await route()
    const res = await POST(
      post(
        { ...VALID, subject: "Order\r\nBcc: attacker@example.com" },
        { "x-forwarded-for": "198.51.100.1" }
      )
    )
    expect(res.status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })

  it("still allows line breaks in the message body", () => {
    const message = "Line one.\nLine two, which makes this long enough."
    expect(contactFormSchema.safeParse({ ...VALID, message }).success).toBe(true)
  })
})

describe("field length limits", () => {
  it("rejects an oversized message", () => {
    const message = "x".repeat(5001)
    expect(contactFormSchema.safeParse({ ...VALID, message }).success).toBe(false)
  })

  it("rejects an oversized name and subject", () => {
    expect(
      contactFormSchema.safeParse({ ...VALID, name: "x".repeat(101) }).success
    ).toBe(false)
    expect(
      contactFormSchema.safeParse({ ...VALID, subject: "x".repeat(201) }).success
    ).toBe(false)
  })

  it("rejects an oversized body with 413 before parsing it", async () => {
    const POST = await route()
    const res = await POST(
      post(
        { ...VALID, message: "x".repeat(40_000) },
        { "x-forwarded-for": "198.51.100.2" }
      )
    )
    expect(res.status).toBe(413)
    expect(send).not.toHaveBeenCalled()
  })
})

describe("clientKeyFromHeaders", () => {
  it("takes the right-most hop, not the attacker-controlled left-most", () => {
    // A caller forges the left entries; the edge appends what it saw.
    const headers = new Headers({
      "x-forwarded-for": "1.1.1.1, 2.2.2.2, 203.0.113.9",
    })
    expect(clientKeyFromHeaders(headers, "contact")).toBe("contact:203.0.113.9")
  })

  it("cannot be bypassed by prepending a different forged client", () => {
    const a = clientKeyFromHeaders(
      new Headers({ "x-forwarded-for": "9.9.9.9, 203.0.113.9" }),
      "contact"
    )
    const b = clientKeyFromHeaders(
      new Headers({ "x-forwarded-for": "8.8.8.8, 203.0.113.9" }),
      "contact"
    )
    // Same real peer, so the same bucket despite the differing forged prefix.
    expect(a).toBe(b)
  })

  it("skips extra hops when TRUSTED_PROXY_HOPS says so", () => {
    process.env.TRUSTED_PROXY_HOPS = "1"
    const headers = new Headers({
      "x-forwarded-for": "203.0.113.9, 10.0.0.1",
    })
    expect(clientKeyFromHeaders(headers, "contact")).toBe("contact:203.0.113.9")
  })

  it("falls back when the header is absent", () => {
    expect(clientKeyFromHeaders(new Headers(), "contact")).toBe("contact:unknown")
    expect(
      clientKeyFromHeaders(new Headers({ "x-real-ip": "203.0.113.4" }), "contact")
    ).toBe("contact:203.0.113.4")
  })
})

describe("rate limit cannot be bypassed by varying the forged prefix", () => {
  it("counts spoofed-prefix requests against the same bucket", async () => {
    const POST = await route()
    for (let i = 0; i < 5; i++) {
      const res = await POST(
        post(VALID, { "x-forwarded-for": `10.0.0.${i}, 198.51.100.77` })
      )
      expect(res.status).toBe(200)
    }
    const blocked = await POST(
      post(VALID, { "x-forwarded-for": "10.0.0.99, 198.51.100.77" })
    )
    expect(blocked.status).toBe(429)
  })
})

describe("body ceiling is enforced on the stream, not after the read", () => {
  it("stops a chunked body with no content-length", async () => {
    const { readBodyWithLimit, BODY_TOO_LARGE } = await import("@/lib/http/read-body")

    let produced = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        // Would run to 10 MB if nothing stopped it.
        if (produced >= 10 * 1024 * 1024) return controller.close()
        const chunk = new Uint8Array(64 * 1024)
        produced += chunk.byteLength
        controller.enqueue(chunk)
      },
    })

    const request = new Request("http://localhost/api/contact", {
      method: "POST",
      body,
      // @ts-expect-error duplex is required for a stream body in undici
      duplex: "half",
    })

    expect(await readBodyWithLimit(request, 32 * 1024)).toBe(BODY_TOO_LARGE)
    // It gave up near the ceiling instead of draining the whole stream.
    expect(produced).toBeLessThan(1024 * 1024)
  })

  it("measures bytes, not UTF-16 code units", async () => {
    const { readBodyWithLimit, BODY_TOO_LARGE } = await import("@/lib/http/read-body")
    // 20 four-byte characters: 20 code units as a string, 80 bytes on the wire.
    const text = "\u{1F600}".repeat(20)
    const request = new Request("http://localhost/api/contact", {
      method: "POST",
      body: text,
    })
    expect(await readBodyWithLimit(request, 50)).toBe(BODY_TOO_LARGE)
  })

  it("returns the body unchanged when it fits", async () => {
    const { readBodyWithLimit } = await import("@/lib/http/read-body")
    const request = new Request("http://localhost/api/contact", {
      method: "POST",
      body: JSON.stringify(VALID),
    })
    expect(await readBodyWithLimit(request, 32 * 1024)).toBe(JSON.stringify(VALID))
  })
})

describe("a saturated limiter protects limited clients without locking out new ones", () => {
  it("still serves a new legitimate client while a flood fills the map", async () => {
    const { checkRateLimit, MAX_BUCKETS } = await import("@/lib/http/rate-limit")
    const opts = { limit: 5, windowMs: 60_000 }

    // A flood of keys that each send once, so none of them is limited.
    for (let i = 0; i < MAX_BUCKETS + 500; i++) {
      checkRateLimit(`contact:flood-${i}`, opts)
    }

    // Failing closed here would lock this person out of the contact form
    // because somebody else filled the map.
    expect(checkRateLimit("contact:198.51.100.250", opts).ok).toBe(true)
  })

  it("refuses new keys rather than evicting a live bucket", async () => {
    const { checkRateLimit, MAX_BUCKETS, trackedKeyCountForTests } = await import(
      "@/lib/http/rate-limit"
    )
    const opts = { limit: 5, windowMs: 60_000 }

    // A real client, already limited.
    const victim = "contact:198.51.100.200"
    for (let i = 0; i < 5; i++) checkRateLimit(victim, opts)
    expect(checkRateLimit(victim, opts).ok).toBe(false)

    // Flood with distinct keys to saturate the map.
    for (let i = 0; i < MAX_BUCKETS + 50; i++) {
      checkRateLimit(`contact:flood-${i}`, opts)
    }

    expect(trackedKeyCountForTests()).toBeLessThanOrEqual(MAX_BUCKETS)
    // The victim's bucket survived, so their count was not reset by the
    // flood. Evicting a limited bucket is itself the bypass.
    expect(checkRateLimit(victim, opts).ok).toBe(false)
  })

  it("evicts unlimited buckets before it ever refuses anyone", async () => {
    const { checkRateLimit, MAX_BUCKETS, trackedKeyCountForTests } = await import(
      "@/lib/http/rate-limit"
    )
    const opts = { limit: 5, windowMs: 60_000 }

    for (let i = 0; i < MAX_BUCKETS; i++) checkRateLimit(`contact:one-shot-${i}`, opts)
    expect(trackedKeyCountForTests()).toBe(MAX_BUCKETS)

    // The map is full of clients that sent once. A new arrival is admitted,
    // and the map stays within its ceiling.
    expect(checkRateLimit("contact:newcomer", opts).ok).toBe(true)
    expect(trackedKeyCountForTests()).toBeLessThanOrEqual(MAX_BUCKETS)
  })
})

describe("eviction prefers the clients with the least to lose", () => {
  it("evicts count-1 buckets and leaves a part-way client's count intact", async () => {
    const { checkRateLimit, MAX_BUCKETS, resetRateLimitsForTests: reset } =
      await import("@/lib/http/rate-limit")
    reset()
    const opts = { limit: 5, windowMs: 60_000 }

    // A real buyer four requests into their allowance.
    const partway = "contact:198.51.100.90"
    for (let i = 0; i < 4; i++) checkRateLimit(partway, opts)

    // Fill the rest of the map with clients that sent once.
    for (let i = 0; i < MAX_BUCKETS; i++) {
      checkRateLimit(`contact:single-${i}`, opts)
    }

    // Admitting a newcomer evicts count-1 buckets, not the part-way client.
    expect(checkRateLimit("contact:newcomer-2", opts).ok).toBe(true)

    // The part-way client has one request left, then is limited - their
    // count was not handed back.
    expect(checkRateLimit(partway, opts).ok).toBe(true)
    expect(checkRateLimit(partway, opts).ok).toBe(false)
  })
})

describe("one map, limits that are not all the same", () => {
  /**
   * Every scope in this app shares one bucket map, and their limits differ by
   * a lot: 5 for the contact form and the newsletter, 20 for a cart ownership
   * refusal, 30 for cart creation, 120 for work on a proven cart.
   *
   * Eviction escalates by count, and its one rule is that a bucket which is
   * ALREADY limited is never evicted - resetting a blocked client is the
   * bypass the whole design exists to avoid. That rule has to be read against
   * the limit the bucket was created with. Read against the limit of
   * whichever caller happened to trigger the sweep, a request on the
   * highest-limit scope sweeps away blocked clients of every lower one.
   */
  it("never evicts a blocked client just because another scope has a bigger limit", async () => {
    const { checkRateLimit, MAX_BUCKETS, resetRateLimitsForTests: reset } =
      await import("@/lib/http/rate-limit")
    reset()

    const WINDOW_MS = 60_000
    const SMALL = { limit: 5, windowMs: WINDOW_MS }
    const BIG = { limit: 120, windowMs: WINDOW_MS }

    // A client of the small-limit scope who has spent their allowance.
    for (let i = 0; i < SMALL.limit; i++) {
      checkRateLimit("contact:blocked-client", SMALL)
    }
    expect(checkRateLimit("contact:blocked-client", SMALL).ok).toBe(false)

    // Fill the map with buckets whose counts sit above the small limit but
    // below the big one - the band the escalating sweep walks through.
    for (let i = 0; i < MAX_BUCKETS; i++) {
      const key = `cart:filler-${i}`
      for (let n = 0; n < 6; n++) checkRateLimit(key, BIG)
    }

    // A newcomer on the BIG scope forces a sweep.
    checkRateLimit("cart:newcomer", BIG)

    // The blocked small-scope client must still be blocked. If the sweep
    // dropped their bucket they are handed a fresh allowance, which is the
    // bypass.
    expect(checkRateLimit("contact:blocked-client", SMALL).ok).toBe(false)
    reset()
  })
})
