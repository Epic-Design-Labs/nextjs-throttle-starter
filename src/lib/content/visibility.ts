import "server-only"

/**
 * Whether unpublished content is rendered.
 *
 * Content is drafted in the repo, so a page exists as a file long before it
 * is ready to be read. `draft: true` in frontmatter keeps it off the site:
 * out of listings, out of `getBySlug`, out of the sitemap, and a 404 at its
 * own URL - the same rule products get from `status`.
 *
 * Drafts are visible in `next dev` so writing one is not a guessing game, and
 * hidden in a production build. That divergence is deliberate but it is also
 * exactly the shape that hides bugs, so it is one explicit function, used
 * everywhere, and tested in both directions rather than inlined as a
 * `NODE_ENV` check in four repositories.
 *
 * `CONTENT_SHOW_DRAFTS=1` forces drafts on, for previewing a production build
 * before launch. `CONTENT_SHOW_DRAFTS=0` forces them off, which is what a
 * staging site that should look like production wants.
 */
export function showDrafts(): boolean {
  const flag = process.env.CONTENT_SHOW_DRAFTS
  if (flag === "1" || flag === "true") return true
  if (flag === "0" || flag === "false") return false
  return process.env.NODE_ENV !== "production"
}

/**
 * True when a doc's frontmatter marks it unpublished.
 *
 * `draft: "true"` counts. YAML turns an unquoted `true` into a boolean and a
 * quoted one into a string, and the two look identical in a diff. Reading the
 * string as "not a draft" would publish something the author meant to hide,
 * so the ambiguous case fails towards hiding.
 */
export function isDraft(data: Record<string, unknown>): boolean {
  return data.draft === true || data.draft === "true"
}
