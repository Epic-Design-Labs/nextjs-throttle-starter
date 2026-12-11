import { NextResponse } from "next/server"
import { newsletterSchema } from "@/lib/validators"
import { readBodyWithLimit, BODY_TOO_LARGE } from "@/lib/http/read-body"
import { getSubscriber } from "@/lib/newsletter"
import { SubscribeError } from "@/lib/newsletter/types"
import { checkRateLimit, clientKeyFromHeaders } from "@/lib/http/rate-limit"

export const runtime = "nodejs"

const LIMIT = 5
const WINDOW_MS = 10 * 60 * 1000 // 10 minutes
/** An email address and a source label. Nothing here is long. */
const MAX_BODY_BYTES = 4 * 1024

/**
 * Newsletter signup.
 *
 * The form this serves used to be a `setTimeout` that showed "Thanks for
 * subscribing!" and discarded the address. It is in the footer, so it made
 * that promise on every page of the site. Collecting an address and throwing
 * it away is worse than not asking: the visitor believes they will hear from
 * the store, and never does.
 */
export async function POST(request: Request) {
  const subscriber = getSubscriber()
  if (!subscriber) {
    console.error(
      "[newsletter] No provider configured. Set NEWSLETTER_API_KEY and NEWSLETTER_ENDPOINT."
    )
    return NextResponse.json(
      { error: "This store is not set up for newsletter signups yet." },
      { status: 503 }
    )
  }

  const rate = checkRateLimit(
    clientKeyFromHeaders(request.headers, "newsletter"),
    { limit: LIMIT, windowMs: WINDOW_MS }
  )
  if (!rate.ok) {
    return NextResponse.json(
      { error: "Too many signups. Please try again shortly." },
      {
        status: 429,
        headers: {
          "retry-after": String(Math.ceil((rate.resetAt - Date.now()) / 1000)),
        },
      }
    )
  }

  // Streamed with a byte ceiling, not read-then-measure.
  const raw = await readBodyWithLimit(request, MAX_BODY_BYTES)
  if (raw === BODY_TOO_LARGE) {
    return NextResponse.json({ error: "Request is too large." }, { status: 413 })
  }

  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 })
  }

  // Honeypot. A real person never fills this, so a filled one is answered
  // with the same 200 a success gets and nothing is sent: telling a bot it
  // was caught just teaches it to stop filling the field.
  const company = (payload as { company?: unknown })?.company
  if (typeof company === "string" && company.trim() !== "") {
    return NextResponse.json({ ok: true })
  }

  const parsed = newsletterSchema.safeParse(payload)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid email address." },
      { status: 400 }
    )
  }

  try {
    await subscriber.subscribe({
      email: parsed.data.email,
      source: "footer",
    })
  } catch (error) {
    // Never report a failed signup as success - that is the bug this route
    // exists to fix.
    const status = error instanceof SubscribeError ? error.status : undefined
    console.error(
      `[newsletter] provider failed${status ? ` (${status})` : ""}`,
      error instanceof Error ? error.message : error
    )
    return NextResponse.json(
      { error: "We couldn't sign you up just now. Please try again later." },
      { status: 502 }
    )
  }

  // The same answer whether or not the address was already on the list.
  // Saying "you are already subscribed" turns the form into a way to find out
  // who shops here.
  return NextResponse.json({ ok: true })
}
