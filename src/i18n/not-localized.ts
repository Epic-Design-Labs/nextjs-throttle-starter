/**
 * Which paths bypass locale negotiation.
 *
 * This lives apart from `src/proxy.ts` so it can be tested without pulling in
 * next-intl's middleware, and because the rule is the easy thing to get wrong.
 *
 * Found the hard way: with these routed like pages, the intl middleware
 * rewrites /sitemap.xml to /en/sitemap.xml, where no route exists, and both
 * the sitemap and robots.txt start returning 404 - with an hreflang header
 * and a locale cookie attached, which is how convincing the failure looks.
 * Nothing throws. A store would simply stop being crawlable.
 *
 * API routes are here for the same reason: /api/newsletter would become
 * /es/api/newsletter for a Spanish visitor and the form would post into a
 * 404.
 */
const NOT_LOCALIZED = [
  "/api/",
  "/sitemap.xml",
  "/robots.txt",
  "/manifest.webmanifest",
  "/favicon.ico",
]

/** Metadata routes Next generates, e.g. /opengraph-image-a1b2c3. */
const METADATA_ROUTE = /^\/(opengraph-image|twitter-image|icon|apple-icon)[-.]/

export function isLocalized(pathname: string): boolean {
  if (NOT_LOCALIZED.some((p) => pathname === p || pathname.startsWith(p))) {
    return false
  }
  // The trailing [-.] matters: without it this would swallow a product page
  // at /iconic-mugs, which is a 404 nobody would think to look for here.
  return !METADATA_ROUTE.test(pathname)
}
