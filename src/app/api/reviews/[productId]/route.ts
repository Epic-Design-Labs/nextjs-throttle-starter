import { NextResponse } from "next/server"
import { getReviewProvider } from "@/lib/reviews"
import { isSafeProductId, ReviewLookupError } from "@/lib/reviews/types"
import { checkRateLimit, clientKeyFromHeaders } from "@/lib/http/rate-limit"

export const runtime = "nodejs"

const LIMIT = 60
const WINDOW_MS = 60 * 1000

/** Long enough to spare the provider a call per pageview, short enough that
 *  a new review shows up the same day. */
const CACHE_SECONDS = 300

/**
 * Aggregate review score for one product, from the configured provider.
 *
 * A route rather than part of the page render, on purpose. Product pages are
 * cached, and a review service that is down during a revalidation would bake
 * "no reviews" into the cached HTML and serve it as truth until the next one
 * - the outage-caching failure this repository has a rule about. Fetched
 * here, a provider outage costs the stars on that view and nothing else.
 *
 * Stars that come from the CATALOG do not use this route. `product.reviews`
 * is already in the payload and renders server-side, with no extra request.
 * This is for the store whose reviews live somewhere the catalog does not
 * know about, which is most stores running a third-party review service.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ productId: string }> }
) {
  const provider = getReviewProvider()
  if (!provider) {
    // Not an error worth logging on every request: no provider is the
    // starter's default state, and the client simply draws no stars.
    return NextResponse.json(
      { error: "This store has no review provider configured." },
      { status: 503 }
    )
  }

  const rate = checkRateLimit(clientKeyFromHeaders(request.headers, "reviews"), {
    limit: LIMIT,
    windowMs: WINDOW_MS,
  })
  if (!rate.ok) {
    return NextResponse.json(
      { error: "Too many requests." },
      {
        status: 429,
        headers: {
          "retry-after": String(Math.ceil((rate.resetAt - Date.now()) / 1000)),
        },
      }
    )
  }

  const { productId } = await params

  // Rejected before it reaches the provider. The id goes into a URL that
  // carries the provider's credentials, and into a log line.
  if (!isSafeProductId(productId)) {
    return NextResponse.json({ error: "Invalid product id." }, { status: 400 })
  }

  try {
    const summary = await provider.getSummary(productId)
    // `null` is a real answer - this product has no reviews - and is safe to
    // cache. A failure below is not, and must not be.
    return NextResponse.json(
      { summary },
      {
        headers: {
          "cache-control": `public, s-maxage=${CACHE_SECONDS}, stale-while-revalidate=${CACHE_SECONDS}`,
        },
      }
    )
  } catch (error) {
    if (error instanceof ReviewLookupError) {
      // Quoted, so a control character in the id cannot forge a log line
      // even if the check above is ever loosened.
      console.error(
        `[reviews] ${provider.name} lookup failed for ${JSON.stringify(productId)}:`,
        error.message
      )
      // 502, no cache header: an outage must never be stored as "no reviews".
      return NextResponse.json(
        { error: "Reviews are unavailable right now." },
        { status: 502, headers: { "cache-control": "no-store" } }
      )
    }
    throw error
  }
}
