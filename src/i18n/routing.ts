import { defineRouting } from "next-intl/routing"
import { defaultLocale, locales } from "./config"

/**
 * Locale routing.
 *
 * `as-needed` keeps the default locale unprefixed: `/shop` stays `/shop` and
 * Spanish lives at `/es/shop`. Prefixing both would have renamed every URL in
 * an existing storefront, which is a migration nobody asked for and an SEO
 * event for anyone who had already deployed.
 *
 * Before this existed, `getRequestConfig` returned `defaultLocale`
 * unconditionally. The Spanish catalogue was complete and could not be
 * reached by any route, cookie or header - 199 translated strings that no
 * visitor could ever see.
 */
export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: "as-needed",
  // Emits Link: rel="alternate" hreflang headers, so the Spanish pages are
  // discoverable rather than merely reachable.
  alternateLinks: true,
  // Honour the cookie and Accept-Language, so a Spanish-speaking visitor
  // lands on Spanish without hunting for the switcher.
  localeDetection: true,
})
