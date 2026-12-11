import "server-only"

import { cache } from "react"
import {
  fetchRetryOptionsFromEnv,
  fetchWithRetry,
} from "@/lib/http/fetch-with-retry"
import { searchProducts, searchTerms } from "@/lib/search"
import type {
  PaginatedResult,
  PaginationParams,
  Product,
  ProductFilters,
  ProductRepository,
  ProductVariant,
  SortOption,
  ReviewSummary,
} from "@/types"

/**
 * TEMPLATE: ProductRepository backed by an HTTP catalog API.
 *
 * COPY THIS FILE when you point the storefront at a real catalog (PIM, CMS,
 * database-behind-an-API). Rename it to `<vendor>-product-repository.ts`, fill
 * in the three marked sections, and export it from `./index.ts` in place of the
 * JSON repository. Nothing imports this file as it stands, so it costs nothing
 * until you use it - but it compiles and type-checks with the rest of the app,
 * so it cannot rot silently.
 *
 * It exists because the opposite happened on a client build: the retry helper
 * in src/lib/http/ was already in the repo, with tests, and the new adapter
 * hand-rolled a bare `fetch` with no retry against a cold-starting instance.
 * The helper was present, correct, and invisible. So the default path now has
 * it wired in, and opting OUT is the thing that takes a decision.
 *
 * ---------------------------------------------------------------------------
 * ASK THE CATALOG TEAM ON DAY 0. All four changed type definitions on previous
 * builds, and all four are cheap to ask and expensive to discover:
 *
 *   1. Can an item exist with NO price?   -> map it to `unpriced: true`, never
 *      to 0 (see src/lib/pricing.ts). A 0 makes the store advertise a free
 *      product, and it reads as data rather than as an error.
 *   2. What does a REMOVED item return?   -> 404 and 410 mean different things.
 *      A sold one-off is a URL that was indexed and linked.
 *   3. Is money a number or a string?     -> "66.34" needs an exact parse, not
 *      `parseFloat * 100`. See toCents() below.
 *   4. Is long-form copy HTML or text?    -> `Product.body` is rendered with
 *      dangerouslySetInnerHTML and must only ever hold TRUSTED html. Plain text
 *      from an upstream system does not belong there.
 *
 * Also worth settling before you write the client: is CORS origin-locked (so
 * this must stay server-only), and is there a feed or cursor endpoint for
 * ENUMERATION? `list(..., { limit: 10_000 })` is not enumeration - a real API
 * caps the page size and returns page 1 with a 200, so the sitemap silently
 * ends up holding a fraction of the catalog.
 * ---------------------------------------------------------------------------
 */

const API_BASE = process.env.CATALOG_API_URL ?? ""
const API_KEY = process.env.CATALOG_API_KEY ?? ""

/** Per-adapter tuning: CATALOG_FETCH_MAX_ATTEMPTS / CATALOG_FETCH_TIMEOUT_MS. */
const retryOptions = fetchRetryOptionsFromEnv("CATALOG")

/** How long the Data Cache may serve a catalog response, in seconds. */
const REVALIDATE_SECONDS = Number(
  process.env.CATALOG_REVALIDATE_SECONDS ?? 300
)

/** Tag every catalog response so a webhook can purge them with revalidateTag. */
export const CATALOG_CACHE_TAG = "catalog"

/**
 * The single place this adapter talks to the network.
 *
 * Two layers of caching, and they do different jobs: React `cache()` dedupes
 * repeat calls within ONE render (generateMetadata and the page asking the same
 * question), while the Data Cache (`next: { revalidate, tags }`) persists across
 * requests and is what `revalidateTag(CATALOG_CACHE_TAG)` purges from a webhook.
 *
 * Every request goes through fetchWithRetry: bounded retries on 429/5xx and
 * network errors, exponential backoff with jitter, and a per-attempt timeout.
 * A transient upstream hiccup must not fail a page render or, worse, a whole
 * static build.
 */
