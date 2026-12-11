import type { MetadataRoute } from "next"
import { siteConfig } from "@/lib/config"
import { routing } from "@/i18n/routing"
import {
  brandRepository,
  categoryRepository,
  faqRepository,
  pageRepository,
  policyRepository,
  productRepository,
} from "@/lib/repositories"

// Static public routes. Admin, account, auth, and checkout are excluded
// (covered by robots.txt disallow rules).
const STATIC_PATHS = [
  { path: "", priority: 1, changeFrequency: "daily" as const },
  { path: "/shop", priority: 0.9, changeFrequency: "daily" as const },
  { path: "/brands", priority: 0.7, changeFrequency: "weekly" as const },
  { path: "/blog", priority: 0.7, changeFrequency: "weekly" as const },
  { path: "/pages", priority: 0.5, changeFrequency: "monthly" as const },
  // /about is NOT here: it renders from content/pages/about.md, so its
  // locales depend on which translations exist. See aboutEntries below.
  { path: "/contact", priority: 0.6, changeFrequency: "monthly" as const },
  // /faq is NOT here: every FAQ entry ships as a draft, so the route 404s
  // until one is published. See faqEntries below.
  { path: "/sitemap", priority: 0.3, changeFrequency: "monthly" as const },
  // Policies are NOT listed here. They come from content files and ship as
  // drafts, so a hardcoded list would advertise four URLs that 404.
]

/**
 * Every URL, in every locale, with hreflang alternates.
 *
 * `localePrefix: "as-needed"` means the default locale is unprefixed, so the
 * English URLs here are unchanged from before this file knew about locales.
 * The alternates are what make the Spanish pages discoverable: listing them
 * as separate URLs without declaring the relationship reads to a crawler as
 * duplicate content.
 */
function localizedPath(locale: string, path: string): string {
  const prefix = locale === routing.defaultLocale ? "" : `/${locale}`
  return `${siteConfig.url}${prefix}${path}`
}

/**
 * One entry per locale for a path, each carrying the alternate set.
 *
 * `availableLocales` limits both the entries and the alternates to locales
 * that actually have content. UI routes omit it, because the chrome is
 * translated in every locale - /es/shop really is the Spanish shop. Markdown
 * routes pass it: if `about.es.md` does not exist, /es/about serves English,
 * and listing it as the Spanish version is a duplicate content claim.
 */
function localizedEntries(
  path: string,
  options: {
    lastModified: Date
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"]
    priority: number
  },
  availableLocales?: string[]
): MetadataRoute.Sitemap {
  const usable = availableLocales
    ? routing.locales.filter((l) => availableLocales.includes(l))
    : [...routing.locales]

  // Content that exists in no configured locale is not a URL at all.
  if (usable.length === 0) return []

  const languages = Object.fromEntries(
    usable.map((locale) => [locale, localizedPath(locale, path)])
  )

  return usable.map((locale) => ({
    url: localizedPath(locale, path),
    lastModified: options.lastModified,
    changeFrequency: options.changeFrequency,
    priority:
      // The default locale is the canonical one for ranking purposes.
      locale === routing.defaultLocale ? options.priority : options.priority * 0.9,
    alternates: { languages },
  }))
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Fetch all dynamic content from the repository layer so swapping
  // backends (CMS, DB, API) doesn't break the sitemap.
  // listAllSlugs, NOT list({ limit: 10_000 }). A big limit looks like
  // enumeration and is not: a real API caps the page size and returns page 1
  // with a 200, so the sitemap silently holds a fraction of the catalog.
  const [productSlugs, categories, brands, policies, faqEntries, about] =
    await Promise.all([
    productRepository.listAllSlugs(),
    categoryRepository.list(),
    brandRepository.list(),
    policyRepository.list(),
    faqRepository.list(),
    pageRepository.getBySlug("about"),
  ])

  const now = new Date()

  const staticEntries: MetadataRoute.Sitemap = STATIC_PATHS.flatMap((p) =>
    localizedEntries(p.path, {
      lastModified: now,
      changeFrequency: p.changeFrequency,
      priority: p.priority,
    })
  )

  const productEntries: MetadataRoute.Sitemap = productSlugs.flatMap((slug) =>
    localizedEntries(`/${slug}`, {
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.8,
    })
  )

  const categoryEntries: MetadataRoute.Sitemap = categories.flatMap((c) =>
    localizedEntries(`/${c.slug}`, {
      lastModified: now,
      changeFrequency: "weekly",
      priority: c.parentId ? 0.6 : 0.8,
    })
  )

  const brandEntries: MetadataRoute.Sitemap = brands.flatMap((b) =>
    localizedEntries(`/${b.slug}`, {
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.6,
    })
  )

  // Markdown, like the policies: only the locales it is written in.
  const aboutEntries: MetadataRoute.Sitemap = about
    ? localizedEntries(
        "/about",
        { lastModified: now, changeFrequency: "monthly", priority: 0.6 },
        about.availableLocales
      )
    : []

  // Listed only when something is published, or the sitemap advertises a 404.
  const faqSitemapEntries: MetadataRoute.Sitemap =
    faqEntries.length > 0
      ? localizedEntries("/faq", {
          lastModified: now,
          changeFrequency: "monthly",
          priority: 0.5,
        })
      : []

  const policyEntries: MetadataRoute.Sitemap = policies.flatMap((policy) =>
    localizedEntries(
      `/policies/${policy.slug}`,
      { lastModified: now, changeFrequency: "yearly", priority: 0.3 },
      policy.availableLocales
    )
  )

  return [
    ...staticEntries,
    ...productEntries,
    ...categoryEntries,
    ...brandEntries,
    ...aboutEntries,
    ...faqSitemapEntries,
    ...policyEntries,
  ]
}
