import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { NextRequest } from "next/server"
import { createHttpSubscriber } from "@/lib/newsletter/http-subscriber"
import { SubscribeError } from "@/lib/newsletter/types"

beforeEach(() => {
  vi.resetModules()
  vi.unstubAllEnvs()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function postJson(body: unknown, headers: Record<string, string> = {}) {
  const { POST } = await import("@/app/api/newsletter/route")
  const res = await POST(
    new NextRequest("http://localhost/api/newsletter", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  )
  return { status: res.status, body: await res.json(), headers: res.headers }
}

/** Swap in a subscriber the test controls, and reset the module cache. */
async function useSubscriber(subscribe: (s: { email: string }) => Promise<void>) {
  const mod = await import("@/lib/newsletter")
  mod.resetSubscriberForTests()
  vi.spyOn(mod, "getSubscriber").mockReturnValue({ name: "test", subscribe })
  const limiter = await import("@/lib/http/rate-limit")
  limiter.resetRateLimitsForTests()
}

describe("POST /api/newsletter", () => {
  it("subscribes a valid address", async () => {
    const seen: string[] = []
    await useSubscriber(async ({ email }) => {
      seen.push(email)
    })

    const { status, body } = await postJson({ email: "dana@example.com" })
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(seen).toEqual(["dana@example.com"])
  })

  it("reports a provider failure instead of claiming success", async () => {
    // The whole point of this route. The old form said "Thanks for
    // subscribing!" no matter what, including when nothing happened.
    await useSubscriber(async () => {
      throw new SubscribeError("provider said no", 500)
    })

    const { status, body } = await postJson({ email: "dana@example.com" })
    expect(status).toBe(502)
    expect(body.ok).toBeUndefined()
    expect(body.error).toBeTruthy()
  })

  it.each([
    ["not-an-email", "plainly invalid"],
    ["a@b.com\r\nbcc: x@y.com", "a CRLF injection attempt"],
    ["x".repeat(250) + "@example.com", "over the length cap"],
  ])("rejects %s (%s)", async (email) => {
    let called = false
    await useSubscriber(async () => {
      called = true
    })

    const { status } = await postJson({ email })
    expect(status).toBe(400)
    expect(called).toBe(false)
  })

  it("answers a honeypot submission 200 and sends nothing", async () => {
    let called = false
    await useSubscriber(async () => {
      called = true
    })

    const { status, body } = await postJson({
      email: "bot@example.com",
      company: "Acme Spam Co",
    })
    expect(status).toBe(200)
    expect(body.ok).toBe(true)
    expect(called).toBe(false)
  })

  it("rejects a body over the ceiling", async () => {
    await useSubscriber(async () => {})
    const { status } = await postJson({
      email: "dana@example.com",
      padding: "x".repeat(5 * 1024),
    })
    expect(status).toBe(413)
  })

  it("rejects a body that is not JSON", async () => {
    await useSubscriber(async () => {})
    const { status } = await postJson("not json at all")
    expect(status).toBe(400)
  })

  it("rate limits after five signups", async () => {
    await useSubscriber(async () => {})

    const codes: number[] = []
    for (let i = 0; i < 7; i++) {
      const { status } = await postJson(
        { email: `person${i}@example.com` },
        { "x-forwarded-for": "198.51.100.7" }
      )
      codes.push(status)
    }

    expect(codes.slice(0, 5)).toEqual([200, 200, 200, 200, 200])
    expect(codes.slice(5)).toEqual([429, 429])
  })

  it("sets retry-after when it refuses", async () => {
    await useSubscriber(async () => {})
    let last: Headers | undefined
    for (let i = 0; i < 6; i++) {
      const r = await postJson(
        { email: `p${i}@example.com` },
        { "x-forwarded-for": "198.51.100.8" }
      )
      last = r.headers
    }
    expect(Number(last?.get("retry-after"))).toBeGreaterThan(0)
  })
})

describe("with no provider configured", () => {
  it("answers 503 in production rather than thanking the visitor", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("NEWSLETTER_API_KEY", "")
    vi.stubEnv("NEWSLETTER_ENDPOINT", "")

    const mod = await import("@/lib/newsletter")
    mod.resetSubscriberForTests()
    expect(mod.getSubscriber()).toBeNull()

    const limiter = await import("@/lib/http/rate-limit")
    limiter.resetRateLimitsForTests()

    const { status, body } = await postJson({ email: "dana@example.com" })
    expect(status).toBe(503)
    expect(body.ok).toBeUndefined()
  })

  it("falls back to the console subscriber in development", async () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("NEWSLETTER_API_KEY", "")
    vi.stubEnv("NEWSLETTER_ENDPOINT", "")

    const mod = await import("@/lib/newsletter")
    mod.resetSubscriberForTests()
    expect(mod.getSubscriber()?.name).toBe("console")
  })

  it("uses the http subscriber when both are set", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("NEWSLETTER_API_KEY", "key_123")
    vi.stubEnv("NEWSLETTER_ENDPOINT", "https://provider.example/subscribe")

    const mod = await import("@/lib/newsletter")
    mod.resetSubscriberForTests()
    expect(mod.getSubscriber()?.name).toBe("http")
  })
})

