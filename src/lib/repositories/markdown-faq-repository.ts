import "server-only"

import { loadCollection, type MarkdownDoc } from "@/lib/content/markdown"
import { isDraft, showDrafts } from "@/lib/content/visibility"

export interface FaqEntry {
  slug: string
  /** The question, from frontmatter. */
  question: string
  /** Markdown answer, tokens not yet substituted. */
  body: string
  /** Order on the page. */
  order: number
  /** True when the file still carries `draft: true`. */
  draft: boolean
  /** The locale the answer is actually written in. */
  locale: string
  /** Locales this entry has a file for. */
  availableLocales: string[]
}

function toEntry(doc: MarkdownDoc): FaqEntry {
  const d = doc.data
  return {
    slug: doc.slug,
    question: (d.question as string) ?? doc.slug,
    body: doc.body,
    order: typeof d.order === "number" ? d.order : Number.MAX_SAFE_INTEGER,
    draft: isDraft(d),
    locale: doc.locale,
    availableLocales: doc.availableLocales,
  }
}

/**
 * FAQ entries the current build may render.
 *
 * Every entry ships as a draft, for the same reason the policies do. The
 * answers quoted delivery estimates, a return window, a cancellation window,
 * a list of accepted card brands, and a support email and phone number that
 * belonged to nobody. A fork that launched with them would be answering its
 * customers' questions with another store's invented facts - and publishing
 * a contact address it does not own.
 *
 * So an untouched starter has no FAQ at all: `/faq` 404s, and the link is
 * omitted from the footer and the sitemap rather than pointing at it.
 */
async function visibleEntries(locale?: string): Promise<FaqEntry[]> {
  const all = (await loadCollection("faq", locale)).map(toEntry)
  const visible = showDrafts() ? all : all.filter((e) => !e.draft)
  return visible.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug))
}

export const markdownFaqRepository = {
  async list(locale?: string): Promise<FaqEntry[]> {
    return visibleEntries(locale)
  },

  /** Every entry, drafts included. For tooling and tests, never for a page. */
  async listIncludingDrafts(locale?: string): Promise<FaqEntry[]> {
    return (await loadCollection("faq", locale)).map(toEntry)
  },
}
