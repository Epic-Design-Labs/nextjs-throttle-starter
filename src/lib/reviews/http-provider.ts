import { fetchWithRetry, fetchRetryOptionsFromEnv } from "@/lib/http/fetch-with-retry"
import {
  isSafeProductId,
  ReviewLookupError,
  toSummary,
  type ReviewProvider,
  type ReviewSummary,
} from "./types"

/**
 * A provider for any review service that answers a GET with JSON and takes a
 * bearer token - Yotpo, Okendo, Judge.me, Stamped and Trustpilot all fit
 * without a dependency. Same reasoning as the http mailer and subscriber: an
 * SDK pins a version, ships its own retry policy, and has to be swapped
 * wholesale when the store changes provider.
 */
export interface HttpReviewProviderConfig {
  /**
   * Endpoint template with `{productId}` where the id goes, e.g.
   * `https://api.example.com/products/{productId}/reviews/summary`.
   */
  endpoint: string
  apiKey: string
  /**
   * The scale the provider scores on, when it is not 5. Normalized once,
   * here, rather than in the components.
   */
  max?: number
  /** Dotted paths into the response, when it does not use these names. */
  averageField?: string
  countField?: string
  name?: string
}

/** Read `a.b.c` out of a parsed body without assuming any of it exists. */
function pick(body: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (value && typeof value === "object" && key in value) {
      return (value as Record<string, unknown>)[key]
    }
    return undefined
  }, body)
}

export function createHttpReviewProvider(
  config: HttpReviewProviderConfig
): ReviewProvider {
  const {
    endpoint,
    apiKey,
    max = 5,
    averageField = "average",
    countField = "count",
    name = "http",
  } = config

  return {
    name,
    async getSummary(productId: string): Promise<ReviewSummary | null> {
      // Checked here too, not only in the route. This is a library: the
      // next caller may not be the route, and the request it builds carries
      // the provider's bearer token.
      if (!isSafeProductId(productId)) {
        throw new ReviewLookupError(
          `Refusing to look up an unsafe product id`
        )
      }

      // Function form, so a `$&` or `$1` in the id is never read as a
      // replacement pattern.
      const url = endpoint.replace("{productId}", () =>
        encodeURIComponent(productId)
      )

      let response: Response
      try {
        response = await fetchWithRetry(
          url,
          {
            headers: {
              authorization: `Bearer ${apiKey}`,
              accept: "application/json",
            },
          },
          fetchRetryOptionsFromEnv("REVIEWS")
        )
      } catch (error) {
        // Unreachable is NOT unreviewed. Throwing is what lets the caller
        // keep the two apart.
        throw new ReviewLookupError(
          `Review provider ${name} could not be reached: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      }

      // A product the provider has never heard of genuinely has no reviews.
      if (response.status === 404) return null

      if (!response.ok) {
        throw new ReviewLookupError(
          `Review provider ${name} answered ${response.status}`,
          response.status
        )
      }

      let body: unknown
      try {
        body = await response.json()
      } catch {
        throw new ReviewLookupError(
          `Review provider ${name} returned a body that is not JSON`
        )
      }

      return toSummary(pick(body, averageField), pick(body, countField), max)
    },
  }
}
