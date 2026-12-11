import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { productRepository, categoryRepository, brandRepository } from "@/lib/repositories"
import { ProductDetailView } from "./product-detail-view"
import { CategoryView } from "./category-view"
import { BrandView } from "./brand-view"
import {
  loadBrandListing,
  loadCategoryListing,
  resolveProduct,
  resolveSlugKind,
} from "./listing"
import { formatPrice } from "@/lib/utils"
import { isUnpriced } from "@/lib/pricing"
import { siteConfig } from "@/lib/config"
import { getReviewProvider } from "@/lib/reviews"

interface SlugPageProps {
  params: Promise<{ slug: string }>
}

/**
 * Taxonomy is prerendered; products are rendered on demand and cached.
 *
 * Prerendering every product does not scale. The catalog is the part that
 * grows, it is the part that changes between deploys, and a build that walks
 * all of it is a build that gets slower every month and fails outright when
 * the backend has a bad minute. Categories and brands are few, stable, and
 * are what people land on, so they are worth the build time.
 *
 * `dynamicParams = true` is what lets an un-prerendered product render.
 * It brings the soft-404 trap with it, so the recipe from
 * docs/live-pim-dynamicparams.md is applied here and must stay applied:
 *
 *   1. generateMetadata resolves the slug and calls notFound() for an
 *      unknown one. It runs BEFORE the response commits, so the status is a
 *      real 404.
 *   2. There is no route-level loading.tsx. One would commit a 200 and
 *      stream a skeleton before the resolver could object, turning every
 *      typo'd URL into an indexable empty page.
 *
 * If you add a loading.tsx back, you undo (2). Put Suspense boundaries
 * inside the page instead.
 */
export const dynamicParams = true

/**
 * How long a rendered page stays fresh. An hour suits a catalog edited
 * through the day; shorten it for pricing that moves, or revalidate by tag
 * from a PIM webhook and raise it.
 */
export const revalidate = 3600

export async function generateStaticParams() {
  // Taxonomy only, and from the repositories rather than the demo JSON, so
  // this keeps working when the catalog is swapped for a live backend.
  const [categories, brands] = await Promise.all([
    categoryRepository.list(),
    brandRepository.list(),
  ])

  return [
    ...categories.map((c) => ({ slug: c.slug })),
    ...brands.map((b) => ({ slug: b.slug })),
  ]
}

export async function generateMetadata({
  params,
}: SlugPageProps): Promise<Metadata> {
  const { slug } = await params
  const kind = await resolveSlugKind(slug)

  const product = await resolveProduct(slug)
  if (product) {
    const variant = product.variants[0]
    const unpriced = isUnpriced(variant)
    const price = variant && !unpriced ? formatPrice(variant.price, variant.currency) : ""
    return {
      title: product.name,
      description: product.description,
      alternates: { canonical: `/${product.slug}` },
      openGraph: {
        title: product.name,
        description: product.description,
        type: "website",
        url: `${siteConfig.url}/${product.slug}`,
        images: product.images[0]
          ? [{ url: product.images[0].url, alt: product.images[0].alt }]
          : [],
      },
      // Omit the price tags entirely when there is no price. A
      // `product:price:amount` of 0 tells every scraper the item is free;
      // absent tags just mean "not stated".
      other: unpriced
        ? {}
        : {
            "product:price:amount": String(variant!.price / 100),
            "product:price:currency": variant!.currency,
          },
    }
  }

  const category =
    kind === "category" ? await categoryRepository.getBySlug(slug) : null
  if (category) {
    return {
      title: category.name,
      description: category.description,
      alternates: { canonical: `/${category.slug}` },
      openGraph: {
        title: category.name,
        description: category.description,
        type: "website",
        url: `${siteConfig.url}/${category.slug}`,
      },
    }
  }

  const brand =
    kind === "brand" ? await brandRepository.getBySlug(slug) : null
  if (brand) {
    return {
      title: brand.name,
      description: brand.description,
      alternates: { canonical: `/${brand.slug}` },
      openGraph: {
        title: brand.name,
        description: brand.description,
        type: "website",
        url: `${siteConfig.url}/${brand.slug}`,
      },
    }
  }

  // A real 404, raised before the response commits. Returning a title here
  // instead would render the page shell with a 200 - the soft-404 this
  // route's config note warns about.
  notFound()
}

export default async function SlugPage({ params }: SlugPageProps) {
  const { slug } = await params
  const kind = await resolveSlugKind(slug)

  // Resolved once per request and shared with generateMetadata.
  const product = await resolveProduct(slug)
  if (product) {
    // Pick the most specific category (prefer one with a parentId, i.e. a subcategory)
    const productCategories = await Promise.all(
      product.categoryIds.map((id) => categoryRepository.getById(id))
    )
    const validCategories = productCategories.filter(
      (c): c is NonNullable<typeof c> => c !== null
    )
    const primaryCategory =
      validCategories.find((c) => c.parentId) ?? validCategories[0] ?? null

    const [relatedProducts, brand, categoryAncestors] = await Promise.all([
      primaryCategory
        ? productRepository
            .getByCategory(primaryCategory.slug, { page: 1, limit: 5 })
            .then((r) => r.items.filter((p) => p.id !== product.id).slice(0, 4))
        : Promise.resolve([]),
      brandRepository.getById(product.brandId),
      primaryCategory
        ? categoryRepository.getAncestors(primaryCategory.id)
        : Promise.resolve([]),
    ])

    return (
      <ProductDetailView
        product={product}
        // Whether to mount the client-side lookup at all. A store with no
        // review service must not fire a request per product page.
        hasReviewProvider={getReviewProvider() !== null}
        relatedProducts={relatedProducts}
        brand={brand}
        categoryAncestors={categoryAncestors}
      />
    )
  }

  // Category and brand listings are page 1. Pages 2..N are served by
  // ./page/[n]/page.tsx through the same loaders, so the two cannot drift.
  if (kind === "category") {
    const listing = await loadCategoryListing(slug, 1)
    if (listing) {
      return (
        <CategoryView
          category={listing.category}
          products={listing.products}
          pagination={listing.pagination}
          subcategories={listing.subcategories}
          ancestors={listing.ancestors}
        />
      )
    }
  }

  if (kind === "brand") {
    const listing = await loadBrandListing(slug, 1)
    if (listing) {
      return (
        <BrandView
          brand={listing.brand}
          products={listing.products}
          pagination={listing.pagination}
        />
      )
    }
  }

  notFound()
}
