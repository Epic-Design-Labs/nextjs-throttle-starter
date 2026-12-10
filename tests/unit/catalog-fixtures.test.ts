import { describe, it, expect } from "vitest"
import { jsonProductRepository as repo } from "@/lib/repositories/json-product-repository"
import { isUnpriced } from "@/lib/pricing"
import data from "@/data/products.json"
import type { Product } from "@/types"

/**
 * The demo catalog carries deliberately awkward rows. Before them every
 * product was active and priced, so a whole class of bug could not fail a
 * test here - which is exactly how unpublished products became reachable when
 * the product page moved to on-demand rendering. The demo data could not
 * catch it.
 *
 * These are load-bearing. Deleting one silently removes the coverage, so the
 * first test asserts they still exist.
 */
const DRAFT = "unreleased-studio-monitor"
const ARCHIVED = "discontinued-desk-mat"
const UNPRICED = "made-to-order-shelving"

const products = data.products as Product[]
const bySlug = (slug: string) => products.find((p) => p.slug === slug)

describe("the fixtures themselves", () => {
  it("still exist, with the statuses the other tests rely on", () => {
    expect(bySlug(DRAFT)?.status).toBe("draft")
    expect(bySlug(ARCHIVED)?.status).toBe("archived")
    expect(bySlug(UNPRICED)?.status).toBe("active")
  })

  it("still covers an active product with no price", () => {
    const variant = bySlug(UNPRICED)?.variants[0]
    expect(variant).toBeDefined()
    expect(isUnpriced(variant)).toBe(true)
  })

  it("keeps at least one unpublished product in the catalog", () => {
    const unpublished = products.filter((p) => p.status !== "active")
    expect(unpublished.length).toBeGreaterThan(0)
  })
})

describe("unpublished products stay off every public surface", () => {
  it.each([DRAFT, ARCHIVED])("getBySlug returns null for %s", async (slug) => {
    expect(await repo.getBySlug(slug)).toBeNull()
  })

  it.each([DRAFT, ARCHIVED])("listAllSlugs omits %s", async (slug) => {
    expect(await repo.listAllSlugs()).not.toContain(slug)
  })

  it("list() omits them", async () => {
    const { items } = await repo.list(undefined, undefined, { page: 1, limit: 200 })
    const slugs = items.map((p) => p.slug)
    expect(slugs).not.toContain(DRAFT)
    expect(slugs).not.toContain(ARCHIVED)
  })

  it("category listings omit them", async () => {
    // The draft sits in electronics/speakers, the archived one in home-kitchen,
    // so both would show up in a listing that ignored status.
    for (const category of ["electronics", "speakers", "home-kitchen"]) {
      const { items } = await repo.getByCategory(category, { page: 1, limit: 200 })
      const slugs = items.map((p) => p.slug)
      expect(slugs).not.toContain(DRAFT)
      expect(slugs).not.toContain(ARCHIVED)
    }
  })

  it("brand listings omit them", async () => {
    for (const brand of ["volt-audio", "luma-home"]) {
      const { items } = await repo.getByBrand(brand, { page: 1, limit: 200 })
      const slugs = items.map((p) => p.slug)
      expect(slugs).not.toContain(DRAFT)
      expect(slugs).not.toContain(ARCHIVED)
    }
  })

  it("search does not surface them", async () => {
    for (const query of ["studio monitor", "desk mat", "unreleased", "discontinued"]) {
      const { items } = await repo.search(query, { page: 1, limit: 50 })
      const slugs = items.map((p) => p.slug)
      expect(slugs).not.toContain(DRAFT)
      expect(slugs).not.toContain(ARCHIVED)
    }
  })

  it("featured products never include them", async () => {
    const featured = await repo.getFeatured(50)
    const slugs = featured.map((p) => p.slug)
    expect(slugs).not.toContain(DRAFT)
    expect(slugs).not.toContain(ARCHIVED)
  })
})

describe("a published product with no price is browsable, not buyable", () => {
  it("is returned by getBySlug", async () => {
    const product = await repo.getBySlug(UNPRICED)
    expect(product).not.toBeNull()
    expect(product!.slug).toBe(UNPRICED)
  })

  it("appears in its category listing", async () => {
    const { items } = await repo.getByCategory("home-kitchen", { page: 1, limit: 200 })
    expect(items.map((p) => p.slug)).toContain(UNPRICED)
  })

  it("is in the sitemap's slug list", async () => {
    expect(await repo.listAllSlugs()).toContain(UNPRICED)
  })

  it("is refused at checkout rather than priced at zero", async () => {
    const { repriceLine } = await import("@/lib/checkout/reprice")
    const variantId = bySlug(UNPRICED)!.variants[0].id

    // Zero would be a free order; the line has to be rejected outright.
    await expect(
      repriceLine({ variantId, quantity: 1 })
    ).rejects.toMatchObject({ code: "unpriced_variant" })
  })
})
