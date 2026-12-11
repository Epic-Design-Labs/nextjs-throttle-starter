import "server-only"

import { cache } from "react"

import {
  brandRepository,
  categoryRepository,
  productRepository,
} from "@/lib/repositories"
import { LISTING_PAGE_SIZE } from "@/lib/constants"
export { listingHref } from "./listing-href"
import type { Brand, Category, PaginationMeta, Product } from "@/types"

/**
 * Shared loaders for the two routes that render a catalog listing:
 *
 *   /{slug}            -> page 1        (app/[locale]/(store)/[slug]/page.tsx)
 *   /{slug}/page/{n}   -> pages 2..N    (app/[locale]/(store)/[slug]/page/[n]/page.tsx)
 *
 * Pagination lives in the PATH, never in a search param. `[slug]` serves
 * products, categories and brands from one route, and reading `searchParams`
 * anywhere in it would opt the WHOLE route into dynamic rendering - every
 * product page would become an on-demand render to pay for pagination it does
 * not have. Measured on a client build: 0 catalog paths prerendered with a
 * `?page=` read, all of them without it.
 *
 * Keeping the loaders here means the two routes cannot drift: same page size,
 * same slug resolution, same shape handed to the views.
 */

export type SlugKind = "product" | "category" | "brand"

/**
 * Decide what a slug refers to before fetching anything expensive.
 *
 * Category and brand lookups are served from a cached list - an in-memory
 * find, no network. Product detail may be a live backend call. Asking the
 * expensive question first means every category page view fires a
 * guaranteed-404 product lookup, twice per request (generateMetadata and the
 * page).
 *
 * Falls through to "product" when the slug is neither: only then is a network
 * call worth making, and a miss there is a genuine 404.
 *
 * Precedence note: a slug matching BOTH a category and a product resolves to
 * the category. Preserving the other precedence would mean always paying for
 * the product lookup, which is the cost being avoided.
 */
/**
 * What a slug is, resolved once per request.
 *
 * Wrapped in React's `cache()` because this runs in `generateMetadata` and
 * again in the page, and each call costs two repository reads. Against the
 * demo JSON that is free; against a real backend it was six HTTP requests to
 * render one product page - two kind lookups per call plus the product
 * fetch, all repeated. `cache()` collapses them to one each per request.
 *
 * The cache is per-request, not a data cache: nothing is held between
 * requests, so there is no staleness to reason about.
 */
export const resolveSlugKind = cache(async (slug: string): Promise<SlugKind> => {
  const [category, brand] = await Promise.all([
    categoryRepository.getBySlug(slug),
    brandRepository.getBySlug(slug),
  ])
  if (category) return "category"
  if (brand) return "brand"
  return "product"
})

/**
 * The product for a slug, resolved once per request, for the same reason.
 * Returns null for a slug that is not a product, and for one that is not
 * publicly visible.
 *
 * ## The status check is not redundant
 *
 * While the route prerendered every product, `generateStaticParams` filtered
 * on `status === "active"` and `dynamicParams = false` meant that list WAS
 * the gate: a draft or archived product had no page because it had no param.
 * Rendering on demand removed that gate, so the check has to live here.
 *
 * The demo repository happens to filter in `getBySlug`, which hides the
 * problem locally. The adapter template does not - it fetches
 * `/products/{slug}` and maps whatever comes back, and it marks unpriced
 * items `"draft"` itself. So on a real backend this is the difference between
 * an unreleased product being invisible and it being one URL guess away.
 * Checking here means it holds whatever a project's repository does.
 */
export const resolveProduct = cache(async (slug: string) => {
  const kind = await resolveSlugKind(slug)
  if (kind !== "product") return null
  const product = await productRepository.getBySlug(slug)
  return product?.status === "active" ? product : null
})

function emptyMeta(page: number): PaginationMeta {
  return {
    total: 0,
    page,
    limit: LISTING_PAGE_SIZE,
    totalPages: 0,
    hasNext: false,
    hasPrev: page > 1,
  }
}

export interface CategoryListing {
  category: Category
  products: Product[]
  pagination: PaginationMeta
  subcategories: Category[]
  ancestors: Category[]
}

export async function loadCategoryListing(
  slug: string,
  page: number
): Promise<CategoryListing | null> {
  const category = await categoryRepository.getBySlug(slug)
  if (!category) return null

  const [result, subcategories, ancestors] = await Promise.all([
    productRepository.getByCategory(slug, {
      page,
      limit: LISTING_PAGE_SIZE,
    }),
    categoryRepository.getChildren(category.id),
    categoryRepository.getAncestors(category.id),
  ])

  return {
    category,
    products: result.items,
    pagination: result.pagination,
    subcategories,
    ancestors,
  }
}

export interface BrandListing {
  brand: Brand
  products: Product[]
  pagination: PaginationMeta
}

export async function loadBrandListing(
  slug: string,
  page: number
): Promise<BrandListing | null> {
  const brand = await brandRepository.getBySlug(slug)
  if (!brand) return null

  // One page, filtered by the repository. This used to ask for the whole
  // catalog with a huge limit and filter here: every brand page view pulled
  // the entire product set, and against a real API - which caps the page
  // size and returns page 1 with a 200 - the listing silently lost products.
  const result = await productRepository.getByBrand(brand.slug, {
    page,
    limit: LISTING_PAGE_SIZE,
  })

  if (result.pagination.total === 0) {
    return { brand, products: [], pagination: emptyMeta(page) }
  }

  return {
    brand,
    products: result.items,
    pagination: result.pagination,
  }
}
