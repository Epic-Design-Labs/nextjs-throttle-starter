import { describe, it, expect } from "vitest"
import {
  buildSearchIndex,
  correctTerms,
  hasUsableQuery,
  rankMatches,
  searchDocs,
  searchProducts,
  searchTerms,
  singularOf,
  termForms,
  type SearchDoc,
} from "@/lib/search"
import { jsonProductRepository } from "@/lib/repositories/json-product-repository"
import data from "@/data/products.json"
import type { Brand, Category, Product } from "@/types"

// Exercised against the demo catalog, so these break if the catalog changes in
// a way that would change real results, not just if the code changes.
const products = data.products as Product[]
const categories = data.categories as Category[]
const brands = ((data as { brands?: Brand[] }).brands ?? []) as Brand[]
const ctx = { categories, brands }

const slugs = (query: string, options = {}) =>
  searchProducts(products, query, ctx, options).items.map((p) => p.slug)

// --- terms ------------------------------------------------------------------

describe("searchTerms", () => {
  it("splits on whitespace and punctuation, dropping stop words", () => {
    expect(searchTerms("wireless headphones")).toEqual([
      "wireless",
      "headphones",
    ])
    expect(searchTerms("coffee and tea")).toEqual(["coffee", "tea"])
    expect(searchTerms("leather, travel | wallet")).toEqual([
      "leather",
      "travel",
      "wallet",
    ])
  })

  it("strips SQL LIKE wildcards", () => {
    // A bare "%" reached a LIKE-backed backend on one project and matched the
    // entire catalog.
    expect(searchTerms("%")).toEqual([])
    expect(searchTerms("wire%less")).toEqual(["wireless"])
    expect(searchTerms("_ _ _")).toEqual([])
    expect(searchTerms("100%\\_")).toEqual(["100"])
  })

  it("returns nothing for a query with no usable terms", () => {
    expect(searchTerms("")).toEqual([])
    expect(searchTerms("   ")).toEqual([])
    expect(searchTerms("!!!")).toEqual([])
    expect(searchTerms("a the of")).toEqual([])
    // One-letter terms match nearly everything, so they are not terms.
    expect(searchTerms("a b c")).toEqual([])
    expect(hasUsableQuery("%")).toBe(false)
    expect(hasUsableQuery("headphones")).toBe(true)
  })

  it("caps the query length and the number of terms", () => {
    expect(searchTerms("one two three four five six")).toHaveLength(4)
    const long = `${"x".repeat(120)} tail`
    // "tail" falls beyond the 100-character cap, so it never becomes a term.
    expect(searchTerms(long)).toEqual(["x".repeat(100)])
  })

  it("de-duplicates repeated terms", () => {
    expect(searchTerms("coffee coffee beans")).toEqual(["coffee", "beans"])
  })

  it("joins model numbers typed with a space or dash", () => {
    expect(searchTerms("s 400")).toEqual(["s400"])
    expect(searchTerms("HE-351")).toEqual(["he351"])
    expect(searchTerms("isx 15")).toEqual(["isx15"])
  })

  it("applies store rewrites before splitting", () => {
    // The documented examples, exercised so the docs cannot drift from the code.
    const rewrites: [RegExp, string][] = [
      [/\b(\d{1,2})[\s-]*(?:oz|ounce)s?\b/g, "$1oz"],
      [/\bpour[\s-]*over\b/g, "pourover"],
    ]
    expect(searchTerms("12 oz", { rewrites })).toEqual(["12oz"])
    expect(searchTerms("12-ounce beans", { rewrites })).toEqual([
      "12oz",
      "beans",
    ])
    expect(searchTerms("pour over coffee", { rewrites })).toEqual([
      "pourover",
      "coffee",
    ])
  })
})

describe("singularOf", () => {
  it("drops a trailing s", () => {
    expect(singularOf("turbos")).toBe("turbo")
    expect(singularOf("headphones")).toBe("headphone")
  })

  it("handles -ies and -(s|x|z|ch|sh)es", () => {
    expect(singularOf("assemblies")).toBe("assembly")
    expect(singularOf("boxes")).toBe("box")
    expect(singularOf("dishes")).toBe("dish")
    expect(singularOf("benches")).toBe("bench")
    expect(singularOf("buzzes")).toBe("buzz")
  })

  it("leaves short words and -ss words alone", () => {
    expect(singularOf("gas")).toBe("gas")
    expect(singularOf("glass")).toBe("glass")
    expect(singularOf("dress")).toBe("dress")
  })
})

describe("termForms", () => {
  it("is the term and its singular", () => {
    expect(termForms("turbos")).toEqual(["turbos", "turbo"])
    expect(termForms("turbo")).toEqual(["turbo"])
  })

  it("uses a store's alias list instead, verbatim", () => {
    const forms = { "4thgen": ["4th gen", "4g"] }
    expect(termForms("4thgen", forms)).toEqual(["4th gen", "4g"])
  })
})

// --- matching against the demo catalog ---------------------------------------

