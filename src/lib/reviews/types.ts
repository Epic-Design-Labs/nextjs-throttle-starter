import type { ReviewSummary } from "@/types"

export type { ReviewSummary }

export interface ReviewProvider {
  /** Label used in logs. */
  name: string
  /**
   * The aggregate for one product, or `null` when the provider has no
   * reviews for it.
   *
   * `null` is "nothing has reviewed this", which is a normal answer and not
   * an error. A provider that cannot be reached must THROW `ReviewLookupError`
   * instead, so the caller can tell an empty product from a broken service.
   * Collapsing the two is how an outage turns into "nobody likes this
   * product" on every page of a catalog.
   */
  getSummary(productId: string): Promise<ReviewSummary | null>
}

/** No provider is configured. The caller must say so, not pretend. */
export class ReviewsNotConfiguredError extends Error {
  constructor() {
    super("No review provider is configured")
    this.name = "ReviewsNotConfiguredError"
  }
}

/** The provider rejected the request or could not be reached. */
export class ReviewLookupError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message)
    this.name = "ReviewLookupError"
  }
}

/**
 * Turn a provider's numbers into a summary, or nothing.
 *
 * Shared by every provider because the rule is the same everywhere and is
 * easy to get subtly wrong: an aggregate of `0 / 0` means unreviewed, and
 * must become `null` rather than a zero-star verdict.
 *
 * `max` normalizes providers that do not score out of 5. The storefront
 * draws five stars and asks nobody what scale it was handed, so a 9.2/10
 * left unnormalized renders as five filled stars - a bug that looks like a
 * very good product and is never reported.
 */
export function toSummary(
  average: unknown,
  count: unknown,
  max = 5
): ReviewSummary | null {
  if (typeof average !== "number" || typeof count !== "number") return null
  if (!Number.isFinite(average) || !Number.isFinite(count)) return null
  if (count <= 0) return null
  if (max <= 0) return null

  const scaled = max === 5 ? average : (average / max) * 5
  if (scaled < 0) return null

  // Rounded to two places. `(9.2 / 10) * 5` is 4.6000000000000005 in binary
  // floating point, and that number would be drawn as stars, printed next to
  // them, and published in the page's structured data as its ratingValue.
  const rating = Math.round(Math.min(scaled, 5) * 100) / 100

  return { rating, count: Math.floor(count) }
}

/**
 * Whether a product id is safe to put in an upstream URL and a log line.
 *
 * The id arrives from the request path and is interpolated into a URL that
 * carries the provider's bearer token, so it is attacker-controlled input on
 * an authenticated request. Two things it must not be allowed to do:
 *
 *   Traverse. `encodeURIComponent` escapes `/` but NOT `.`, so a dot segment
 *   survives: `/products/../reviews/summary` normalizes to
 *   `/reviews/summary`, and `/products/./reviews/summary` to
 *   `/products/reviews/summary` - both a different authenticated endpoint
 *   than the one we meant to call. Checking for `..` alone is NOT enough,
 *   which a second pass over this function is how we found out. The id is
 *   always a single path segment, since `/` is rejected, and a single
 *   segment is a dot segment exactly when it is nothing but dots.
 *
 *   Forge log lines. The id is logged on failure, and a newline in it would
 *   let a caller write whatever it likes into the log.
 *
 * Dots, colons and dashes are allowed because real backends use them in
 * ids (UUIDs, namespaced SKUs); `..` anywhere is not.
 */
const SAFE_PRODUCT_ID = /^[A-Za-z0-9._:-]{1,128}$/

export function isSafeProductId(id: string): boolean {
  if (!SAFE_PRODUCT_ID.test(id)) return false
  // "." and ".." and "...": every all-dots id is a dot segment.
  if (/^\.+$/.test(id)) return false
  // Redundant with the line above today, and kept anyway: it is the rule
  // someone will reach for first if the charset ever widens.
  if (id.includes("..")) return false
  return true
}