describe("the http subscriber", () => {
  function stubFetch(status: number) {
    const calls: { url: string; body: unknown }[] = []
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init.body)) })
      return new Response(status === 204 ? null : "{}", { status })
    })
    return calls
  }

  it("posts the address with a bearer token", async () => {
    const calls = stubFetch(200)
    const sub = createHttpSubscriber({
      endpoint: "https://provider.example/subscribe",
      apiKey: "key_123",
      listId: "list_9",
    })
    await sub.subscribe({ email: "dana@example.com", source: "footer" })

    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe("https://provider.example/subscribe")
    expect(calls[0].body).toMatchObject({
      email: "dana@example.com",
      list_id: "list_9",
      source: "footer",
    })
  })

  it("treats an already-subscribed 409 as success", async () => {
    stubFetch(409)
    const sub = createHttpSubscriber({
      endpoint: "https://provider.example/subscribe",
      apiKey: "k",
    })
    await expect(
      sub.subscribe({ email: "dana@example.com" })
    ).resolves.toBeUndefined()
  })

  it("throws on a provider error", async () => {
    stubFetch(500)
    const sub = createHttpSubscriber({
      endpoint: "https://provider.example/subscribe",
      apiKey: "k",
    })
    await expect(sub.subscribe({ email: "dana@example.com" })).rejects.toThrow(
      SubscribeError
    )
  })

  it("does not put the submitted address in the error message", async () => {
    // These strings end up in logs.
    stubFetch(422)
    const sub = createHttpSubscriber({
      endpoint: "https://provider.example/subscribe",
      apiKey: "k",
    })
    await expect(
      sub.subscribe({ email: "dana@example.com" })
    ).rejects.toThrow(/^(?!.*dana@example\.com).*$/)
  })
})

describe("a repeat signup is not a failure", () => {
  function provider(status: number, body: string) {
    vi.stubGlobal("fetch", async () => new Response(body, { status }))
    return createHttpSubscriber({
      endpoint: "https://provider.example/subscribe",
      apiKey: "k",
    })
  }

  it.each([
    ["Mailchimp", 400, '{"title":"Member Exists","detail":"dana@example.com is already a list member."}'],
    ["Buttondown", 400, '{"detail":"That email address is already subscribed."}'],
    ["a provider saying already a member", 422, '{"error":"Already a member"}'],
    ["a provider saying duplicate", 400, '{"error":"Duplicate subscriber"}'],
  ])("%s: resolves instead of throwing", async (_label, status, body) => {
    // If "already subscribed" failed while a new address succeeded, the form
    // would be an enumeration oracle: submit an address, read the status,
    // learn whether that person shops here.
    const sub = provider(status, body)
    await expect(
      sub.subscribe({ email: "dana@example.com" })
    ).resolves.toBeUndefined()
  })

  it("still throws on a genuine 4xx rejection", async () => {
    const sub = provider(400, '{"error":"Invalid API key"}')
    await expect(sub.subscribe({ email: "dana@example.com" })).rejects.toThrow(
      SubscribeError
    )
  })

  it("still throws on a 5xx that happens to contain the phrase", async () => {
    // A provider outage is a failure whatever its body says.
    const sub = provider(503, "upstream says already subscribed, retry later")
    await expect(sub.subscribe({ email: "dana@example.com" })).rejects.toThrow(
      SubscribeError
    )
  })

  it("never puts the provider body in the error it throws", async () => {
    // Mailchimp's detail echoes the submitted address back.
    const sub = provider(400, '{"detail":"dana@example.com is not valid."}')
    await expect(
      sub.subscribe({ email: "dana@example.com" })
    ).rejects.toThrow(/^(?!.*dana@example\.com).*$/)
  })
})

describe("the route answers the same either way", () => {
  it("returns 200 for a new address and for one already on the list", async () => {
    const limiter = await import("@/lib/http/rate-limit")
    const mod = await import("@/lib/newsletter")

    const results: number[] = []
    for (const status of [200, 409, 400]) {
      limiter.resetRateLimitsForTests()
      mod.resetSubscriberForTests()
      vi.stubGlobal(
        "fetch",
        async () =>
          new Response(status === 400 ? '{"title":"Member Exists"}' : "{}", {
            status,
          })
      )
      vi.spyOn(mod, "getSubscriber").mockReturnValue(
        createHttpSubscriber({
          endpoint: "https://provider.example/subscribe",
          apiKey: "k",
        })
      )
      const { status: code } = await postJson({ email: "dana@example.com" })
      results.push(code)
    }

    expect(results).toEqual([200, 200, 200])
  })
})
