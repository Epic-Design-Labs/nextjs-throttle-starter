import "server-only"

import { promises as fs } from "node:fs"
import path from "node:path"
import matter from "gray-matter"
import { defaultLocale, locales } from "@/i18n/config"

// Content lives as markdown files under /content/<collection>/<slug>.md.
// The filename (without .md) is the slug; frontmatter holds the metadata;
// the markdown body is rendered with <MarkdownContent /> (react-markdown).
const CONTENT_ROOT = path.join(process.cwd(), "content")

export interface MarkdownDoc {
  /** Filename without `.md` or its locale suffix — the URL slug. */
  slug: string
  /** Raw markdown body (frontmatter stripped). */
  body: string
  /** Parsed YAML frontmatter. */
  data: Record<string, unknown>
  /**
   * The locale this content is actually written in - NOT the one that was
   * asked for. When they differ the reader is seeing a fallback.
   */
  locale: string
  /**
   * Every locale this slug has a file for. The sitemap and the page metadata
   * use it to advertise only translations that exist: telling a crawler a
   * Spanish version is at /es/about and then serving English is a duplicate
   * content claim, not a courtesy.
   */
  availableLocales: string[]
}

/**
 * Splits `about.es` into `["about", "es"]` and `about` into
 * `["about", defaultLocale]`.
 *
 * A suffix only counts as a locale when it IS one of the configured locales.
 * Without that check a page named `v1.2-release-notes` would be read as the
 * slug `v1` in the locale `2-release-notes`, and the page would vanish.
 */
function parseName(fileName: string): { slug: string; locale: string } {
  const name = fileName.replace(/\.md$/, "")
  const lastDot = name.lastIndexOf(".")
  if (lastDot > 0) {
    const maybeLocale = name.slice(lastDot + 1)
    if ((locales as readonly string[]).includes(maybeLocale)) {
      return { slug: name.slice(0, lastDot), locale: maybeLocale }
    }
  }
  return { slug: name, locale: defaultLocale }
}

/**
 * Read a content collection (e.g. "blog", "pages") in one locale.
 *
 * Translations live beside the original with a locale suffix:
 * `about.md` is the default locale, `about.es.md` is Spanish. Existing
 * content does not move, so a fork that never adds a second language sees
 * no change at all.
 *
 * A slug with no file in the requested locale falls back to the default
 * locale rather than disappearing. A missing translation should leave the
 * page reachable - it is the SEO claim that has to stay honest, which is
 * what `availableLocales` is for. The fallback is visible in the returned
 * `locale`, never silent.
 *
 * Files are read fresh on each call - the collections are small, and it
 * keeps dev edits visible without a restart. Missing folders return [].
 */
export async function loadCollection(
  collection: string,
  locale: string = defaultLocale
): Promise<MarkdownDoc[]> {
  const dir = path.join(CONTENT_ROOT, collection)
  let files: string[]
  try {
    files = (await fs.readdir(dir)).filter((f) => f.endsWith(".md"))
  } catch {
    return []
  }

  // slug -> locale -> filename
  const bySlug = new Map<string, Map<string, string>>()
  for (const file of files) {
    const { slug, locale: fileLocale } = parseName(file)
    if (!bySlug.has(slug)) bySlug.set(slug, new Map())
    bySlug.get(slug)!.set(fileLocale, file)
  }

  const docs = await Promise.all(
    [...bySlug.entries()].map(async ([slug, byLocale]) => {
      const resolvedLocale = byLocale.has(locale) ? locale : defaultLocale
      const file = byLocale.get(resolvedLocale)
      // A slug that exists ONLY in a non-default locale: serve what there is
      // rather than dropping it.
      const fallbackFile = file ?? [...byLocale.values()][0]
      if (!fallbackFile) return null

      const actualLocale = file
        ? resolvedLocale
        : [...byLocale.keys()][0]

      const raw = await fs.readFile(path.join(dir, fallbackFile), "utf8")
      const { data, content } = matter(raw)
      return {
        slug,
        body: content.trim(),
        data: data as Record<string, unknown>,
        locale: actualLocale,
        availableLocales: [...byLocale.keys()].sort(),
      } satisfies MarkdownDoc
    })
  )

  return docs.filter((d): d is MarkdownDoc => d !== null)
}

/** Exported for tests: the suffix rule is easy to break and hard to notice. */
export { parseName }
