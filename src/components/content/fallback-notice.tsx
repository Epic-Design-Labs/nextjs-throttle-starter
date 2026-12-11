import { useTranslations } from "next-intl"
import { showDrafts } from "@/lib/content/visibility"

/**
 * Shown when a page is being read in one locale but written in another.
 *
 * A missing translation does not hide the page - a Spanish reader with no
 * `about.es.md` still gets /es/about, in English. That is a reasonable thing
 * for a store to do, but it is not a reasonable thing to do *silently*: with
 * no marker, a half-translated site looks finished, and the missing file is
 * invisible until a reader mentions it.
 *
 * Same visibility rule as the draft badge: this is a working aid, so it
 * appears wherever drafts appear (dev, or `CONTENT_SHOW_DRAFTS=1` for a
 * pre-launch preview) and stays out of production. What production does carry
 * is the honest SEO signal - `contentAlternates` advertises only the locales
 * a page is genuinely written in, so no crawler is told that English prose is
 * the Spanish version.
 */
export function FallbackNotice({
  requested,
  actual,
}: {
  /** The locale the reader asked for. */
  requested: string
  /** The locale the content is written in. */
  actual: string
}) {
  const t = useTranslations()

  if (requested === actual) return null
  if (!showDrafts()) return null

  return (
    <div
      role="status"
      className="mb-6 rounded-md border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-sm text-sky-900 dark:text-sky-200"
    >
      <strong className="font-semibold">{t("content.fallbackTitle")}</strong>{" "}
      {t("content.fallbackBody", { requested, actual })}
    </div>
  )
}
