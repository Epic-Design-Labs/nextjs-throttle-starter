import { NextResponse } from "next/server"
import {
  readConfirmationToken,
  isConfirmationTokenConfigured,
  ConfirmationTokenError,
} from "@/lib/orders/confirmation-token"
import { getOrderConfirmation } from "@/lib/throttle/orders"
import { ThrottleApiError } from "@/lib/throttle"
import { checkRateLimit, clientKeyFromHeaders } from "@/lib/http/rate-limit"

export const runtime = "nodejs"

const LIMIT = 20
const WINDOW_MS = 60 * 1000

/**
 * The order behind a guest's confirmation page.
 *
 * POST, not GET, and the token travels in the BODY. A token in a query
 * string ends up in the browser history, in `document.referrer` on the next
 * navigation, in any proxy or access log on the way, and in whatever the
 * buyer pastes into a support chat. This repository has already had to close
 * the referrer path once; there is no reason to open it again for a
 * credential.
 *
 * The order id in the request is NOT trusted. It is used to fetch the order,
 * and the order is returned only if it belongs to the cart the token was
 * signed for. Someone who guesses or is shown an order id holds no token for
 * that cart, and a real buyer's token opens their own order and nothing else.
 */
export async function POST(request: Request) {
  if (!isConfirmationTokenConfigured()) {
    // The starter's state when no backend is configured. Not an error: the
    // page falls back to the confirmation without line items.
    return NextResponse.json(
      { error: "This store cannot issue order confirmations." },
      { status: 503, headers: { "cache-control": "no-store" } }
    )
  }

  const rate = checkRateLimit(
    clientKeyFromHeaders(request.headers, "order-confirmation"),
    { limit: LIMIT, windowMs: WINDOW_MS }
  )
  if (!rate.ok) {
    return NextResponse.json(
      { error: "Too many requests." },
      {
        status: 429,
        headers: {
          "cache-control": "no-store",
          "retry-after": String(
            Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))
          ),
        },
      }
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { error: "Invalid request." },
      { status: 400, headers: { "cache-control": "no-store" } }
    )
  }

  const { orderId, token } = (body ?? {}) as {
    orderId?: unknown
    token?: unknown
  }
  if (typeof orderId !== "string" || !orderId || orderId.length > 200) {
    return NextResponse.json(
      { error: "Invalid request." },
      { status: 400, headers: { "cache-control": "no-store" } }
    )
  }
  if (typeof token !== "string" || !token || token.length > 2000) {
    return NextResponse.json(
      { error: "Invalid request." },
      { status: 400, headers: { "cache-control": "no-store" } }
    )
  }

  let cartId: string
  try {
    ;({ cartId } = readConfirmationToken(token))
  } catch (error) {
    if (error instanceof ConfirmationTokenError) {
      // One answer for every reason - bad signature, wrong version, expired.
      // Telling them apart turns this into an oracle for forging attempts.
      return NextResponse.json(
        { error: "This confirmation link is no longer valid." },
        { status: 403, headers: { "cache-control": "no-store" } }
      )
    }
    throw error
  }

  let order: Awaited<ReturnType<typeof getOrderConfirmation>>
  try {
    order = await getOrderConfirmation(orderId)
  } catch (error) {
    // A missing order answers EXACTLY as someone else's order does. Letting
    // "no such order" look different from "not yours" hands back the one bit
    // an enumeration run is after: which ids are real. A 500 here would have
    // been that difference.
    // Read the status rather than relying on `instanceof`: the SDK and the
    // client wrapper can each construct their own error class, and an
    // identity check that quietly fails would turn every missing order into
    // the 502 below - which is the enumeration difference all over again.
    const status = ThrottleApiError.is(error)
      ? error.status
      : (error as { status?: unknown } | null)?.status
    if (status === 404) {
      return NextResponse.json(
        { error: "This confirmation link is no longer valid." },
        { status: 403, headers: { "cache-control": "no-store" } }
      )
    }
    // A backend that cannot be reached is NOT "that order is not yours".
    // Collapsing an outage into a refusal tells a buyer their own order is
    // not theirs, which is the worse of the two lies.
    console.error(
      `[order-confirmation] lookup failed for ${JSON.stringify(orderId)}:`,
      error
    )
    return NextResponse.json(
      { error: "Could not load this order right now." },
      { status: 502, headers: { "cache-control": "no-store" } }
    )
  }

  // The check the whole design rests on. The token proves which cart was
  // being checked out; this proves the order asked for is that cart's.
  const orderCartId = (order as { cartId?: string | null }).cartId
  if (!orderCartId || orderCartId !== cartId) {
    // Deliberately the same 403 as a bad token, and deliberately not "that
    // order exists but is not yours": either phrasing confirms the order id
    // is real, which is exactly what an enumeration attempt is looking for.
    return NextResponse.json(
      { error: "This confirmation link is no longer valid." },
      { status: 403, headers: { "cache-control": "no-store" } }
    )
  }

  return NextResponse.json(
    { order },
    // Someone's name, address and purchase. Never a shared cache, never a
    // disk cache, and not the browser's back-button cache either.
    { status: 200, headers: { "cache-control": "no-store" } }
  )
}
