import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

/**
 * The adapter template, driven by a stub backend that behaves like a real PIM.
 *
 * Every visibility bug this repo has shipped lived in the gap between the
 * demo JSON repository, which filters on status, and this template, which
 * talks to an API that does not. The demo data could not reproduce any of
 * them. So these tests do not use the demo repository at all: they stand up a
 * fake catalog API that returns drafts, archived rows and unpriced items the
 * way a real one does, and assert on what the adapter hands back.
 */

const ENDPOINT = "https://pim.example.test"

interface StubProduct {
  id: string
  slug: string
  name: string
  status?: string
  price?: string | null
}

let served: StubProduct[] = []
let requests: string[] = []
/** When false, the stub ignores ?status= the way an API without it would. */
let honoursStatusParam = true

function apiRow(p: StubProduct) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: "",
    status: p.status ?? "active",
    priceFinal: p.price === undefined ? "10.00" : p.price,
    currency: "USD",
    images: [],
    categoryIds: [],
    brandId: "b1",
    sku: p.id,
    inventory: 5,
  }
}

beforeEach(() => {
  vi.resetModules()
  requests = []
  served = []
  honoursStatusParam = true

  vi.stubEnv("CATALOG_API_URL", ENDPOINT)
  vi.stubEnv("CATALOG_API_KEY", "test-key")

  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    requests.push(url.pathname + url.search)

    const match = url.pathname.match(/^\/products\/(.+)$/)
    if (match) {
      const found = served.find((p) => p.slug === decodeURIComponent(match[1]))
      if (!found) {
        return new Response("not found", { status: 404 })
      }
      return Response.json(apiRow(found))
    }

    if (url.pathname === "/products") {
      let items = served
      const wanted = url.searchParams.get("status")
      if (wanted && honoursStatusParam) {
        items = items.filter((p) => (p.status ?? "active") === wanted)
      }
      const brand = url.searchParams.get("brand")
      if (brand) items = items.filter(() => true)

      const page = Number(url.searchParams.get("page") ?? 1)
      const limit = Number(url.searchParams.get("limit") ?? 24)
      const start = (page - 1) * limit
      const slice = items.slice(start, start + limit)

      return Response.json({
        items: slice.map(apiRow),
        total: items.length,
      })
    }

    return new Response("unexpected", { status: 500 })
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function repo() {
  const mod = await import("@/lib/repositories/api-product-repository.template")
  return mod.apiProductRepository
}

describe("list() against a backend that returns everything", () => {
  beforeEach(() => {
    // The shape that matters: the API ignores `status` entirely, which is
    // indistinguishable from honouring it unless you check what came back.
    honoursStatusParam = false
    served = [
      { id: "1", slug: "live-one", name: "Live", status: "active" },
      { id: "2", slug: "secret", name: "Unreleased", status: "draft" },
      { id: "3", slug: "gone", name: "Withdrawn", status: "archived" },
    ]
  })

  it("does not pass drafts or archived rows through", async () => {
    const { items } = await (await repo()).list()
    expect(items.map((p) => p.slug)).toEqual(["live-one"])
  })

  it("keeps them out of category listings", async () => {
    const { items } = await (await repo()).getByCategory("any", { page: 1, limit: 50 })
    expect(items.map((p) => p.slug)).toEqual(["live-one"])
  })

  it("keeps them out of brand listings", async () => {
    const { items } = await (await repo()).getByBrand("any", { page: 1, limit: 50 })
    expect(items.map((p) => p.slug)).toEqual(["live-one"])
  })

  it("keeps them out of the sitemap", async () => {
    expect(await (await repo()).listAllSlugs()).toEqual(["live-one"])
  })
})

describe("list() asks the backend to filter, as well", () => {
  beforeEach(() => {
    served = [
      { id: "1", slug: "live-one", name: "Live", status: "active" },
      { id: "2", slug: "secret", name: "Unreleased", status: "draft" },
    ]
  })

  it("sends status=active so the work happens at the backend", async () => {
    await (await repo()).list()
    expect(requests[0]).toContain("status=active")
  })

  it("returns only published products when the backend honours it", async () => {
    const { items } = await (await repo()).list()
    expect(items.map((p) => p.slug)).toEqual(["live-one"])
  })
})

describe("filters actually reach the backend", () => {
  beforeEach(() => {
    served = [{ id: "1", slug: "a", name: "A" }]
  })

  it("sends the brand, which it used to drop silently", async () => {
    // getByBrand passed { brand } to list(), which never mapped it to a query
    // parameter. The call succeeded and returned an unfiltered page of the
    // whole catalog, which looks exactly like a brand with a lot of products.
    await (await repo()).getByBrand("volt-audio", { page: 1, limit: 24 })
    expect(requests[0]).toContain("brand=volt-audio")
  })

  it("sends the category", async () => {
    await (await repo()).getByCategory("electronics", { page: 1, limit: 24 })
    expect(requests[0]).toContain("category=electronics")
  })

  it("sends search, stock, tags and price bounds", async () => {
    await (await repo()).list({
      search: "lamp",
      inStock: true,
      tags: ["new", "sale"],
      priceRange: { min: 1000, max: 5000 },
    })
    const sent = requests[0]
    expect(sent).toContain("q=lamp")
    expect(sent).toContain("in_stock=true")
    expect(sent).toContain("tags=new%2Csale")
    expect(sent).toContain("price_min=1000")
    expect(sent).toContain("price_max=5000")
  })
})

describe("products the template itself marks unpublished", () => {
  beforeEach(() => {
    // toProduct downgrades an unpriceable item to draft. No backend status
    // filter can catch these, because they are active until after mapping.
    served = [
      { id: "1", slug: "priced", name: "Priced", price: "19.99" },
      { id: "2", slug: "no-price", name: "Quote only", price: null },
    ]
  })

  it("drops them from listings rather than showing a $0 product", async () => {
    const { items } = await (await repo()).list()
    expect(items.map((p) => p.slug)).toEqual(["priced"])
  })

  it("drops them from the sitemap", async () => {
    expect(await (await repo()).listAllSlugs()).toEqual(["priced"])
  })

  it("refuses them by slug too", async () => {
    expect(await (await repo()).getBySlug("no-price")).toBeNull()
  })
})

describe("getBySlug", () => {
  beforeEach(() => {
    served = [
      { id: "1", slug: "live-one", name: "Live", status: "active" },
      { id: "2", slug: "secret", name: "Unreleased", status: "draft" },
      { id: "3", slug: "gone", name: "Withdrawn", status: "archived" },
    ]
  })

  it("returns a published product", async () => {
    expect((await (await repo()).getBySlug("live-one"))?.slug).toBe("live-one")
  })

  it.each(["secret", "gone"])("returns null for %s", async (slug) => {
    expect(await (await repo()).getBySlug(slug)).toBeNull()
  })

  it("returns null for a slug the backend does not know", async () => {
    expect(await (await repo()).getBySlug("never-existed")).toBeNull()
  })
})

describe("listAllSlugs walks every page", () => {
  it("does not stop at a page that filters down to nothing", async () => {
    // 200 drafts, then a published product. The walk used to break on an
    // empty `items`, which after filtering would truncate the sitemap at
    // page 1 and log nothing.
    served = [
      ...Array.from({ length: 200 }, (_, i) => ({
        id: `d${i}`,
        slug: `draft-${i}`,
        name: "Draft",
        status: "draft",
      })),
      { id: "live", slug: "the-only-live-one", name: "Live", status: "active" },
    ]
    honoursStatusParam = false

    expect(await (await repo()).listAllSlugs()).toEqual(["the-only-live-one"])
  })
})

describe("mapping the backend's status names", () => {
  async function statusOf(raw: string | undefined) {
    served = [{ id: "1", slug: "x", name: "X", status: raw }]
    honoursStatusParam = false
    const { items } = await (await repo()).list()
    return items.length === 1 ? items[0].status : "hidden"
  }

  it.each(["active", "published", "visible", "live", "ACTIVE", "Published"])(
    "treats %s as published",
    async (raw) => {
      expect(await statusOf(raw)).toBe("active")
    }
  )

  it("treats a missing status as published, for a backend with no drafts", async () => {
    expect(await statusOf(undefined)).toBe("active")
  })

  it.each(["draft", "archived", "deleted", "discontinued"])(
    "hides %s",
    async (raw) => {
      expect(await statusOf(raw)).toBe("hidden")
    }
  )

  it.each(["scheduled", "pending_review", "hidden", "whatever"])(
    "hides %s, a name the mapping has not been taught",
    async (raw) => {
      // An unrecognised state must not default to published. Someone decides
      // what it means and adds it; until then it stays off the storefront.
      expect(await statusOf(raw)).toBe("hidden")
    }
  )
})
