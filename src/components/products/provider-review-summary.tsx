"use client"

import { useEffect, useState } from "react"
import { StarRating } from "@/components/products/star-rating"
import type { ReviewSummary } from "@/types"

/**
 * Stars for a store whose reviews live in a third-party service rather than
 * in the catalog.
 *
 * Client-side on purpose. Product pages are cached, so folding this into the
 * render would let an outage at the review service bake "no reviews" into the
 * cached HTML and serve it as truth until the next revalidation. Here, a bad
 * response costs the stars on one view.
 *
 * Mounted only when a provider is configured - the server checks, so a store
 * with no review service never fires the request. Failure is silent by
 * design: the route has already logged it, and a shopper cannot act on
 * "reviews are down". They see what a product with no reviews shows, which
 * is nothing.
 */
export function ProviderReviewSummary({
  productId,
  size = "default",
}: {
  productId: string
  size?: "sm" | "default"
}) {
  const [summary, setSummary] = useState<ReviewSummary | null>(null)

  useEffect(() => {
    const controller = new AbortController()

    fetch(`/api/reviews/${encodeURIComponent(productId)}`, {
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { summary: ReviewSummary | null } | null) => {
        setSummary(data?.summary ?? null)
      })
      .catch(() => {
        // Includes the abort on unmount. Nothing to show either way.
      })

    return () => controller.abort()
  }, [productId])

  return <StarRating summary={summary ?? undefined} size={size} />
}
