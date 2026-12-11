import { routing } from "@/i18n/routing"
import { siteConfig } from "@/lib/config"

/**
 * hreflang alternates for a content page, limited to locales that actually
 * have content.
 *
 * The sitemap advertises every page in every locale, which is right for UI
 * routes - the chrome is translated, so /es/shop really is the Spanish shop.
 * It is wrong for markdown: if `about.es.md` does not exist, /es/about serves
 * English, and telling a crawler it is the Spanish version is a duplicate
 * content claim rather than a courtesy.
 *
 * Returns undefined when there is only one locale's worth of content, so the
 * page carries no alternates at all instead of a set of one.
 */
export function contentAlternates(
  path: string,
  availableLocales: string[]
): { languages: Record<string, string> } | undefined {
  const usable = routing.locales.filter((l) =>
    availableLocales.includes(l)
  )
  if (usable.length < 2) return undefined

  return {
    languages: Object.fromEntries(
      usable.map((locale) => [
        locale,
        locale === routing.defaultLocale
          ? `${siteConfig.url}${path}`
          : `${siteConfig.url}/${locale}${path}`,
      ])
    ),
  }
}
