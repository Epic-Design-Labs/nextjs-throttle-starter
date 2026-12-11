import type { CspDirectives } from "@/lib/csp-types"

/**
 * CSP for a third-party review widget, contributed only when one is set.
 *
 * A review service is usually two separate things: an API the server reads
 * for the aggregate, and a script the browser loads to render the widget.
 * The second one is what the policy blocks, and the failure is quiet - the
 * widget simply never appears, the console carries a CSP violation nobody is
 * reading, and the store looks like it has no reviews.
 *
 *   REVIEWS_WIDGET_ORIGIN   e.g. https://widget.example.com
 *
 * Unset contributes nothing at all, which is the point of the connector
 * contract: a module that is switched off must not widen the policy. Set it
 * to the provider's own origin, never a wildcard.
 */
export function reviewsCsp(
  env: Record<string, string | undefined> = process.env
): CspDirectives {
  const origin = env.REVIEWS_WIDGET_ORIGIN?.trim()
  if (!origin) return {}

  return {
    "script-src": [origin],
    "connect-src": [origin],
    "frame-src": [origin],
    "img-src": [origin],
    "style-src": [origin],
  }
}