describe("search over the demo catalog", () => {
  it("matches a product by name", () => {
    expect(slugs("beanie")).toEqual(["merino-wool-beanie"])
  })

  it("ANDs terms, in any order, with partial words", () => {
    expect(slugs("wireless headphones")).toEqual([
      "wireless-over-ear-headphones",
    ])
    // Order must not matter.
    expect(slugs("headphones wireless")).toEqual([
      "wireless-over-ear-headphones",
    ])
    // Partial words still match.
    expect(slugs("wire head")).toEqual(["wireless-over-ear-headphones"])
    // AND, not OR: the pillow matches "linen" but not "coffee".
    expect(slugs("linen coffee")).toEqual([])
  })

  it("finds the singular when the shopper types the plural", () => {
    expect(slugs("beanies")).toEqual(["merino-wool-beanie"])
    expect(slugs("wallets")).toEqual(["leather-passport-wallet"])
  })

  it("matches a CATEGORY name a product's own name never says", () => {
    // "Headphones" is a category; the speaker is filed under Speakers.
    const headphones = slugs("headphones")
    expect(headphones).toContain("wireless-over-ear-headphones")
    expect(headphones).not.toContain("portable-bluetooth-speaker")

    // Nothing in this product's name or description says "electronics".
    const electronics = slugs("electronics")
    expect(electronics).toContain("wireless-charging-pad")
  })

  it("matches a BRAND name a product's own name never says", () => {
    const volt = slugs("volt audio")
    expect(volt.length).toBeGreaterThan(0)
    for (const slug of volt) {
      const product = products.find((p) => p.slug === slug)!
      const brand = brands.find((b) => b.id === product.brandId)
      expect(brand?.name).toBe("Volt Audio")
      expect(product.name.toLowerCase()).not.toContain("volt")
    }
  })

  it("matches tags", () => {
    expect(slugs("waterproof")).toEqual(["portable-bluetooth-speaker"])
  })

  it("returns nothing for an unusable query rather than everything", () => {
    // The dangerous failure: an empty filter that lists the whole catalog.
    expect(slugs("%")).toEqual([])
    expect(slugs("")).toEqual([])
    expect(slugs("   ")).toEqual([])
  })

  it("returns nothing for a query that genuinely matches nothing", () => {
    expect(slugs("zzzzqqqq")).toEqual([])
  })
})

// --- SKUs --------------------------------------------------------------------

describe("SKU matching", () => {
  it("finds a product by its exact SKU and ranks it first", () => {
    const result = slugs("WH-BLK-001")
    expect(result[0]).toBe("wireless-over-ear-headphones")
  })

  it("matches a SKU prefix", () => {
    expect(slugs("wh-blk")).toContain("wireless-over-ear-headphones")
  })

  it("does not match a fragment buried inside a SKU", () => {
    // "blk" appears inside several SKUs but starts none of them after the
    // dash-split, so a bare "001" must not drag in every product.
    const all = slugs("001")
    for (const slug of all) {
      const product = products.find((p) => p.slug === slug)!
      const skus = product.variants.map((v) => v.sku.toLowerCase())
      const text = `${product.name} ${product.description} ${product.tags.join(" ")}`.toLowerCase()
      const realSkuHit = skus.some((s) => s === "001" || s.startsWith("001"))
      expect(realSkuHit || text.includes("001")).toBe(true)
    }
  })
})

// --- typo correction ---------------------------------------------------------

describe("typo retry", () => {
  it("corrects a misspelling and reports the corrected query", () => {
    const result = searchProducts(products, "headphnes", ctx)
    expect(result.items.map((p) => p.slug)).toContain(
      "wireless-over-ear-headphones"
    )
    expect(result.correctedQuery).toBe("headphones")
  })

  it("leaves a query that already matches alone", () => {
    const result = searchProducts(products, "headphones", ctx)
    expect(result.correctedQuery).toBeUndefined()
  })

  it("gives up rather than inventing a match", () => {
    const result = searchProducts(products, "zzzzqqqq", ctx)
    expect(result.items).toEqual([])
    expect(result.correctedQuery).toBeUndefined()
  })

  it("can be switched off", () => {
    const result = searchProducts(products, "headphnes", ctx, {
      noCorrection: true,
    })
    expect(result.items).toEqual([])
  })

  it("correctTerms returns null when nothing needs correcting", () => {
    const docs = buildSearchIndex(products, ctx)
    expect(correctTerms(["headphones"], docs)).toBeNull()
  })
})

// --- ranking -----------------------------------------------------------------

function doc(over: Partial<SearchDoc> & { id: string; name: string }): SearchDoc {
  const name = over.name.toLowerCase()
  return {
    title: name.split("|")[0],
    categories: [],
    brand: "",
    text: name,
    skus: [],
    skuKeys: [],
    ...over,
    name,
  }
}

