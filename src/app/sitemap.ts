import type { MetadataRoute } from "next"
import { siteConfig } from "@/lib/config"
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

  const staticEntries: MetadataRoute.Sitemap = STATIC_PATHS.map((p) => ({
    url: `${siteConfig.url}${p.path}`,
    lastModified: now,
    changeFrequency: p.changeFrequency,
    priority: p.priority,
  }))

  const productEntries: MetadataRoute.Sitemap = productSlugs.map((slug) => ({
    url: `${siteConfig.url}/${slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.8,
  }))

  const categoryEntries: MetadataRoute.Sitemap = categories.map((c) => ({
    url: `${siteConfig.url}/${c.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: c.parentId ? 0.6 : 0.8,
  }))

  const brandEntries: MetadataRoute.Sitemap = brands.map((b) => ({
    url: `${siteConfig.url}/${b.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.6,
  }))

  const policyEntries: MetadataRoute.Sitemap = policies.map((policy) => ({
    url: `${siteConfig.url}/policies/${policy.slug}`,
    lastModified: now,
    changeFrequency: "yearly",
    priority: 0.3,
  }))

  return [
    ...staticEntries,
    ...productEntries,
    ...categoryEntries,
    ...brandEntries,
    ...policyEntries,
  ]
}
