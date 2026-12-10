import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { resetRateLimitsForTests } from "@/lib/http/rate-limit"

// The contact form used to setTimeout and show "Message sent!". These tests
// exist so that a message is either delivered or reported as failed, never
// silently dropped behind a success response.

const send = vi.fn()

vi.mock("@/lib/mail", async () => {
  const actual = await vi.importActual<typeof import("@/lib/mail")>("@/lib/mail")
  return {
    ...actual,
    getMailer: () => ({ name: "test", send }),
  }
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
  vi.restoreAllMocks()
})

describe("POST /api/contact", () => {
  it("sends a valid message to the configured inbox", async () => {
    const POST = await route()
    const res = await POST(post(VALID, { "x-forwarded-for": "10.0.0.1" }))

    expect(res.status).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
    const message = send.mock.calls[0][0]
    expect(message.to).toBe("store@example.com")
    expect(message.text).toContain("I would like to know about my order status")
  })

  it("puts the buyer in reply-to, never in from", async () => {
    const POST = await route()
    await POST(post(VALID, { "x-forwarded-for": "10.0.0.2" }))

    const message = send.mock.calls[0][0]
    // Spoofing your own domain with a submitted address fails DMARC.
    expect(message.replyTo).toBe("dana@example.com")
    expect(message).not.toHaveProperty("from")
  })

  it("reports a 502 when the provider rejects the message", async () => {
    send.mockRejectedValue(new Error("provider down"))
    const POST = await route()
    const res = await POST(post(VALID, { "x-forwarded-for": "10.0.0.3" }))

    // The buyer must not be told it was sent.
    expect(res.status).toBe(502)
    expect((await res.json()).error).toMatch(/could not send/i)
  })

  it("rejects an invalid submission server-side", async () => {
    const POST = await route()
    const res = await POST(
      post({ ...VALID, email: "not-an-email" }, { "x-forwarded-for": "10.0.0.4" })
    )

    expect(res.status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })

  it("validates even when the browser did not", async () => {
    const POST = await route()
    const res = await POST(post({ name: "x" }, { "x-forwarded-for": "10.0.0.5" }))
    expect(res.status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })

  it("drops a honeypot submission without sending, and without telling the bot", async () => {
    const POST = await route()
    const res = await POST(
      post({ ...VALID, company: "Acme" }, { "x-forwarded-for": "10.0.0.6" })
    )

    expect(res.status).toBe(200)
    expect(send).not.toHaveBeenCalled()
  })

  it("rate limits one client without affecting another", async () => {
    const POST = await route()
    const headers = { "x-forwarded-for": "10.0.0.7" }

    for (let i = 0; i < 5; i++) {
      expect((await POST(post(VALID, headers))).status).toBe(200)
    }
    const blocked = await POST(post(VALID, headers))
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get("retry-after")).toBeTruthy()

    const other = await POST(post(VALID, { "x-forwarded-for": "10.0.0.8" }))
    expect(other.status).toBe(200)
  })

  it("returns 400 for a body that is not JSON", async () => {
    const POST = await route()
    const res = await POST(
      new Request("http://localhost/api/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not json",
      })
    )
    expect(res.status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })
})
