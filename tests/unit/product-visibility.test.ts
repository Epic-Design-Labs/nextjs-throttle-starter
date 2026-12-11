import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import type { Product } from "@/types"

// While products were prerendered, generateStaticParams filtered on
// status === "active" and dynamicParams = false made that list the gate: a
// draft product had no page because it had no param. Rendering on demand
// removed the gate. These tests are the gate's replacement.

const getBySlug = vi.fn()
const categoryGetBySlug = vi.fn().mockResolvedValue(null)
const brandGetBySlug = vi.fn().mockResolvedValue(null)

vi.mock("@/lib/repositories", () => ({
  productRepository: {
    getBySlug: (slug: string) => getBySlug(slug),
    getByCategory: vi.fn(),
    getByBrand: vi.fn(),
  },
  categoryRepository: {
    getBySlug: (slug: string) => categoryGetBySlug(slug),
    getById: vi.fn(),
    getAncestors: vi.fn(),
    list: vi.fn(),
  },
  brandRepository: {
    getBySlug: (slug: string) => brandGetBySlug(slug),
    getById: vi.fn(),
    list: vi.fn(),
  },
}))

function product(status: Product["status"]): Product {
  return {
    id: "p1",
    slug: "secret-product",
    name: "Unreleased Thing",
    description: "",
    status,
    categoryIds: [],
    brandId: "b1",
    images: [],
    variants: [],
    tags: [],
  } as unknown as Product
}

beforeEach(() => {
  vi.resetModules()
  getBySlug.mockReset()
  categoryGetBySlug.mockResolvedValue(null)
  brandGetBySlug.mockResolvedValue(null)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("resolveProduct visibility", () => {
  it("returns an active product", async () => {
    getBySlug.mockResolvedValue(product("active"))
    const { resolveProduct } = await import("@/app/[locale]/(store)/[slug]/listing")
    expect(await resolveProduct("secret-product")).not.toBeNull()
  })

  it.each(["draft", "archived"] as const)(
    "hides a %s product even when the repository hands one back",
    async (status) => {
      // The demo repository filters in getBySlug; the adapter template does
      // not, and marks unpriced items "draft" itself. The page must not rely
      // on which repository it was given.
      getBySlug.mockResolvedValue(product(status))
      const { resolveProduct } = await import("@/app/[locale]/(store)/[slug]/listing")
      expect(await resolveProduct("secret-product")).toBeNull()
    }
  )

  it("returns null when there is no product at all", async () => {
    getBySlug.mockResolvedValue(null)
    const { resolveProduct } = await import("@/app/[locale]/(store)/[slug]/listing")
    expect(await resolveProduct("nope")).toBeNull()
  })

  it("does not reach the product repository for a category slug", async () => {
    categoryGetBySlug.mockResolvedValue({ id: "c1", slug: "electronics" })
    const { resolveProduct } = await import("@/app/[locale]/(store)/[slug]/listing")
    expect(await resolveProduct("electronics")).toBeNull()
    expect(getBySlug).not.toHaveBeenCalled()
  })
})

describe("the demo repository's own guarantee", () => {
  it("getBySlug returns only active products", async () => {
    vi.doUnmock("@/lib/repositories")
    vi.resetModules()
    const { jsonProductRepository } = await import(
      "@/lib/repositories/json-product-repository"
    )
    const data = (await import("@/data/products.json")).default as {
      products: Product[]
    }

    for (const p of data.products) {
      const found = await jsonProductRepository.getBySlug(p.slug)
      if (p.status === "active") expect(found).not.toBeNull()
      else expect(found).toBeNull()
    }
  })
})
