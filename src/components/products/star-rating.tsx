import { Star } from "lucide-react"
import { cn } from "@/lib/utils"
import type { ReviewSummary } from "@/types"

interface StarRatingProps {
  /**
   * The aggregate, or undefined when the product has no reviews. Undefined
   * renders NOTHING - see below.
   */
  summary?: ReviewSummary
  size?: "sm" | "default"
}

/**
 * Stars for a product's aggregate rating, or nothing at all.
 *
 * The absence rule lives here rather than at the three call sites, because a
 * rule repeated three times is a rule that will be forgotten at the fourth.
 * Every surface that shows stars gets it for free.
 *
 * A product with no reviews renders NOTHING. It used to render five empty
 * stars and "(0)", which is not a neutral default: five grey stars is a
 * verdict, and a store connected to a real backend showed that verdict on
 * every product in the catalog, because the adapter template filled the
 * fields with zeroes. Absence says "not rated". Zero says "rated, badly".
 */
export function StarRating({ summary, size = "default" }: StarRatingProps) {
  // Both guards matter. `count: 0` reaches here from any backend that reports
  // an empty aggregate as zeroes rather than omitting it, and the storefront
  // must not turn that into a review score.
  if (!summary || summary.count <= 0) return null

  const { rating, count } = summary
  const starSize = size === "sm" ? "h-3 w-3" : "h-4 w-4"
  const textSize = size === "sm" ? "text-xs" : "text-sm"

  return (
    <div className="flex items-center gap-1">
      <div className="flex">
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = star <= Math.floor(rating)
          const half = !filled && star === Math.ceil(rating) && rating % 1 >= 0.5

          return (
            <Star
              key={star}
              className={cn(
                starSize,
                filled
                  ? "fill-rating text-rating"
                  : half
                    ? "fill-rating/50 text-rating"
                    : "fill-none text-neutral-300"
              )}
            />
          )
        })}
      </div>
      <span className={cn("text-muted-foreground", textSize)}>({count})</span>
    </div>
  )
}
