import {
  MODEL_NUMBER_REWRITES,
  REWRITES,
  TERM_FORMS,
  type Rewrite,
  type TermForms,
} from "./aliases"

/**
 * Turning what a shopper typed into terms to match.
 *
 * Shoppers type words in any order and partial model names, so a multi-word
 * query is split into terms, each term is matched on its own, and a product
 * must match EVERY term - an AND across terms, where each term is still a
 * partial match. "compound isx" and "isx compound" find the same thing.
 */

/** Words that match nearly everything, so they cost precision and nothing else. */
const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "for",
  "of",
  "the",
  "to",
  "with",
  "in",
  "on",
])

/** A pasted paragraph is not a search; cap it before doing any work. */
export const MAX_QUERY_LENGTH = 100

/** Each term costs a pass over the catalog (or an upstream request). */
export const MAX_TERMS = 4

/** Shortest term worth matching: one letter matches nearly every product. */
const MIN_TERM_LENGTH = 2

export interface SearchTermOptions {
  rewrites?: Rewrite[]
  termForms?: TermForms
}

/**
 * Split a raw query into search terms.
 *
 * - Store rewrites run first, then model-number joining (see ./aliases.ts).
 * - `%`, `_` and `\` are stripped. Many backends search with a SQL LIKE, where
 *   those are wildcards: a bare "%" matched an entire catalog on one project.
 *   They are removed here, once, rather than in each adapter.
 * - Terms are de-duplicated and capped at {@link MAX_TERMS}.
 *
 * A query with no usable terms returns `[]`, and callers treat that as "no
 * results" rather than "no filter" - an empty term list must never widen a
 * search to the whole catalog.
 */
export function searchTerms(
  query: string,
  options: SearchTermOptions = {}
): string[] {
  const rewrites = options.rewrites ?? REWRITES

  let q = query.slice(0, MAX_QUERY_LENGTH).toLowerCase()
  for (const [pattern, to] of [...rewrites, ...MODEL_NUMBER_REWRITES]) {
    q = q.replace(pattern, to)
  }

  const terms = q
    .split(/[\s,|/]+/)
    .map((t) =>
      t
        .replace(/[%_\\]/g, "")
        // Trim punctuation from the ends but keep it inside: "6.7" and "t4i"
        // are terms, "turbo," is not a different term from "turbo".
        .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")
    )
    .filter((t) => t.length >= MIN_TERM_LENGTH && !STOP_WORDS.has(t))

  return [...new Set(terms)].slice(0, MAX_TERMS)
}

/**
 * "turbos" -> "turbo", "assemblies" -> "assembly", "boxes" -> "box".
 *
 * Short words and "-ss" words are left alone ("gas" is not "ga", "glass" is not
 * "glas"). Always search the singular too: a shopper typing the plural should
 * still find a product named in the singular, which is how most catalogs name
 * things.
 */
export function singularOf(term: string): string {
  if (term.length < 4 || term.endsWith("ss")) return term
  if (term.endsWith("ies")) return `${term.slice(0, -3)}y`
  if (/(?:s|x|z|ch|sh)es$/.test(term)) return term.slice(0, -2)
  if (term.endsWith("s")) return term.slice(0, -1)
  return term
}

/**
 * Every spelling a term should match: its {@link TERM_FORMS} entry if it has
 * one, otherwise the term and its singular.
 *
 * A TERM_FORMS entry replaces the automatic forms rather than adding to them,
 * so an alias list must include the term itself - see the note in ./aliases.ts.
 */
export function termForms(
  term: string,
  forms: TermForms = TERM_FORMS
): string[] {
  if (Object.hasOwn(forms, term)) return forms[term]
  return [...new Set([term, singularOf(term)])].filter(
    (t) => t.length >= MIN_TERM_LENGTH
  )
}