const fetchCatalog = cache(async function fetchCatalog<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  if (!API_BASE) {
    throw new Error(
      "CATALOG_API_URL is not set - the catalog adapter cannot reach its backend."
    )
  }

  const response = await fetchWithRetry(
    `${API_BASE}${path}`,
    {
      ...init,
      headers: {
        accept: "application/json",
        ...(API_KEY ? { authorization: `Bearer ${API_KEY}` } : {}),
        ...init.headers,
      },
      // Tagged + revalidated, so a webhook can purge precisely.
      next: { revalidate: REVALIDATE_SECONDS, tags: [CATALOG_CACHE_TAG] },
    },
    retryOptions
  )

  if (!response.ok) {
    // Surface the status: a 404 is a legitimate "no such product" the caller
    // turns into notFound(), while a 500 is an outage worth logging loudly.
    throw new CatalogHttpError(response.status, `${path} -> ${response.status}`)
  }

  return (await response.json()) as T
})

/**
 * Accept only slug-shaped input before it reaches a URL.
 *
 * encodeURIComponent already neutralises "../" in a path segment, so this is
 * defence in depth rather than the only guard - but a template gets copied, and
 * the copy may interpolate the value somewhere less careful (a query string, a
 * cache key, a log line). Validating the shape at the boundary is the same
 * posture as requireUuid() in src/lib/http/validate.ts.
 */
function isSlugLike(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/.test(value)
}

export class CatalogHttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = "CatalogHttpError"
  }
}

/**
 * Money, exactly. `parseFloat(x) * 100` is right for today's catalog and wrong
 * in general: 66.34 * 100 is 6633.999999999999, and a price one cent out is
 * invisible until an invoice disagrees with a cart.
 *
 * Returns null when the source says "no price", which the mapper turns into
 * `unpriced: true` rather than 0.
 */
export function toCents(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.round(value * 100) : null
  }
  const match = /^-?(\d+)(?:\.(\d{1,}))?$/.exec(value.trim())
  if (!match) return null
  const whole = match[1]
  const fraction = (match[2] ?? "").padEnd(2, "0").slice(0, 2)
  const cents = Number(whole) * 100 + Number(fraction)
  return value.trim().startsWith("-") ? -cents : cents
}

// ---------------------------------------------------------------------------
// SECTION 1 of 3: the shape your API actually returns. Replace it.
// ---------------------------------------------------------------------------

interface ApiProduct {
  id: string
  slug: string
  name: string
  description?: string
  /** Long-form copy. See Day-0 question 4 before mapping this to `body`. */
  longDescription?: string
  priceFinal: string | number | null
  /**
   * Publication state, as your backend spells it. Map the names in
   * `toStatus` below.
   *
   * Leave it off only if your backend genuinely has no concept of an
   * unpublished product. An absent status is read as published, because a
   * catalog API that never exposes drafts is a normal thing - but if yours
   * does have drafts and simply is not sending the field, every one of them
   * becomes a public product page.
   */
  status?: string
  currency?: string
  images?: { url: string; alt?: string }[]
  categoryIds?: string[]
  brandId?: string
  /**
   * Aggregate review score, if your backend keeps one. Both fields or
   * neither - see `toReviewSummary` below, and read its note before mapping
   * a provider that scores out of anything other than 5.
   */
  ratingAverage?: number | null
  ratingCount?: number | null
}

interface ApiList<T> {
  items: T[]
  total: number
}

// ---------------------------------------------------------------------------
// SECTION 2 of 3: map their shape onto ours. This is where the Day-0 answers
// show up in code.
// ---------------------------------------------------------------------------

/**
 * Map the backend's publication state onto the storefront's.
 *
 * Anything that is not recognisably "published" is treated as not public.
 * The default runs that way round on purpose: a name this function has not
 * been taught (`scheduled`, `pending_review`, `hidden`) should disappear from
 * the storefront until someone decides what it means, not be published
 * because the mapping did not recognise it.
 */
function toStatus(raw: string | undefined): Product["status"] {
  // No field at all: the backend has no concept of drafts. See ApiProduct.
  if (raw === undefined || raw === null) return "active"

  switch (raw.toLowerCase()) {
    case "active":
    case "published":
    case "visible":
    case "live":
      return "active"
    case "archived":
    case "deleted":
    case "discontinued":
      return "archived"
    default:
      return "draft"
  }
}

