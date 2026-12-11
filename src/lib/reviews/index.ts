import { createHttpReviewProvider } from "./http-provider"
import type { ReviewProvider } from "./types"

export type { ReviewProvider, ReviewSummary } from "./types"
export { ReviewsNotConfiguredError, ReviewLookupError, toSummary } from "./types"
export { createHttpReviewProvider } from "./http-provider"

/**
 * Picks a review provider from the environment.
 *
 *   REVIEWS_API_KEY    the provider's key. Its presence, with the endpoint,
 *                      is what "configured" means.
 *   REVIEWS_ENDPOINT   summary endpoint, with `{productId}` where the id goes.
 *   REVIEWS_SCALE      the provider's top score, if it is not 5.
 *   REVIEWS_AVERAGE_FIELD / REVIEWS_COUNT_FIELD
 *                      dotted paths into the response, when the provider does
 *                      not call them `average` and `count`.
 *
 * With no key and endpoint the store has no review provider, and that is the
 * default. There is deliberately no console stand-in here, unlike the mailer
 * and the newsletter: a fake subscriber in development prints a line nobody
 * ships, while fake review scores would render as real stars on real
 * screenshots and real staging sites. The honest development default for a
 * store with no reviews is no stars.
 */
export function createReviewProviderFromEnv(): ReviewProvider | null {
  const apiKey = process.env.REVIEWS_API_KEY
  const endpoint = process.env.REVIEWS_ENDPOINT
  if (!apiKey || !endpoint) return null

  const scale = Number(process.env.REVIEWS_SCALE)

  return createHttpReviewProvider({
    endpoint,
    apiKey,
    max: Number.isFinite(scale) && scale > 0 ? scale : 5,
    averageField: process.env.REVIEWS_AVERAGE_FIELD,
    countField: process.env.REVIEWS_COUNT_FIELD,
  })
}

let cached: ReviewProvider | null | undefined

/** The process-wide provider. `null` means none is configured. */
export function getReviewProvider(): ReviewProvider | null {
  if (cached === undefined) cached = createReviewProviderFromEnv()
  return cached
}

/** Test seam: forget the cached provider so the next call re-reads the env. */
export function resetReviewProviderForTests(): void {
  cached = undefined
}
