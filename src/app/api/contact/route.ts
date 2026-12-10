import { NextResponse } from "next/server"
import { contactFormSchema } from "@/lib/validators"
import { getMailer } from "@/lib/mail"
import { MailSendError } from "@/lib/mail/types"
import { checkRateLimit, clientKeyFromHeaders } from "@/lib/http/rate-limit"
import { contactInbox } from "@/lib/config"

export const runtime = "nodejs"

const LIMIT = 5
const WINDOW_MS = 10 * 60 * 1000 // 10 minutes
/** Comfortably above a 5000-character message plus the other fields. */
const MAX_BODY_BYTES = 32 * 1024

export async function POST(request: Request) {
  // The inbox is configuration, not something the submitter can influence.
  // A form that takes its recipient from the request is an open relay.
  const inbox = contactInbox()
  if (!inbox) {
    console.error(
      "[contact] No inbox configured. Set CONTACT_INBOX or siteConfig.contact.email."
    )
    return NextResponse.json(
      { error: "This store is not set up to receive messages yet." },
      { status: 503 }
    )
  }

  const mailer = getMailer()
  if (!mailer) {
    console.error("[contact] No mailer configured. Set MAIL_API_KEY and MAIL_FROM.")
    return NextResponse.json(
      { error: "This store is not set up to receive messages yet." },
      { status: 503 }
    )
  }

  const rate = checkRateLimit(clientKeyFromHeaders(request.headers, "contact"), {
    limit: LIMIT,
    windowMs: WINDOW_MS,
  })
  if (!rate.ok) {
    return NextResponse.json(
      { error: "Too many messages. Please try again shortly." },
      {
        status: 429,
        headers: {
          "retry-after": String(Math.ceil((rate.resetAt - Date.now()) / 1000)),
        },
      }
    )
  }

  // Cap the body before parsing it. The schema bounds each field, but that
  // check happens after JSON.parse has already materialised whatever was
  // sent, so the limit has to be applied first.
  const declaredLength = Number(request.headers.get("content-length") ?? "0")
  if (declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Message is too large." }, { status: 413 })
  }

  let payload: unknown
  try {
    const raw = await request.text()
    // content-length is a claim; check what actually arrived too.
    if (raw.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Message is too large." }, { status: 413 })
    }
    payload = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 })
  }

  // Honeypot. A real buyer never fills a field they cannot see; most naive
  // bots fill everything. Answer 200 so the bot has nothing to tune against.
  const honeypot = (payload as { company?: unknown } | null)?.company
  if (typeof honeypot === "string" && honeypot.trim() !== "") {
    console.info("[contact] Honeypot triggered; message dropped.")
    return NextResponse.json({ ok: true })
  }

  // Validated here as well as in the browser. Client-side validation is a
  // convenience for the buyer; it is not a control.
  const parsed = contactFormSchema.safeParse(payload)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid submission." },
      { status: 400 }
    )
  }

  const { name, email, subject, message } = parsed.data

  try {
    await mailer.send({
      to: inbox,
      // The sender is the store's own verified address (set by MAIL_FROM).
      // The buyer's address goes in reply-to: putting a submitted address in
      // `from` spoofs your own domain and fails DMARC.
      replyTo: email,
      subject: `[Contact] ${subject}`,
      text: [
        `From: ${name} <${email}>`,
        `Subject: ${subject}`,
        "",
        message,
      ].join("\n"),
    })
  } catch (error) {
    // Never report success for a message that was not accepted. The buyer
    // gets one chance to tell you something; a false "sent" loses it silently.
    const status = error instanceof MailSendError ? error.status : undefined
    console.error("[contact] Send failed.", { status, error })
    return NextResponse.json(
      { error: "We could not send your message. Please try again." },
      { status: 502 }
    )
  }

  return NextResponse.json({ ok: true })
}
