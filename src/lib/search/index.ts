import type { Brand, Category, Product } from "@/types"
import { TERM_FORMS, type Rewrite, type TermForms } from "./aliases"
import { searchTerms, singularOf, termForms } from "./terms"

export {
  MAX_QUERY_LENGTH,
  MAX_TERMS,
  searchTerms,
  singularOf,
  termForms,
} from "./terms"
export type { Rewrite, TermForms } from "./aliases"

/**
 * Catalog search, backend-agnostic.
 *
 * One module so that the JSON demo repository, an API-backed repository and the
 * header's quick search all rank the same way. A repository supplies products
 * plus the category and brand names they refer to; everything here is pure, and
 * tested in tests/unit/search.test.ts.
 *
 * What it handles, and why each one is here rather than in an adapter:
 *
 * - **AND across terms, any order, partial words.** Shoppers type two or three
 *   words in whatever order and expect the intersection.
 * - **Category and brand names.** A shopper types "headphones" or the brand,
 *   and most backends only search a product NAME. Searching the taxonomy is
 *   usually the single biggest improvement to a storefront's results.
 * - **SKUs, but only a real match.** An exact or prefix SKU hit outranks
 *   everything; a SKU that merely contains the term does not, or every short
 *   query would drag in unrelated parts.
 * - **A typo retry.** One pass, then a single corrected retry, reported back as
 *   `correctedQuery` so the page can say "showing results for ...".
 *
 * Ranking, strongest first: the whole phrase in the name; a term as a whole
 * word in the title (the part before any "|", since what follows is usually a
 * tagline); a term starting a word in the title; a term in a category or brand
 * name. A whole word beats a prefix, and an earlier position wins. An optional
 * per-product `searchWeight` only breaks ties - it never lifts a weaker match
 * over a stronger one.
 */

// --- index ------------------------------------------------------------------

/** Letters and digits only: the form SKUs are compared in. */
const compactKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")


export interface SearchDoc {
  id: string
  /** Lowercased product name. */
  name: string
  /** The part of the name before the first "|" - the title proper. */
  title: string
  /** Lowercased category names, including ancestors. */
  categories: string[]
  /** Lowercased brand name, or "". */
  brand: string
  /** Everything a shopper can see: name, description, tags, categories, brand. */
  text: string
  /** Lowercased variant SKUs, as the catalog writes them. */
  skus: string[]
  /**
   * The same SKUs with everything but letters and digits removed.
   *
   * SKUs are compared on this, because punctuation is noise a shopper cannot
   * be expected to reproduce: "WH-BLK-001", "wh blk 001" and "whblk001" are
   * one SKU. (It also survives the model-number rewrite in ./aliases.ts, which
   * would otherwise turn the query "WH-BLK-001" into "wh-blk001" and match
   * nothing.)
   */
  skuKeys: string[]
  /** Lower sorts first; undefined sorts last. Ties only. */
  weight?: number
}

export interface SearchIndexContext {
  categories?: Category[]
  brands?: Brand[]
}

/** Category names for a product, each category plus all of its ancestors. */
function categoryNamesFor(
  product: Product,
  categories: Category[]
): string[] {
  if (categories.length === 0) return []
  const byId = new Map(categories.map((c) => [c.id, c]))
  const names = new Set<string>()
  for (const id of product.categoryIds) {
    let depth = 0
    for (
      let c = byId.get(id);
      c && depth < 10;
      c = c.parentId ? byId.get(c.parentId) : undefined
    ) {
      names.add(c.name.toLowerCase())
      depth++
    }
  }
  return [...names]
}

export function buildSearchDoc(
  product: Product,
  ctx: SearchIndexContext = {}
): SearchDoc {
  const categories = categoryNamesFor(product, ctx.categories ?? [])
  const brand =
    (ctx.brands ?? []).find((b) => b.id === product.brandId)?.name.toLowerCase() ??
    ""
  const name = product.name.toLowerCase()
  const skus = product.variants
    .map((v) => v.sku?.toLowerCase())
    .filter((s): s is string => Boolean(s))

  return {
    id: product.id,
    name,
    title: name.split("|")[0],
    categories,
    brand,
    text: [
      name,
      product.description.toLowerCase(),
      product.tags.join(" ").toLowerCase(),
      categories.join(" "),
      brand,
    ]
      .filter(Boolean)
      .join(" "),
    skus,
    skuKeys: [...new Set(skus.map(compactKey).filter(Boolean))],
    weight: product.searchWeight,
  }
}

export function buildSearchIndex(
  products: Product[],
  ctx: SearchIndexContext = {}
): SearchDoc[] {
  return products.map((p) => buildSearchDoc(p, ctx))
}

