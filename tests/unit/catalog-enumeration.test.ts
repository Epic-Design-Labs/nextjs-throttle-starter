import { describe, it, expect, vi, afterEach } from "vitest"
import { jsonProductRepository } from "@/lib/repositories/json-product-repository"
import data from "@/data/products.json"
import type { PaginatedResult, Product, ProductRepository } from "@/types"

// Enumeration is not pagination. Asking `list()` for a huge limit works
// against a file-backed catalog and silently truncates against a real API,
// which caps the page size and returns page 1 with a 200. The sitemap then
// holds a fraction of the catalog and nothing errors.

const products = data.products as Product[]
const activeSlugs = products
  .filter((p) => p.status === "active")
  .map((p) => p.slug)

afterEach(() => {
  vi.restoreAllMocks()
})

describe("jsonProductRepository.listAllSlugs", () => {
  it("returns every active product slug", async () => {
    const slugs = await jsonProductRepository.listAllSlugs()
    expect(slugs).toHaveLength(activeSlugs.length)
    expect([...slugs].sort()).toEqual([...activeSlugs].sort())
  })

  it("excludes products that are not active", async () => {
    const slugs = await jsonProductRepository.listAllSlugs()
    const inactive = products.filter((p) => p.status !== "active")
    for (const product of inactive) {
      expect(slugs).not.toContain(product.slug)
    }
  })
})

/**
 * A repository that behaves like a real API: whatever limit you ask for, it
 * never returns more than PAGE_CAP rows, and it reports `hasNext` honestly.
 * This is the shape that made `list({ limit: 10_000 })` wrong.
 */
const PAGE_CAP = 3

function cappedRepository(all: string[]): Pick<ProductRepository, "list" | "listAllSlugs"> {
  const list: ProductRepository["list"] = async (_filters, _sort, pagination) => {
    const page = pagination?.page ?? 1
    // The cap is the point: the caller's limit is not honoured.
    const limit = Math.min(pagination?.limit ?? PAGE_CAP, PAGE_CAP)
    const start = (page - 1) * limit
    const slice = all.slice(start, start + limit)
    return {
      items: slice.map((slug) => ({ slug }) as Product),
      pagination: {
        total: all.length,
        page,
        limit,
        totalPages: Math.ceil(all.length / limit),
        hasNext: start + limit < all.length,
        hasPrev: page > 1,
      },
    } satisfies PaginatedResult<Product>
  }

  return {
    list,
    // The template's implementation, in miniature: walk every page.
    async listAllSlugs() {
      const slugs: string[] = []
      for (let page = 1; page <= 500; page++) {
        const result = await list(undefined, undefined, { page, limit: 200 })
        for (const p of result.items) slugs.push(p.slug)
        if (!result.pagination.hasNext || result.items.length === 0) break
      }
      return slugs
    },
  }
}

describe("a repository whose list() caps the page size", () => {
  const all = Array.from({ length: 10 }, (_, i) => `product-${i + 1}`)

  it("truncates when asked for everything in one call - the bug", async () => {
    const repo = cappedRepository(all)
    const result = await repo.list(undefined, undefined, { page: 1, limit: 10_000 })
    // Ten products exist; one "give me 10,000" call returns three, with a 200
    // and no error anywhere. This is what the sitemap used to do.
    expect(result.items).toHaveLength(PAGE_CAP)
    expect(result.items.length).toBeLessThan(all.length)
  })

  it("still enumerates completely through listAllSlugs - the fix", async () => {
    const repo = cappedRepository(all)
    const slugs = await repo.listAllSlugs()
    expect(slugs).toEqual(all)
    expect(slugs).toHaveLength(all.length)
  })

  it("stops instead of looping forever on an empty page", async () => {
    const repo = cappedRepository([])
    expect(await repo.listAllSlugs()).toEqual([])
  })
})

describe("the sitemap uses enumeration, not a large limit", () => {
  it("calls listAllSlugs and never asks list() for a huge page", async () => {
    const listAll = vi
      .spyOn(jsonProductRepository, "listAllSlugs")
      .mockResolvedValue(["a", "b"])
    const list = vi.spyOn(jsonProductRepository, "list")

    const { default: sitemap } = await import("@/app/sitemap")
    const entries = await sitemap()

    expect(listAll).toHaveBeenCalled()
    for (const call of list.mock.calls) {
      const limit = call[2]?.limit ?? 0
      expect(limit).toBeLessThan(1000)
    }
    expect(entries.some((e) => e.url.endsWith("/a"))).toBe(true)
    expect(entries.some((e) => e.url.endsWith("/b"))).toBe(true)
  })
})
