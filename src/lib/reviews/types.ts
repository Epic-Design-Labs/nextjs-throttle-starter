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
