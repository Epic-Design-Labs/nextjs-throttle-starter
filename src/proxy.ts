import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import createIntlMiddleware from "next-intl/middleware"
import { routing } from "@/i18n/routing"
import { isLocalized } from "@/i18n/not-localized"

// Next 16 renamed the `middleware` file convention to `proxy` (same runtime,
// same exports — see node_modules/next/dist/docs/01-app/03-api-reference/
// 03-file-conventions/proxy.md). This file replaces the former
// src/middleware.ts; `next build` warns on the old name.

/**
 * There is no auth gate here any more.
 *
 * Buyer accounts run on Throttle storefront auth, whose access token lives in
 * the browser and never reaches the server, so the proxy cannot tell a
 * signed-in buyer from a guest. Account routes gate themselves on what the
 * client knows (see src/app/[locale]/(store)/account), and the server routes
 * that still hold the secret key never identify a buyer - they work from a cart id or a
 * webhook signature. Adding a `customerId` parameter to one of them would be
 * forgeable; don't.
 */

import type { CspDirectives } from "@/lib/csp-types"
import { analyticsCsp } from "@/lib/analytics/csp"
import { reviewsCsp } from "@/lib/reviews/csp"

/**
 * Base policy — core storefront only: self and Throttle (the checkout embed).
 *
 * Buyer auth needs no origins of its own: `@usethrottle/auth` is bundled into
 * the app rather than loaded from a vendor script, and its calls to Throttle
 * are already covered by `connect-src https:`.
 *
 * No `'unsafe-eval'`: nothing in the production bundle needs it. `img-src` and
 * `media-src` stay permissive (`https:`) because product/CMS media comes from
 * arbitrary CDNs; `media-src` is explicit because without it audio/video falls
 * back to `default-src 'self'` and third-party media (e.g. a support widget's
 * notification sound) is blocked.
 *
 * TODO (hardening): drop 'unsafe-inline'
 * via a nonce pipeline and scope connect-src/img-src off the https: wildcard.
 */
const baseCsp: CspDirectives = {
  "default-src": ["'self'"],
  "script-src": ["'self'", "'unsafe-inline'"],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:", "blob:", "https:"],
  "media-src": ["'self'", "data:", "blob:", "https:"],
  "font-src": ["'self'", "https://fonts.gstatic.com"],
  "connect-src": ["'self'", "https:", "wss:"],
  "frame-src": ["'self'", "https://checkout.usethrottle.dev"],
  "frame-ancestors": ["'none'"],
}

/**
 * Preview-only origins. Vercel's preview-comments toolbar loads from
 * vercel.live; it must never widen the production policy.
 */
const previewCsp: CspDirectives = {
  "script-src": ["https://vercel.live"],
  "style-src": ["https://vercel.live"],
  "frame-src": ["https://vercel.live"],
}

/**
 * CSP fragments contributed by *enabled* optional connector modules.
 *
 * Each module owns its origins and exports them from a leaf `csp.ts` that has
 * ZERO imports: proxy runs ahead of (and separately from) your render code, so
 * it must not pull `server-only` modules or vendor SDKs into its bundle. A
 * module that is switched off (its env keys absent) contributes nothing.
 *
 *   import { chatWidgetCsp } from "@/lib/chat-widget/csp"
 *   const connectorCsp: CspDirectives[] = [chatWidgetCsp]
 *
 * The module contract: self-contained, env-gated, exports its own CSP
 * fragment, and ships a note saying how to remove it.
 */
const connectorCsp: CspDirectives[] = [reviewsCsp(), analyticsCsp()]

/** Merge fragments into the base policy, de-duplicating each directive. */
function composeCsp(...fragments: CspDirectives[]): string {
  const merged: CspDirectives = {}
  for (const fragment of fragments) {
    for (const [directive, values] of Object.entries(fragment)) {
      merged[directive] = [...(merged[directive] ?? []), ...values]
    }
  }
  return Object.entries(merged)
    .map(([directive, values]) => `${directive} ${[...new Set(values)].join(" ")}`)
    .join("; ")
}

function applySecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set("X-Frame-Options", "DENY")
  response.headers.set("X-Content-Type-Options", "nosniff")
  // strict-origin, NOT strict-origin-when-cross-origin.
  //
  // The usual default sends the FULL url as the referrer on same-origin
  // navigations, and this storefront puts the search query in `?q=` and the
  // order id in `?order_id=`. So a shopper moving from
  // /search?q=jane@example.com to any other page hands that query to every
  // script on the next page through document.referrer - the analytics
  // payload can be spotless and the data still escapes. Origin-only closes
  // it for any third-party script, not only the ones in src/lib/analytics.
  //
  // The cost is the path of an external referrer; the origin survives, which
  // is the part attribution actually uses.
  response.headers.set("Referrer-Policy", "strict-origin")
  response.headers.set("X-DNS-Prefetch-Control", "on")
  response.headers.set(
    "Strict-Transport-Security",
    "max-age=63072000; includeSubDomains; preload"
  )
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()"
  )

  const isProduction = process.env.VERCEL_ENV === "production"
  const csp = composeCsp(
    baseCsp,
    ...(isProduction ? [] : [previewCsp]),
    ...connectorCsp
  )

  if (process.env.NODE_ENV === "production") {
    response.headers.set("Content-Security-Policy", csp)
  } else {
    response.headers.set("Content-Security-Policy-Report-Only", csp)
  }

  return response
}

/**
 * Locale negotiation, then security headers on whatever comes back.
 *
 * Order matters both ways. The intl middleware owns the response - it may be
 * a redirect to `/es/...`, or a rewrite carrying the locale cookie and the
 * hreflang `Link` header - so the headers are applied to ITS response rather
 * than to a fresh `NextResponse.next()`. Building our own response would
 * discard the redirect and the cookie, and the site would simply never switch
 * language.
 *
 * And the headers have to go on afterwards, not before: a redirect still
 * needs a CSP, because the browser applies the policy of the response it
 * actually receives.
 */
const intlMiddleware = createIntlMiddleware(routing)

export default function proxy(request: NextRequest) {
  if (!isLocalized(request.nextUrl.pathname)) {
    return applySecurityHeaders(NextResponse.next())
  }

  return applySecurityHeaders(intlMiddleware(request))
}


export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|images|.*\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
