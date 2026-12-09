/**
 * Store-specific search vocabulary. **This is the file a new store edits.**
 *
 * Everything else in `src/lib/search/` is catalog-agnostic. What differs per
 * store is the gap between what a shopper types and what the catalog calls
 * things, and there are only two kinds of gap:
 *
 *   REWRITES   - rewrite the raw query before it is split into terms.
 *   TERM_FORMS - one term that should match several spellings.
 *
 * Both ship empty. A storefront with the demo catalog needs neither; a real
 * one usually grows a handful over the first few weeks of real search logs.
 *
 * ---------------------------------------------------------------------------
 * Worked examples from two live stores, to copy the shape from:
 *
 * ```ts
 * export const REWRITES: Rewrite[] = [
 *   // "12 valve" / "24-valve" -> 12v / 24v, because the names say "12V".
 *   [/\b(12|24)[\s-]*valves?\b/g, "$1v"],
 *   // "6.7L" / "6.7 liter" -> 6.7, because the names say "6.7 Cummins".
 *   [/\b(\d\.\d)[\s-]*(?:l|liter|litre)\b/g, "$1"],
 *   // Two words the catalog writes as one.
 *   [/\bborg[\s-]*warner\b/g, "borgwarner"],
 *   // "4th gen" -> a token TERM_FORMS can then expand (see below).
 *   [/\b([45])th[\s-]*gen(?:eration)?\b/g, "$1thgen"],
 * ]
 *
 * export const TERM_FORMS: TermForms = {
 *   // The catalog says both "4th Gen" and "4G"; a shopper types either.
 *   "4thgen": ["4th gen", "4g"],
 *   borgwarner: ["borgwarner", "borg warner"],
 * }
 * ```
 *
 * Rules worth knowing before adding one:
 * - REWRITES run on the lowercased raw query, in order, before splitting. Use
 *   `\b` anchors and the `g` flag, or you will rewrite the middle of a word.
 * - A term listed in TERM_FORMS is matched by its listed forms ONLY: the
 *   automatic singular/plural handling is skipped, so list every form you want,
 *   including the term itself.
 * - A TERM_FORMS entry can contain a space ("borg warner"); it is matched
 *   against the product text, not split again.
 * - Keep both lists short. They are a patch over naming, not a synonym engine:
 *   if shoppers keep searching a word the catalog never uses, the better fix is
 *   usually to put that word in the product name or a category name.
 * ---------------------------------------------------------------------------
 */

/** A pattern applied to the raw query, and its replacement. */
export type Rewrite = [RegExp, string]

/** Term -> every spelling that should match it. */
export type TermForms = Record<string, string[]>

/**
 * Shopper phrasings rewritten to catalog phrasings, applied to the lowercased
 * query before it is split into terms. Empty by default.
 */
export const REWRITES: Rewrite[] = []

/**
 * Terms that match several spellings. Empty by default.
 *
 * A term here opts out of {@link singularOf}, so include the term itself.
 */
export const TERM_FORMS: TermForms = {}

/**
 * Model numbers typed with a space or a dash, joined back up: "s 400" -> s400,
 * "HE-351" -> he351, "t 4" -> t4.
 *
 * This one is not store-specific - every catalog with model numbers wants it -
 * so it ships enabled and runs after the store's own REWRITES. A store whose
 * catalog genuinely separates a letter from a number can drop it by exporting
 * an empty array here.
 */
export const MODEL_NUMBER_REWRITES: Rewrite[] = [
  [/\b([a-z]{1,3})[\s-]+(\d{2,4}[a-z]{0,2})\b/g, "$1$2"],
]
