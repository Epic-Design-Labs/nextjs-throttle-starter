import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { toCents } from "@/lib/repositories/api-product-repository.template"

// The template's job is to make the right thing the default thing. A previous
// build had fetchWithRetry sitting in the repo, tested, while the new adapter
// hand-rolled a bare fetch with no retry - the helper was present, correct and
// invisible. These lock the parts of "the documented path" that can rot
// silently: the wiring, and the money parsing it ships with.

const source = readFileSync(
  "src/lib/repositories/api-product-repository.template.ts",
  "utf8"
)

describe("adapter template wiring", () => {
  it("routes its fetches through fetchWithRetry, not bare fetch", () => {
    expect(source).toContain("fetchWithRetry(")
    expect(source).toContain('from "@/lib/http/fetch-with-retry"')
    // No bare `fetch(` call outside the helper import.
    expect(/[^a-zA-Z]fetch\(/.test(source.replace(/fetchWithRetry\(/g, ""))).toBe(
      false
    )
  })

  it("reads per-adapter retry tuning from the environment", () => {
    expect(source).toContain("fetchRetryOptionsFromEnv(")
  })

  it("tags its Data Cache entries so a webhook can purge them", () => {
    expect(source).toContain("CATALOG_CACHE_TAG")
    expect(source).toContain("tags: [CATALOG_CACHE_TAG]")
  })

  it("dedupes within a render with React cache()", () => {
    expect(source).toContain('from "react"')
    expect(source).toContain("cache(")
  })
})

describe("unpriced items fail closed", () => {
  it("downgrades an unpriceable product to draft rather than selling it for $0", () => {
    // The model has no `unpriced` state yet (backlog A4), and `price` must hold
    // a number. Marking the product non-active is what stops the server cart
    // route accepting it, so this mapping is the guard, not a nicety.
    //
    // The price check gates the whole expression: whatever the backend says
    // about an unpriceable item, it does not become active. What it does say
    // is honoured through toStatus for everything else. The behaviour behind
    // both halves is exercised against a stub backend in
    // tests/unit/adapter-visibility.test.ts.
    expect(source).toContain('status: priced ? toStatus(api.status) : "draft"')
  })

  it("maps the backend's own status instead of inventing one", () => {
    // Deriving status from the price alone published every priced draft the
    // backend handed over, and nothing downstream could tell.
    expect(source).toContain("function toStatus(")
    expect(source).toMatch(/status\?: string/)
  })

  it("asks the backend for published products only", () => {
    expect(source).toContain('query.set("status", "active")')
  })

  it("filters what comes back, since the query parameter may be ignored", () => {
    expect(source).toContain('.filter((product) => product.status === "active")')
  })

  it("rejects input that is not slug-shaped before it reaches a URL", () => {
    expect(source).toContain("isSlugLike(")
    expect(source).toContain("if (!isSlugLike(slug)) return null")
  })
})

describe("toCents", () => {
  it("parses a decimal string exactly", () => {
    // parseFloat("66.34") * 100 is 6633.999999999999.
    expect(toCents("66.34")).toBe(6634)
    expect(toCents("0.01")).toBe(1)
    expect(toCents("1234.5")).toBe(123450)
  })

  it("handles integers and numbers", () => {
    expect(toCents("10")).toBe(1000)
    expect(toCents(10)).toBe(1000)
    expect(toCents(66.34)).toBe(6634)
  })

  it("returns null for absence rather than 0", () => {
    // The caller turns null into an unpriced state. Returning 0 here is how a
    // storefront ends up advertising a free product.
    expect(toCents(null)).toBeNull()
    expect(toCents(undefined)).toBeNull()
    expect(toCents("")).toBeNull()
  })

  it("returns null for junk instead of guessing", () => {
    expect(toCents("call for pricing")).toBeNull()
    expect(toCents("12.34.56")).toBeNull()
    expect(toCents(Number.NaN)).toBeNull()
  })

  it("truncates beyond two decimal places rather than rounding up a charge", () => {
    expect(toCents("1.999")).toBe(199)
  })
})
