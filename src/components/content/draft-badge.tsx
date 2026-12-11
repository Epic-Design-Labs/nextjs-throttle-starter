import { useTranslations } from "next-intl"

/**
 * Shown on content that is only visible because drafts are being displayed.
 *
 * Without it, a draft policy in `next dev` looks exactly like a published
 * one, and the difference between the two is the whole point.
 */
export function DraftBadge() {
  const t = useTranslations()
  return (
    <div
      role="status"
      className="mb-6 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"
    >
      <strong className="font-semibold">{t("common.draft")}</strong> This page is not
      published. It is visible here because drafts are being shown; in a
      production build its URL returns 404. Remove{" "}
      <code className="font-mono">draft: true</code> from the file&rsquo;s
      frontmatter to publish it.
    </div>
  )
}
