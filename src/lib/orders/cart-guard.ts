import "server-only"

import { NextResponse } from "next/server"
import { checkRateLimit, clientKeyFromHeaders } from "@/lib/http/rate-limit"
import { verifyCartToken } from "./cart-ownership"
import { CART_TOKEN_HEADER } from "./cart-token-header"

/**
 * The one place a cart route decides whether to do the work.
 *
 * Two questions, in this order: may this caller touch this cart, and have
 * they asked too often. Both live here rather than at the seven call sites
 * for the same reason the consent check lives inside `track()`: a handler
 * added later that forgets a line is the bug, and seven copies of a rule
 * drift apart.
 *
 * Call it BEFORE anything reaches the backend. Not only so an unauthorised
 * or over-eager request costs nothing, but because a check that ran after
 * the lookup would answer 404 for an invented cart id and something else for
 * a real one, which is an enumeration oracle with a refusal wrapped around
 * it. Checked first, every unproven id gets the identical 403.
 */

/** Per minute, per cart, once ownership is proven. */
const CART_LIMIT = 120
/** Per minute, per IP, counted only when ownership is REFUSED. */
const REFUSED_LIMIT = 20
const WINDOW_MS = 60 * 1000

function tooManyRequests(resetAt: number): NextResponse {
  return NextResponse.json(
    {
      // The cart routes' error shape, not the flat `{ error: string }` the
      // contact and newsletter routes use - the store reads
      // `payload.error.message`, and a mismatch here surfaces as
      // "undefined" in the buyer's toast.
      error: {
        code: "rate_limited",
        message: "Too many requests. Please slow down and try again.",
      },
    },
    {
      status: 429,
      headers: {
        "cache-control": "no-store",
        "retry-after": String(
          Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))
        ),
      },
    }
  )
}

function forbidden(): NextResponse {
  return NextResponse.json(
    {
      error: {
        code: "cart_not_owned",
        // One sentence for every refusal - no token, wrong cart, expired,
        // forged, or a cart that was never real. "That cart exists but is
        // not yours" is the sentence an enumeration attempt is looking for.
        message: "This cart is not available to you.",
      },
    },
    { status: 403 }
  )
}

/**
 * Proof that the caller may use this cart.
 *
 * A Throttle cart id is a bearer name, and these routes take it from the URL
 * path. Before this, knowing a stranger's cart id was enough to add items to
 * it, change quantities, delete lines, apply or strip a discount code, and
 * drive its shipping quote. Nothing in the request said who the asker was.
 *
 * A refusal is also counted, keyed on the caller's IP rather than the cart.
 * The guard answers before the backend is touched, so a refused request is
 * cheap - but it is not free, and someone walking cart ids should not get
 * unlimited cheap attempts. Keyed on the IP because there is no proven cart
 * to key on yet, and counted ONLY on refusal, so a shopper whose requests
 * are proven never touches this bucket. The one buyer who does is the one
 * carrying a cart from before ownership tokens existed, and they spend a
 * single refusal before the store rebuilds.
 *
 * There is no "unconfigured" branch. These routes already answer 503 without
 * `THROTTLE_API_KEY`, and `deriveSigningKey` falls back to that same key, so
 * a store whose cart routes are reachable can always sign. The guard cannot
 * degrade into waving everything through.
 */
function requireCartOwnership(req: Request, cartId: string): NextResponse | null {
  if (verifyCartToken(req.headers.get(CART_TOKEN_HEADER), cartId)) return null

  const rate = checkRateLimit(
    clientKeyFromHeaders(req.headers, "cart-refused"),
    { limit: REFUSED_LIMIT, windowMs: WINDOW_MS }
  )
  return rate.ok ? forbidden() : tooManyRequests(rate.resetAt)
}

/**
 * How often one cart may be worked on.
 *
 * Keyed on the CART, not the caller's IP, and deliberately. Every other
 * limiter in this repository keys on the IP, which is right for a contact
 * form: the thing being protected is the mailbox, and one abuser is one
 * address. Here the thing being protected is a backend cart, and the IP is
 * the wrong name for it - a mobile carrier or an office NAT puts hundreds of
 * unrelated shoppers behind one address, and an IP-keyed limit on the
 * chattiest routes in the store means the busiest carrier's customers stop
 * being able to shop. That failure is silent and looks like the store being
 * broken.
 *
 * It is safe to key on the cart only because this runs AFTER ownership is
 * proven. Keyed on a cart id straight off the URL, anyone could spend a
 * stranger's budget and lock them out of their own cart, which turns a rate
 * limit into a denial of service aimed at one shopper.
 *
 * 120 a minute is two a second for a single cart, far above a person
 * clicking: the chattiest real sequence is the checkout address calc, which
 * the page already debounces at 500ms. It is low enough to bound a client
 * stuck in a retry loop, which is what this is actually for.
 */
function limitCartWork(cartId: string): NextResponse | null {
  const rate = checkRateLimit(`cart:${cartId}`, {
    limit: CART_LIMIT,
    windowMs: WINDOW_MS,
  })
  return rate.ok ? null : tooManyRequests(rate.resetAt)
}

/**
 * What every cart route calls, first thing, before touching the backend.
 * Returns a response to send, or null to carry on.
 */
export function guardCartRequest(
  req: Request,
  cartId: string
): NextResponse | null {
  return requireCartOwnership(req, cartId) ?? limitCartWork(cartId)
}

export { CART_LIMIT, REFUSED_LIMIT, WINDOW_MS }
