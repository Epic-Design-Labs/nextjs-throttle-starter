import "server-only"

import { loadCollection, type MarkdownDoc } from "@/lib/content/markdown"
import { isDraft, showDrafts } from "@/lib/content/visibility"

export interface PolicyPage {
  slug: string
  title: string
  description: string
  /** Markdown body, tokens not yet substituted. */
  body: string
  /** Order in the footer and the policies index. */
  order: number
  /** True when the file still carries `draft: true`. */
  draft: boolean
  /** The locale the body is actually written in. */
  locale: string
  /** Locales this policy has a file for. Only these may be advertised. */
  availableLocales: string[]
}

function toPolicy(doc: MarkdownDoc): PolicyPage {
  const d = doc.data
  return {
    slug: doc.slug,
    title: (d.title as string) ?? doc.slug,
    description: (d.description as string) ?? "",
    body: doc.body,
    order: typeof d.order === "number" ? d.order : Number.MAX_SAFE_INTEGER,
    draft: isDraft(d),
    locale: doc.locale,
    availableLocales: doc.availableLocales,
  }
}

/**
 * Policies the current build may render.
 *
 * The starter ships all four as drafts on purpose. Their text is generic
 * placeholder prose with invented shipping rates and return windows, and a
 * store that launched with it would be publishing terms that are not its own
 * and that no lawyer has read. Hidden by default, they have to be opted into.
 */
async function visiblePolicies(locale?: string): Promise<PolicyPage[]> {
  const all = (await loadCollection("policies", locale)).map(toPolicy)
  const visible = showDrafts() ? all : all.filter((p) => !p.draft)
  return visible.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug))
}

export const markdownPolicyRepository = {
  async list(locale?: string): Promise<PolicyPage[]> {
    return visiblePolicies(locale)
  },

  async getBySlug(slug: string, locale?: string): Promise<PolicyPage | null> {
    return (await visiblePolicies(locale)).find((p) => p.slug === slug) ?? null
  },

  /** Every policy, drafts included. For tooling and tests, never for a page. */
  async listIncludingDrafts(): Promise<PolicyPage[]> {
    return (await loadCollection("policies")).map(toPolicy)
  },
}
