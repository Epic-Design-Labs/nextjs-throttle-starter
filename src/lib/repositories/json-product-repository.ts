import type {
  Product,
  ProductFilters,
  ProductRepository,
  SortOption,
  PaginationParams,
  PaginatedResult,
} from "@/types"
import data from "@/data/products.json"
import { searchProducts } from "@/lib/search"
import type { Brand, Category } from "@/types"

const products = data.products as Product[]
const categories = data.categories as Category[]
const brands = ((data as { brands?: Brand[] }).brands ?? []) as Brand[]

/**
 * Category and brand names for the search index, so a shopper typing
 * "headphones" or a brand finds products whose NAME never says it.
 */
const searchContext = { categories, brands }

function applyFilters(items: Product[], filters?: ProductFilters): Product[] {
  // Visibility first, and unconditionally. This used to sit inside the
  // `if (filters)` branch below, so `list()` with no filters returned draft
  // and archived products - and "no filters" is what a sitemap or an
  // enumeration helper naturally passes. Status is not a filter the caller
  // opts into; it is the rule about what exists publicly at all.
  let result = items.filter((p) => p.status === "active")

  if (!filters) return result

  if (filters.category) {
    const category = data.categories.find((c) => c.slug === filters.category)
    if (category) {
      result = result.filter((p) => p.categoryIds.includes(category.id))
    }
  }

  if (filters.brand) {
    const brands = (data as { brands?: { id: string; slug: string }[] }).brands ?? []
    const brand = brands.find((b) => b.slug === filters.brand)
    result = brand ? result.filter((p) => p.brandId === brand.id) : []
  }

  if (filters.priceRange) {
    const { min, max } = filters.priceRange
    result = result.filter((p) => {
      const price = p.variants[0]?.price ?? 0
      if (min !== undefined && price < min) return false
      if (max !== undefined && price > max) return false
      return true
    })
  }

  if (filters.inStock !== undefined) {
    result = result.filter((p) =>
      p.variants.some((v) =>
        filters.inStock
          ? v.inventory.quantity > 0 || v.inventory.allowBackorder
          : true
      )
    )
  }

  if (filters.search !== undefined) {
    // Goes through the shared module (src/lib/search), so /shop?q=, /search
    // and the header quick search all rank identically. A query with no usable
    // terms returns nothing rather than silently dropping the filter.
    result = searchProducts(result, filters.search, searchContext).items
  }

  if (filters.tags && filters.tags.length > 0) {
    result = result.filter((p) =>
      filters.tags!.some((t) => p.tags.includes(t))
    )
  }

  return result
}

function applySort(items: Product[], sort?: SortOption): Product[] {
  if (!sort) return items

  return [...items].sort((a, b) => {
    let comparison = 0

    switch (sort.field) {
      case "price": {
        const priceA = a.variants[0]?.price ?? 0
        const priceB = b.variants[0]?.price ?? 0
        comparison = priceA - priceB
        break
      }
      case "name":
        comparison = a.name.localeCompare(b.name)
        break
      case "createdAt":
        comparison =
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        break
      default:
        comparison = 0
    }

    return sort.order === "desc" ? -comparison : comparison
  })
}

function paginate<T>(
  items: T[],
  pagination?: PaginationParams
): PaginatedResult<T> {
  const page = pagination?.page ?? 1
  const limit = pagination?.limit ?? 12
  const total = items.length
  const totalPages = Math.ceil(total / limit)
  const offset = (page - 1) * limit
  const paginatedItems = items.slice(offset, offset + limit)

  return {
    items: paginatedItems,
    pagination: {
      total,
      page,
      limit,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
  }
}

export const jsonProductRepository: ProductRepository = {
  async list(filters, sort, pagination) {
    let result = applyFilters(products, filters)
    result = applySort(result, sort)
    return paginate(result, pagination)
  },

  async getBySlug(slug) {
    return products.find((p) => p.slug === slug && p.status === "active") ?? null
  },

  async getById(id) {
    return products.find((p) => p.id === id) ?? null
  },

  async getFeatured(limit = 4) {
    return products
      .filter((p) => p.featured && p.status === "active")
      .slice(0, limit)
  },

  async getByCategory(categorySlug, pagination) {
    const category = data.categories.find((c) => c.slug === categorySlug)
    if (!category) return paginate([], pagination)

    const categoryProducts = products.filter(
      (p) => p.categoryIds.includes(category.id) && p.status === "active"
    )
    return paginate(categoryProducts, pagination)
  },

  async getByBrand(brandSlug, pagination) {
    const brands = (data as { brands?: { id: string; slug: string }[] }).brands ?? []
    const brand = brands.find((b) => b.slug === brandSlug)
    if (!brand) return paginate([], pagination)

    const brandProducts = products.filter(
      (p) => p.brandId === brand.id && p.status === "active"
    )
    return paginate(brandProducts, pagination)
  },

  async search(query, pagination) {
    // Not applyFilters: this path keeps `correctedQuery` so /search can say
    // "no matches for X - showing results for Y".
    const active = products.filter((p) => p.status === "active")
    const { items, correctedQuery } = searchProducts(
      active,
      query,
      searchContext
    )
    const result = paginate(items, pagination)
    return correctedQuery ? { ...result, correctedQuery } : result
  },

  async listAllSlugs() {
    // The demo catalog is one array, so enumeration is trivial here. It is
    // not trivial against an API - see the contract note on the interface.
    return products.filter((p) => p.status === "active").map((p) => p.slug)
  },

  async findVariant(variantId) {
    for (const product of products) {
      const variant = product.variants.find((v) => v.id === variantId)
      if (variant) return { product, variant }
    }
    return null
  },
}