describe("ranking", () => {
  it("puts the whole phrase in the name first", () => {
    const docs = [
      doc({ id: "split", name: "Wireless Charging Pad for Headphones" }),
      doc({ id: "phrase", name: "Wireless Headphones" }),
    ]
    const ranked = rankMatches(docs, ["wireless", "headphones"])
    expect(ranked[0].id).toBe("phrase")
  })

  it("ranks a term in the title above one after a pipe", () => {
    const docs = [
      doc({ id: "tagline", name: "Desk Lamp | Wireless Charging Base" }),
      doc({ id: "title", name: "Wireless Charging Pad" }),
    ]
    const ranked = rankMatches(docs, ["wireless"])
    expect(ranked[0].id).toBe("title")
  })

  it("ranks a whole word above a prefix", () => {
    const docs = [
      doc({ id: "prefix", name: "Turbonator Kit" }),
      doc({ id: "whole", name: "Turbo Kit" }),
    ]
    const ranked = rankMatches(docs, ["turbo"])
    expect(ranked[0].id).toBe("whole")
  })

  it("breaks a tie by position in the title", () => {
    const docs = [
      doc({ id: "late", name: "Downpipe Kit for Turbo" }),
      doc({ id: "early", name: "Turbo Downpipe Kit" }),
    ]
    const ranked = rankMatches(docs, ["turbo"])
    expect(ranked[0].id).toBe("early")
  })

  it("credits a category hit", () => {
    const docs = [
      doc({ id: "plain", name: "Charging Pad" }),
      doc({
        id: "categorised",
        name: "Charging Pad",
        categories: ["wireless accessories"],
        text: "charging pad wireless accessories",
      }),
    ]
    const ranked = rankMatches(docs, ["wireless"])
    expect(ranked[0].id).toBe("categorised")
  })

  it("uses searchWeight only to break ties, never to beat relevance", () => {
    const weighted = [
      doc({ id: "weighted", name: "Coffee Grinder", weight: 1 }),
      doc({ id: "unweighted", name: "Coffee Grinder" }),
    ]
    // Equal relevance: weight decides.
    expect(rankMatches(weighted, ["coffee"])[0].id).toBe("weighted")

    const mixed = [
      doc({ id: "weighted-weak", name: "Grinder for Coffee Lovers", weight: 1 }),
      doc({ id: "unweighted-strong", name: "Coffee Grinder" }),
    ]
    // Different relevance: the stronger match wins despite having no weight.
    expect(rankMatches(mixed, ["coffee", "grinder"])[0].id).toBe(
      "unweighted-strong"
    )
  })

  it("prefers matches at the start of a word over buried substrings", () => {
    const docs = [
      doc({ id: "buried", name: "That Thing", text: "that thing" }),
      doc({ id: "aligned", name: "Hat Rack", text: "hat rack" }),
    ]
    const ranked = rankMatches(docs, ["hat"])
    expect(ranked.map((d) => d.id)).toEqual(["aligned"])
  })
})

// --- the repository uses it --------------------------------------------------

describe("jsonProductRepository.search", () => {
  it("goes through the shared module, including category matching", async () => {
    const result = await jsonProductRepository.search("headphones", {
      page: 1,
      limit: 10,
    })
    expect(result.items.map((p) => p.slug)).toContain(
      "wireless-over-ear-headphones"
    )
  })

  it("surfaces correctedQuery for a typo", async () => {
    const result = await jsonProductRepository.search("headphnes", {
      page: 1,
      limit: 10,
    })
    expect(result.correctedQuery).toBe("headphones")
    expect(result.items.length).toBeGreaterThan(0)
  })

  it("returns nothing - not the catalog - for an unusable query", async () => {
    const result = await jsonProductRepository.search("%", { page: 1, limit: 50 })
    expect(result.items).toEqual([])
    expect(result.pagination.total).toBe(0)
  })

  it("filters a listing the same way via list({ search })", async () => {
    const result = await jsonProductRepository.list({ search: "coffee" }, undefined, {
      page: 1,
      limit: 50,
    })
    const got = result.items.map((p) => p.slug)
    expect(got).toContain("ceramic-pour-over")
    expect(got).toContain("single-origin-coffee-beans")
    expect(got).not.toContain("merino-wool-beanie")
  })

  it("list({ search: '%' }) returns nothing rather than dropping the filter", async () => {
    const result = await jsonProductRepository.list({ search: "%" }, undefined, {
      page: 1,
      limit: 50,
    })
    expect(result.items).toEqual([])
  })
})

// --- index -------------------------------------------------------------------

describe("buildSearchIndex", () => {
  it("indexes categories, brand and SKUs", () => {
    const docs = buildSearchIndex(products, ctx)
    const headphones = docs.find((d) => d.id === "prod-1")!
    expect(headphones.categories).toContain("headphones")
    expect(headphones.categories).toContain("electronics")
    expect(headphones.brand).toBe("volt audio")
    expect(headphones.skus).toContain("wh-blk-001")
  })

  it("works with no categories or brands supplied", () => {
    const docs = buildSearchIndex(products)
    expect(docs).toHaveLength(products.length)
    expect(searchDocs(docs, "beanie").docs).toHaveLength(1)
  })
})
