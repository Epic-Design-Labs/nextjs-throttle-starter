import type { MetadataRoute } from "next"
import { siteConfig } from "@/lib/config"
import { routing } from "@/i18n/routing"
import {
  productRepository,
  categoryRepository,
  brandRepository,
  policyRepository,
} from "@/lib/repositories"

// Static public routes. Admin, account, auth, and checkout are excluded
// (covered by robots.txt disallow rules).
const STATIC_PATHS = [
  { path: "", priority: 1, changeFrequency: "daily" as const },
  { path: "/shop", priority: 0.9, changeFrequency: "daily" as const },
  { path: "/brands", priority: 0.7, changeFrequency: "weekly" as const },
  { path: "/blog", priority: 0.7, changeFrequency: "weekly" as const },
  { path: "/pages", priority: 0.5, changeFrequency: "monthly" as const },
  { path: "/about", priority: 0.6, changeFrequency: "monthly" as const },
  { path: "/contact", priority: 0.6, changeFrequency: "monthly" as const },
  { path: "/faq", priority: 0.5, changeFrequency: "monthly" as const },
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

/** One entry per locale for a path, each carrying the full alternate set. */
function localizedEntries(
  path: string,
  options: {
    lastModified: Date
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"]
    priority: number
  }
): MetadataRoute.Sitemap {
  const languages = Object.fromEntries(
    routing.locales.map((locale) => [locale, localizedPath(locale, path)])
  )

  return routing.locales.map((locale) => ({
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
  const [productSlugs, categories, brands, policies] = await Promise.all([
    productRepository.listAllSlugs(),
    categoryRepository.list(),
    brandRepository.list(),
    policyRepository.list(),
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

  const policyEntries: MetadataRoute.Sitemap = policies.flatMap((policy) =>
    localizedEntries(`/policies/${policy.slug}`, {
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    })
  )

  return [
    ...staticEntries,
    ...productEntries,
    ...categoryEntries,
    ...brandEntries,
    ...policyEntries,
  ]
}
