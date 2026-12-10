import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { createHttpMailer, createMailerFromEnv, MailSendError } from "@/lib/mail"
import { US_STATES, findUsState, isUsStateCode } from "@/lib/us-states"

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  vi.unstubAllGlobals()
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("createMailerFromEnv", () => {
  it("returns an http mailer when a key and sender are both set", () => {
    process.env.MAIL_API_KEY = "key_123"
    process.env.MAIL_FROM = "store@example.com"
    expect(createMailerFromEnv()?.name).toBe("http")
  })

  it("needs both: a key without a sender is not configured", () => {
    process.env.MAIL_API_KEY = "key_123"
    delete process.env.MAIL_FROM
    vi.stubEnv("NODE_ENV", "production")
    expect(createMailerFromEnv()).toBeNull()
  })

  it("falls back to the console mailer outside production", () => {
    delete process.env.MAIL_API_KEY
    delete process.env.MAIL_FROM
    vi.stubEnv("NODE_ENV", "development")
    expect(createMailerFromEnv()?.name).toBe("console")
  })

  it("returns null in production rather than a console mailer", () => {
    delete process.env.MAIL_API_KEY
    delete process.env.MAIL_FROM
    vi.stubEnv("NODE_ENV", "production")
    // A console mailer on a live site looks exactly like a working one.
    expect(createMailerFromEnv()).toBeNull()
  })
})

describe("createHttpMailer", () => {
  function mailerWithFetch(response: Response) {
    const fetchMock = vi.fn().mockResolvedValue(response)
    vi.stubGlobal("fetch", fetchMock)
    return {
      fetchMock,
      mailer: createHttpMailer({
        endpoint: "https://provider.example/send",
        apiKey: "key_123",
        from: "store@example.com",
      }),
    }
  }

  it("posts the message with the configured sender and a bearer token", async () => {
    const { mailer, fetchMock } = mailerWithFetch(
      new Response("{}", { status: 200 })
    )
    await mailer.send({
      to: "store@example.com",
      subject: "Hello",
      text: "Body",
      replyTo: "buyer@example.com",
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(init.body)
    expect(body.from).toBe("store@example.com")
    expect(body.to).toEqual(["store@example.com"])
    expect(body.reply_to).toBe("buyer@example.com")
    expect(init.headers.authorization).toBe("Bearer key_123")
  })

  it("throws MailSendError with the status when the provider rejects it", async () => {
    const { mailer } = mailerWithFetch(new Response("nope", { status: 422 }))
    await expect(
      mailer.send({ to: "a@example.com", subject: "s", text: "t" })
    ).rejects.toMatchObject({ name: "MailSendError", status: 422 })
  })

  it("does not put the provider's error body in the error message", async () => {
    const { mailer } = mailerWithFetch(
      new Response("buyer@example.com is suppressed", { status: 403 })
    )
    try {
      await mailer.send({ to: "a@example.com", subject: "s", text: "t" })
      expect.unreachable("send should have thrown")
    } catch (error) {
      expect(error).toBeInstanceOf(MailSendError)
      // These payloads echo the submission, and the error reaches the logs.
      expect((error as Error).message).not.toContain("buyer@example.com")
    }
  })
})

describe("US_STATES", () => {
  it("has 50 states plus DC and 5 territories", () => {
    expect(US_STATES).toHaveLength(56)
  })

  it("includes DC and the territories a carrier treats as states", () => {
    for (const code of ["DC", "PR", "GU", "VI", "AS", "MP"]) {
      expect(isUsStateCode(code)).toBe(true)
    }
  })

  it("has no duplicate or malformed codes", () => {
    const codes = US_STATES.map((s) => s.code)
    expect(new Set(codes).size).toBe(codes.length)
    for (const code of codes) expect(code).toMatch(/^[A-Z]{2}$/)
  })

  it("looks up case-insensitively and tolerates whitespace", () => {
    expect(findUsState(" tx ")?.name).toBe("Texas")
    expect(findUsState("Tx")?.code).toBe("TX")
    expect(findUsState("ZZ")).toBeUndefined()
  })
})