// --- word matching ----------------------------------------------------------

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** `term` starts a word in `text` ("isx" in "ISX15", not "hat" in "that"). */
function startsWord(text: string, term: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(term)}`).test(text)
}

/** Index where `term` appears as a whole word in `text`, or -1. */
function wholeWordAt(text: string, term: string): number {
  const m = new RegExp(
    `(^|[^a-z0-9])(${escapeRegExp(term)})($|[^a-z0-9])`
  ).exec(text)
  return m ? m.index + m[1].length : -1
}

/** Index where `term` starts a word in `text`, or -1. */
function wordStartAt(text: string, term: string): number {
  const m = new RegExp(`(^|[^a-z0-9])(${escapeRegExp(term)})`).exec(text)
  return m ? m.index + m[1].length : -1
}

// --- matching ---------------------------------------------------------------

export interface SearchOptions {
  rewrites?: Rewrite[]
  termForms?: TermForms
  /** Skip the typo retry (it costs one extra pass). Default false. */
  noCorrection?: boolean
}

function formsOf(term: string, options: SearchOptions): string[] {
  return termForms(term, options.termForms ?? TERM_FORMS)
}

/** Does the doc match this term anywhere a shopper can see? */
function matchesTerm(
  doc: SearchDoc,
  term: string,
  options: SearchOptions
): boolean {
  const forms = formsOf(term, options)
  return (
    forms.some((f) => doc.text.includes(f)) ||
    // A SKU hit counts as a match, but only a real one: an exact SKU, or the
    // term starting the SKU. A SKU that merely contains the term would make
    // every two-letter query drag in unrelated parts.
    doc.skuKeys.some((sku) =>
      forms.some((f) => {
        const key = compactKey(f)
        return key.length > 0 && (sku === key || sku.startsWith(key))
      })
    )
  )
}

function skuScore(doc: SearchDoc, terms: string[], options: SearchOptions) {
  let best = 0
  for (const term of terms) {
    const forms = formsOf(term, options)
    for (const sku of doc.skuKeys) {
      const keys = forms.map(compactKey).filter(Boolean)
      if (keys.some((k) => sku === k)) best = Math.max(best, 2)
      else if (keys.some((k) => sku.startsWith(k))) best = Math.max(best, 1)
    }
  }
  return best
}

const NOT_FOUND = 1000

interface Scored {
  doc: SearchDoc
  score: number
  position: number
  index: number
}

/**
 * Rank the docs that matched every term.
 *
 * `aligned` first: when some products match every term at the START of a word
 * (rather than buried mid-word, which a substring backend will happily return),
 * only those are kept. "hat" should not rank every product whose description
 * says "that".
 */
export function rankMatches(
  docs: SearchDoc[],
  terms: string[],
  options: SearchOptions = {}
): SearchDoc[] {
  const aligned = docs.filter((doc) =>
    terms.every((term) =>
      formsOf(term, options).some(
        (f) =>
          startsWord(doc.text, f) ||
          doc.skuKeys.some((sku) => {
            const key = compactKey(f)
            return key.length > 0 && (sku === key || sku.startsWith(key))
          })
      )
    )
  )
  const pool = aligned.length > 0 ? aligned : docs

  // The whole-phrase bonus only means something for a multi-word query; for one
  // word it would just re-reward the literal spelling ("Turbos" over "Turbo").
  const phrases =
    terms.length > 1
      ? [...new Set([terms.join(" "), terms.map(singularOf).join(" ")])]
      : []

  const scored: Scored[] = pool.map((doc, index) => {
    let score = phrases.some((p) => doc.name.includes(p)) ? 10 : 0
    let position = 0

    const sku = skuScore(doc, terms, options)
    if (sku) score += sku === 2 ? 12 : 8

    for (const term of terms) {
      const forms = formsOf(term, options)
      const whole = forms
        .map((f) => wholeWordAt(doc.title, f))
        .filter((i) => i >= 0)
      const start = forms
        .map((f) => wordStartAt(doc.title, f))
        .filter((i) => i >= 0)

      if (whole.length) score += 5
      else if (start.length) score += 4
      else if (forms.some((f) => startsWord(doc.name, f))) score += 2
      else if (forms.some((f) => doc.name.includes(f))) score += 1

      // A category or brand hit is real relevance, not a tiebreak: it is how
      // "headphones" finds a product whose name never says the word.
      if (
        forms.some(
          (f) =>
            doc.categories.some((c) => startsWord(c, f)) ||
            (doc.brand && startsWord(doc.brand, f))
        )
      ) {
        score += 2
      }

      position += whole.length
        ? Math.min(...whole)
        : start.length
          ? Math.min(...start)
          : NOT_FOUND
    }

    return { doc, score, position, index }
  })

  return scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        compareWeight(a.doc.weight, b.doc.weight) ||
        a.position - b.position ||
        a.index - b.index
    )
    .map((s) => s.doc)
}

/** Lower weight first; no weight last. Only ever a tiebreak. */
function compareWeight(a?: number, b?: number): number {
  if (a === b) return 0
  if (a === undefined) return 1
  if (b === undefined) return -1
  return a - b
}

// --- typo correction --------------------------------------------------------

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j]
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
      prev = tmp
    }
  }
  return row[b.length]
}

/** Every word worth correcting towards: product names, categories and brands. */
function vocabularyOf(docs: SearchDoc[]): string[] {
  const words = new Set<string>()
  for (const doc of docs) {
    for (const text of [doc.name, ...doc.categories, doc.brand]) {
      for (const w of text.split(/[^a-z0-9.]+/)) {
        if (w.length >= 4 && /[a-z]/.test(w)) words.add(w)
      }
    }
  }
  return [...words]
}

/**
 * Swap each unknown term for the closest catalog word, or null when nothing
 * changed. One edit for a short term, two for a longer one - enough for
 * "headphnes", not enough to turn one product into another.
 */
export function correctTerms(
  terms: string[],
  docs: SearchDoc[],
  options: SearchOptions = {}
): string[] | null {
  const forms = options.termForms ?? TERM_FORMS
  const vocab = vocabularyOf(docs)
  let changed = false

  const corrected = terms.map((term) => {
    if (term.length < 4 || Object.hasOwn(forms, term) || vocab.includes(term)) {
      return term
    }
    const max = term.length <= 5 ? 1 : 2
    let best: string | null = null
    let bestDist = max + 1
    for (const word of vocab) {
      if (Math.abs(word.length - term.length) > max) continue
      const d = editDistance(term, word)
      if (d < bestDist) {
        best = word
        bestDist = d
      }
    }
    if (!best) return term
    changed = true
    return best
  })

  return changed ? corrected : null
}

// --- the entry point --------------------------------------------------------

export interface SearchResult {
  /** Matching docs, best first. */
  docs: SearchDoc[]
  /** The terms actually used (after rewrites, and after any correction). */
  terms: string[]
  /** Set only when a typo retry found the results: "showing results for X". */
  correctedQuery?: string
}

/**
 * Search an index. Returns ranked docs and, when the original query found
 * nothing and a corrected one did, the corrected query to show the shopper.
 *
 * An empty or unusable query returns no results - never the whole catalog.
 */
export function searchDocs(
  docs: SearchDoc[],
  query: string,
  options: SearchOptions = {}
): SearchResult {
  const terms = searchTerms(query, {
    rewrites: options.rewrites,
    termForms: options.termForms,
  })
  if (terms.length === 0) return { docs: [], terms: [] }

  const matched = docs.filter((doc) =>
    terms.every((term) => matchesTerm(doc, term, options))
  )
  if (matched.length > 0) {
    return { docs: rankMatches(matched, terms, options), terms }
  }

  if (options.noCorrection) return { docs: [], terms }

  const corrected = correctTerms(terms, docs, options)
  if (!corrected) return { docs: [], terms }

  const retried = docs.filter((doc) =>
    corrected.every((term) => matchesTerm(doc, term, options))
  )
  if (retried.length === 0) return { docs: [], terms }

  return {
    docs: rankMatches(retried, corrected, options),
    terms: corrected,
    correctedQuery: corrected.join(" "),
  }
}

/**
 * Search products directly: build the index and search it in one call.
 *
 * Convenient for a file- or memory-backed repository. A repository talking to
 * an API should build the index once and cache it, then call
 * {@link searchDocs}, rather than rebuilding per request.
 */
export function searchProducts(
  products: Product[],
  query: string,
  ctx: SearchIndexContext = {},
  options: SearchOptions = {}
): { items: Product[]; correctedQuery?: string } {
  const byId = new Map(products.map((p) => [p.id, p]))
  const result = searchDocs(buildSearchIndex(products, ctx), query, options)
  return {
    items: result.docs
      .map((d) => byId.get(d.id))
      .filter((p): p is Product => Boolean(p)),
    ...(result.correctedQuery ? { correctedQuery: result.correctedQuery } : {}),
  }
}

/** True when a query has at least one usable term. */
export function hasUsableQuery(query: string): boolean {
  return searchTerms(query).length > 0
}
