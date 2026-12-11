import "server-only"

import type { CmsPage } from "@/types"
import { loadCollection, type MarkdownDoc } from "@/lib/content/markdown"

function toPage(doc: MarkdownDoc): CmsPage {
  const d = doc.data
  return {
    id: (d.id as string) ?? doc.slug,
    title: (d.title as string) ?? doc.slug,
    slug: doc.slug,
    excerpt: d.excerpt as string | undefined,
    body: doc.body,
    publishedAt: (d.publishedAt as string) ?? "",
    updatedAt: d.updatedAt as string | undefined,
    locale: doc.locale,
    availableLocales: doc.availableLocales,
  }
}

async function allPages(locale?: string): Promise<CmsPage[]> {
  const docs = await loadCollection("pages", locale)
  return docs
    .map(toPage)
    .sort(
      (a, b) =>
        new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    )
}

export const markdownPageRepository = {
  async list(locale?: string): Promise<CmsPage[]> {
    return allPages(locale)
  },

  async getBySlug(slug: string, locale?: string): Promise<CmsPage | null> {
    return (await allPages(locale)).find((p) => p.slug === slug) ?? null
  },

  async getById(id: string, locale?: string): Promise<CmsPage | null> {
    return (await allPages(locale)).find((p) => p.id === id) ?? null
  },
}
