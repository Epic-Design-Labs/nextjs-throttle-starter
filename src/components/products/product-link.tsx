"use client"

import { Link } from "@/i18n/navigation"
import { useState, useCallback } from "react"
import type { ComponentProps } from "react"

type LinkProps = ComponentProps<typeof Link>

/**
 * A product link that prefetches on intent rather than on sight.
 *
 * Next's default prefetches every `<Link>` that scrolls into the viewport. On
 * a listing that is forty cards, and for an ISR route each prefetch is a
 * full page render on the server - so scrolling a category page quietly asks
 * the backend to build forty product pages that nobody asked for. On a flaky
 * or rate-limited PIM that is the difference between a calm build and a
 * throttled one.
 *
 * So: prefetch is off until the visitor shows intent - hover, keyboard focus,
 * or the start of a touch. Hover gives roughly 100-300ms of warning before the
 * click, which is most of the benefit; touchstart fires before the tap
 * completes. Once armed it stays armed, because flipping prefetch back off
 * would not un-fetch anything and would only cause a re-render.
 *
 * Use it for links into the catalog. Ordinary `<Link>` is still right for
 * navigation that is always there - the header, the footer, the cart.
 */
export function ProductLink({
  children,
  onMouseEnter,
  onFocus,
  onTouchStart,
  ...props
}: LinkProps) {
  const [armed, setArmed] = useState(false)

  // React bails out when the value is unchanged, so repeated hovers cost
  // nothing after the first.
  const arm = useCallback(() => setArmed(true), [])

  return (
    <Link
      {...props}
      // false, not null: null leaves Next free to prefetch on its own
      // heuristics, which is the behaviour this component exists to avoid.
      prefetch={armed}
      onMouseEnter={(event) => {
        arm()
        onMouseEnter?.(event)
      }}
      onFocus={(event) => {
        arm()
        onFocus?.(event)
      }}
      onTouchStart={(event) => {
        arm()
        onTouchStart?.(event)
      }}
    >
      {children}
    </Link>
  )
}