function toVariant(api: ApiProduct): ProductVariant {
  const cents = toCents(api.priceFinal)
  return {
    id: `${api.id}-default`,
    productId: api.id,
    sku: api.id,
    // "Default" is the sentinel the cart lines suppress. Filling this with the
    // product title prints the name twice in the drawer, cart and checkout.
    name: "Default",
    // `cents` is null when the source says "no price". 0 is NOT a safe stand-in:
    // it means free, and a storefront that offers a one-off industrial part for
    // $0.00 is the exact failure this template is trying to prevent. The price
    // field has to hold something, so toProduct() below marks the whole product
    // non-purchasable when this is null - see the status mapping there.
    price: cents ?? 0,
    // Once the `unpriced` state lands on ProductVariant (backlog A4), set it
    // here and drop the status downgrade: the item can then stay browsable and
    // render "Price on request" instead of disappearing from the catalog.
    // unpriced: cents === null,
    currency: api.currency ?? "USD",
    inventory: { quantity: 0, trackInventory: false, allowBackorder: true },
    options: [],
    images: [],
  }
}

function toProduct(api: ApiProduct): Product {
  const now = new Date().toISOString()
  const priced = toCents(api.priceFinal) !== null
  return {
    id: api.id,
    slug: api.slug,
    name: api.name,
    description: api.description ?? "",
    // `api.longDescription` is deliberately NOT mapped to `body`. `body` is
    // rendered with dangerouslySetInnerHTML and must hold TRUSTED HTML only -
    // mapping an upstream plain-text field into it makes it an XSS vector and
    // eats its newlines besides. Until the model grows a plain-text field
    // (longDescription, which is on the starter backlog), either render
    // it yourself with `whitespace-pre-line` or escape it before assigning.
    images: (api.images ?? []).map((image) => ({
      url: image.url,
      alt: image.alt ?? api.name,
    })),
    categoryIds: api.categoryIds ?? [],
    brandId: api.brandId ?? "",
    variants: [toVariant(api)],
    // Two independent reasons to be unpublished, and both have to hold for a
    // product to be public.
    //
    // The backend's own state comes first. This used to be ignored entirely -
    // status was derived from the price alone, so a draft product that had a
    // price was mapped to "active" and rendered. Nothing downstream could
    // catch it, because by then it looked published.
    //
    // Then fail CLOSED on price, while the model has no unpriced state: an
    // item we cannot price is "draft", not "active". The server cart route
    // refuses a non-active product, so it cannot be bought at a price nobody
    // quoted. Losing it from the catalog is the lesser bug; selling it for
    // $0 is not.
    status: priced ? toStatus(api.status) : "draft",
    tags: [],
    reviews: toReviewSummary(api.ratingAverage, api.ratingCount),
    featured: false,
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * A backend's aggregate, or undefined.
 *
 * This used to be `rating: 0, reviewCount: 0`, and that is the single worst
 * line this template has shipped: every product in a real store rendered
 * five empty stars, and the product page published an `aggregateRating` of
 * zero to Google on every URL. A backend with no review data must produce
 * NO review data, which is what undefined means.
 *
 * Zero is treated as absence, not as a score, because plenty of APIs report
 * "nothing has reviewed this" as `0 / 0` rather than by omitting the fields.
 *
 * SCALE: `ReviewSummary.rating` is 1-5, because that is what the storefront
 * draws. If your provider scores out of 10 or 100, normalize HERE
 * (`average / 2`, `average / 20`) rather than teaching the components about
 * scales - a 9.2 rendered as five stars is a bug nobody reports, because it
 * looks like a very good product.
 */
function toReviewSummary(
  average?: number | null,
  count?: number | null
): ReviewSummary | undefined {
  if (typeof average !== "number" || typeof count !== "number") return undefined
  if (!Number.isFinite(average) || count <= 0) return undefined
  return { rating: average, count }
}

function emptyPage<T>(pagination?: PaginationParams): PaginatedResult<T> {
  const page = pagination?.page ?? 1
  const limit = pagination?.limit ?? 24
  return {
    items: [],
    pagination: {
      total: 0,
      page,
      limit,
      totalPages: 0,
      hasNext: false,
      hasPrev: page > 1,
    },
  }
}

// ---------------------------------------------------------------------------
// SECTION 3 of 3: the repository itself. Each method is one endpoint call plus
// the mapper above; none of them should need its own fetch logic.
// ---------------------------------------------------------------------------

export const apiProductRepository: ProductRepository = {
  async list(
    filters?: ProductFilters,
    sort?: SortOption,
    pagination?: PaginationParams
  ): Promise<PaginatedResult<Product>> {
    const page = pagination?.page ?? 1
    const limit = pagination?.limit ?? 24
    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    })

    // Ask the backend for published products only. Most PIMs return drafts
    // and archived items from an unqualified list endpoint, because the same
    // endpoint serves their admin UI. Rename this parameter to whatever your
    // backend calls it - this is the single most important line to get right
    // when wiring up a real catalog.
    query.set("status", "active")

    if (filters?.category) query.set("category", filters.category)
    if (filters?.brand) query.set("brand", filters.brand)
    if (filters?.search) query.set("q", filters.search)
    if (filters?.inStock) query.set("in_stock", "true")
    if (filters?.tags?.length) query.set("tags", filters.tags.join(","))
    if (filters?.priceRange?.min != null)
      query.set("price_min", String(filters.priceRange.min))
    if (filters?.priceRange?.max != null)
      query.set("price_max", String(filters.priceRange.max))
    if (sort) query.set("sort", String(sort))

    const data = await fetchCatalog<ApiList<ApiProduct>>(
      `/products?${query.toString()}`
    )
    const totalPages = Math.max(1, Math.ceil(data.total / limit))

    // Filter again on what came back. The query parameter above is a request,
    // not a guarantee: an API that does not recognise `status` ignores it and
    // returns 200 with drafts included, which is indistinguishable from one
    // that honoured it. `toProduct` also mints `draft` itself for items it
    // cannot price, so some rows are only unpublished after mapping and no
    // backend filter could have caught them.
    //
    // This can leave a page holding fewer than `limit` items while `total`
    // still counts the hidden ones, so a listing may show a short page. That
    // is the cost, it is visible, and it is the right way round: a short page
    // is a cosmetic bug, a published draft is someone's unreleased product.
    // Once the `status` parameter is confirmed working against your backend,
    // the counts line up on their own.
    const items = data.items
      .map(toProduct)
      .filter((product) => product.status === "active")

    return {
      items,
      pagination: {
        total: data.total,
        page,
        limit,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    }
  },

  async getBySlug(slug: string): Promise<Product | null> {
    // A slug that is not slug-shaped cannot match anything upstream, so this
    // is a "no such product", not a request worth making.
    if (!isSlugLike(slug)) return null
    try {
      const data = await fetchCatalog<ApiProduct>(
        `/products/${encodeURIComponent(slug)}`
      )
      const product = toProduct(data)
      // Only publicly visible products, per the interface contract. A direct
      // slug fetch is exactly where a PIM will happily hand back a draft or
      // archived item, and the storefront renders product pages on demand -
      // so anything returned here is a public URL. Note that toProduct marks
      // unpriced items "draft" itself, so this catches those too.
      return product.status === "active" ? product : null
    } catch (error) {
      // A missing product is an answer, not a failure. Anything else is an
      // outage and must keep throwing, or an empty page gets cached as truth.
      if (error instanceof CatalogHttpError && error.status === 404) return null
      throw error
    }
  },

  async getById(id: string): Promise<Product | null> {
    return this.getBySlug(id)
  },

  async getFeatured(limit = 8): Promise<Product[]> {
    const { items } = await this.list(undefined, undefined, { page: 1, limit })
    return items
  },

  async getByCategory(
    categorySlug: string,
    pagination?: PaginationParams
  ): Promise<PaginatedResult<Product>> {
    return this.list({ category: categorySlug }, undefined, pagination)
  },

  async search(
    query: string,
    pagination?: PaginationParams
  ): Promise<PaginatedResult<Product>> {
    // Terms, not the raw string. Shoppers type words in any order, so each term
    // is asked for separately and only products matching EVERY term are kept -
    // an AND across terms, each still a partial match. searchTerms also strips
    // SQL LIKE wildcards: on one project a bare "%" returned the whole catalog.
    const terms = searchTerms(query)
    if (terms.length === 0) return emptyPage<Product>(pagination)

    // One request per term. Most catalog APIs only match a product NAME, which
    // is why the ranking below also reads categories and brands locally.
    const perTerm = await Promise.all(
      terms.map((term) =>
        this.list({ search: term }, undefined, { page: 1, limit: 200 }).then(
          (r) => r.items
        )
      )
    )

    // Intersect on the smallest list.
    const [smallest, ...others] = [...perTerm].sort((a, b) => a.length - b.length)
    const otherIds = others.map((list) => new Set(list.map((p) => p.id)))
    const matched = (smallest ?? []).filter((p) =>
      otherIds.every((ids) => ids.has(p.id))
    )

    // Rank with the shared module so this adapter orders results exactly like
    // the JSON repository, /search and the header quick search.
    // SUPPLY THE CATEGORIES AND BRANDS: without them a shopper typing a
    // category or brand name finds nothing, which is the single most common
    // complaint about a storefront's search.
    const ranked = searchProducts(matched, query, {
      /* categories: await categoryRepository.list(), */
      /* brands: await brandRepository.list(), */
    })

    const page = pagination?.page ?? 1
    const limit = pagination?.limit ?? 24
    const total = ranked.items.length
    const totalPages = Math.max(1, Math.ceil(total / limit))
    const start = (page - 1) * limit

    return {
      items: ranked.items.slice(start, start + limit),
      pagination: {
        total,
        page,
        limit,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
      ...(ranked.correctedQuery
        ? { correctedQuery: ranked.correctedQuery }
        : {}),
    }
  },

  async getByBrand(brandSlug: string, pagination?: PaginationParams) {
    // Filter at the backend. The previous shape - fetch everything, filter in
    // the page - pulled the whole catalog on every brand page view and
    // truncated silently once the API capped the page size.
    return this.list({ brand: brandSlug }, undefined, pagination)
  },

  async listAllSlugs(): Promise<string[]> {
    // Walk every page. This is the method the sitemap depends on, and the
    // failure it exists to prevent is silent: ask a real API for
    // `limit: 10_000` and it caps the page size, returns page 1 with a 200,
    // and the sitemap ends up holding a fraction of the catalog with nothing
    // in the logs to say so.
    //
    // If your backend has a feed or cursor endpoint, use it instead of this
    // loop - it is cheaper and it is what the endpoint is for.
    const slugs: string[] = []
    const limit = 200
    const MAX_PAGES = 500 // a stop, so a broken `hasNext` cannot spin forever

    for (let page = 1; page <= MAX_PAGES; page++) {
      const result = await this.list(undefined, undefined, { page, limit })
      for (const product of result.items) slugs.push(product.slug)

      // Stop on `hasNext` alone. An empty `items` used to end the walk, which
      // was safe while every row came back - but `list()` now drops anything
      // not active, so a page that happens to hold 200 drafts filters down to
      // nothing while more published products wait on page 12. Breaking there
      // would truncate the sitemap and say nothing. MAX_PAGES below is the
      // real guard against a backend whose `hasNext` never goes false.
      if (!result.pagination.hasNext) break
      if (page === MAX_PAGES) {
        // Loud, because a truncated sitemap is otherwise invisible.
        console.warn(
          `[catalog] listAllSlugs stopped at ${MAX_PAGES} pages; the sitemap may be incomplete.`
        )
      }
    }

    return slugs
  },

  async findVariant(variantId: string) {
    // Server-side pricing depends on this: the cart routes resolve the price
    // here and never trust the client. If your API has no variant endpoint,
    // derive the product id from the variant id as below rather than accepting
    // a price from the request body.
    const productId = variantId.replace(/-default$/, "")
    const product = await this.getById(productId)
    if (!product) return null
    const variant =
      product.variants.find((v) => v.id === variantId) ?? product.variants[0]
    return variant ? { product, variant } : null
  },
}
