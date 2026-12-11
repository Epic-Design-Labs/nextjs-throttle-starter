import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { readFileSync } from "node:fs"
import { toSummary } from "@/lib/reviews/types"
import { reviewsCsp } from "@/lib/reviews/csp"
import {
  createReviewProviderFromEnv,
  resetReviewProviderForTests,
} from "@/lib/reviews"
import { createHttpReviewProvider } from "@/lib/reviews/http-provider"
import { isSafeProductId, ReviewLookupError } from "@/lib/reviews/types"
import { StarRating } from "@/components/products/star-rating"
import { aggregateRatingLd } from "@/lib/json-ld"

describe("an aggregate is both numbers or neither", () => {
  it("keeps a real aggregate", () => {
    expect(toSummary(4.5, 128)).toEqual({ rating: 4.5, count: 128 })
  })

  it("treats 0 of 0 as unreviewed, not as a zero-star verdict", () => {
    // Plenty of APIs report "nothing has reviewed this" this way. Turning it
    // into a score is how every product in a catalog ended up rated zero.
    expect(toSummary(0, 0)).toBeNull()
  })

  it("rejects a count with no average, and an average with no count", () => {
    expect(toSummary(undefined, 128)).toBeNull()
    expect(toSummary(4.5, undefined)).toBeNull()
  })

  it("rejects nulls, strings and NaN", () => {
    expect(toSummary(null, null)).toBeNull()
    expect(toSummary("4.5", "128")).toBeNull()
    expect(toSummary(NaN, 10)).toBeNull()
  })

  it("normalizes a provider that does not score out of five", () => {
    // 9.2/10 left alone renders as five filled stars: a bug that looks like
    // a very good product and is never reported.
    expect(toSummary(9.2, 40, 10)).toEqual({ rating: 4.6, count: 40 })
    expect(toSummary(92, 40, 100)).toEqual({ rating: 4.6, count: 40 })
  })

  it("never returns more than five stars", () => {
    expect(toSummary(7, 3)?.rating).toBe(5)
  })
})

describe("the provider is absent unless configured", () => {
  const saved = { ...process.env }
  beforeEach(() => resetReviewProviderForTests())
  afterEach(() => {
    process.env = { ...saved }
    resetReviewProviderForTests()
  })

  it("is null with no key and endpoint", () => {
    delete process.env.REVIEWS_API_KEY
    delete process.env.REVIEWS_ENDPOINT
    expect(createReviewProviderFromEnv()).toBeNull()
  })

  it("is null with only one of the two", () => {
    process.env.REVIEWS_API_KEY = "k"
    delete process.env.REVIEWS_ENDPOINT
    expect(createReviewProviderFromEnv()).toBeNull()
  })

  it("has NO console stand-in in development", () => {
    // Deliberate, and different from the mailer and the newsletter. A fake
    // subscriber prints a line nobody ships; fake review scores render as
    // real stars on real screenshots and real staging sites.
    const prev = process.env.NODE_ENV
    vi.stubEnv("NODE_ENV", "development")
    delete process.env.REVIEWS_API_KEY
    delete process.env.REVIEWS_ENDPOINT
    expect(createReviewProviderFromEnv()).toBeNull()
    vi.stubEnv("NODE_ENV", prev ?? "test")
  })

  it("resolves when both are set", () => {
    process.env.REVIEWS_API_KEY = "k"
    process.env.REVIEWS_ENDPOINT = "https://api.example.com/{productId}"
    expect(createReviewProviderFromEnv()).not.toBeNull()
  })
})

describe("an unreachable provider is not an unreviewed product", () => {
  const config = {
    endpoint: "https://api.example.com/p/{productId}",
    apiKey: "k",
  }

  it("returns null for 404 - the provider has never heard of it", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("", { status: 404 })
    )
    vi.stubGlobal("fetch", fetchMock)
    await expect(createHttpReviewProvider(config).getSummary("p1")).resolves.toBeNull()
  })

  it("THROWS on a 500 rather than reporting no reviews", async () => {
    // The whole point. Collapsing these two turns an outage into "nobody
    // likes this product" on every page of a catalog.
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("", { status: 500 }))
    )
    await expect(
      createHttpReviewProvider(config).getSummary("p1")
    ).rejects.toBeInstanceOf(ReviewLookupError)
  })

  it("THROWS when the network fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")))
    await expect(
      createHttpReviewProvider(config).getSummary("p1")
    ).rejects.toBeInstanceOf(ReviewLookupError)
  })

  it("puts the product id in the URL, escaped", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ average: 4, count: 2 }))
    vi.stubGlobal("fetch", fetchMock)
    // A colon is legal in a real id and still has to be encoded in a path.
    // Ids with a slash or a space never get this far - see the id checks.
    await createHttpReviewProvider(config).getSummary("brand:widget.v2")
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.example.com/p/brand%3Awidget.v2"
    )
  })

  it("reads the fields a provider actually uses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({ stats: { score: 8.4, total: 55 } })
      )
    )
    const provider = createHttpReviewProvider({
      ...config,
      averageField: "stats.score",
      countField: "stats.total",
      max: 10,
    })
    await expect(provider.getSummary("p1")).resolves.toEqual({
      rating: 4.2,
      count: 55,
    })
  })
})

describe("the CSP fragment", () => {
  it("contributes NOTHING when no widget origin is set", () => {
    // A module that is switched off must not widen the policy.
    expect(reviewsCsp({})).toEqual({})
  })

  it("adds the provider's origin to the directives a widget needs", () => {
    const csp = reviewsCsp({ REVIEWS_WIDGET_ORIGIN: "https://widget.example.com" })
    for (const directive of ["script-src", "connect-src", "frame-src"]) {
      expect(csp[directive]).toEqual(["https://widget.example.com"])
    }
  })
})

describe("the demo catalog carries no invented social proof", () => {
  it("has no product with a rating", () => {
    // 14 of 17 products once shipped ratings of 4.3 to 4.9 with review counts
    // in the hundreds, and the product page published them to Google as an
    // aggregateRating. Nothing reviewed them. If this fails because someone
    // added demo ratings back, read the commit that removed them first.
    const raw = readFileSync("src/data/products.json", "utf8")
    expect(raw).not.toMatch(/"rating"/)
    expect(raw).not.toMatch(/"reviewCount"/)
    expect(raw).not.toMatch(/"reviews"/)
  })
})

describe("the storefront draws nothing for an unreviewed product", () => {
  // Called as a plain function: a React component returns an element object
  // or null, and the guard under test is the null. No DOM needed, which is
  // why this fits a node-only suite.
  it("renders nothing when there is no summary", () => {
    expect(StarRating({ summary: undefined })).toBeNull()
  })

  it("renders nothing for a zero count", () => {
    // Reaches here from any backend that reports an empty aggregate as
    // zeroes rather than omitting it.
    expect(StarRating({ summary: { rating: 0, count: 0 } })).toBeNull()
    expect(StarRating({ summary: { rating: 4.8, count: 0 } })).toBeNull()
  })

  it("renders stars when something has actually been reviewed", () => {
    expect(StarRating({ summary: { rating: 4.5, count: 12 } })).not.toBeNull()
  })
})

describe("structured data never invents an aggregateRating", () => {
  // An AggregateRating of 0 is an invalid rich result, and one carrying
  // numbers no review produced is a policy violation Google acts on. The
  // Offer beside it has always refused to publish a price it does not have;
  // this is the same rule, and now the same shape.
  it("omits the key entirely for an unreviewed product", () => {
    expect(aggregateRatingLd(undefined)).toBeUndefined()
    expect(aggregateRatingLd({ rating: 0, count: 0 })).toBeUndefined()
  })

  it("omits it for a count of zero even with a score attached", () => {
    expect(aggregateRatingLd({ rating: 4.8, count: 0 })).toBeUndefined()
  })

  it("JSON.stringify drops the key, rather than writing null", () => {
    const ld = { "@type": "Product", aggregateRating: aggregateRatingLd() }
    expect(JSON.parse(JSON.stringify(ld))).not.toHaveProperty("aggregateRating")
  })

  it("publishes a real aggregate", () => {
    expect(aggregateRatingLd({ rating: 4.5, count: 12 })).toEqual({
      "@type": "AggregateRating",
      ratingValue: 4.5,
      reviewCount: 12,
    })
  })
})

describe("the adapter template does not manufacture zeroes", () => {
  it("maps an aggregate instead of hardcoding one", () => {
    const raw = readFileSync(
      "src/lib/repositories/api-product-repository.template.ts",
      "utf8"
    )
    // Comments stripped first. The doc comment on the mapper QUOTES the line
    // it replaced, and matching that prose is how this check first passed
    // against code that still had the bug.
    const src = raw
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "")

    // `rating: 0, reviewCount: 0` put five empty stars on every product of
    // every store that connected a real backend.
    expect(src).not.toMatch(/rating:\s*0\s*,/)
    expect(src).not.toMatch(/reviewCount:\s*0\s*,/)
    expect(src).toMatch(/reviews:\s*toReviewSummary\(/)
  })
})

describe("a product id reaches an authenticated URL, so it is checked", () => {
  it("accepts the shapes real backends use", () => {
    for (const id of [
      "p1",
      "SKU-1234",
      "9f8e7d6c-5b4a-3210-fedc-ba9876543210",
      "brand:widget.v2",
    ]) {
      expect(isSafeProductId(id)).toBe(true)
    }
  })

  it("rejects traversal", () => {
    // encodeURIComponent escapes `/` but NOT `.`, so a bare `..` survives
    // and /products/../reviews/summary normalizes to a DIFFERENT
    // authenticated endpoint than the one we meant to call.
    for (const id of ["..", "../admin", "a/../b", "..%2fadmin"]) {
      expect(isSafeProductId(id)).toBe(false)
    }
  })

  it("rejects a single dot, which is also a dot segment", () => {
    // `/products/./reviews/summary` normalizes to
    // `/products/reviews/summary`. Checking for ".." alone let this through.
    for (const id of [".", "...", "...."]) {
      expect(isSafeProductId(id)).toBe(false)
    }
  })

  it("still accepts ids that merely CONTAIN a dot", () => {
    for (const id of ["widget.v2", "a.b", ".hidden", "_x", "-y"]) {
      expect(isSafeProductId(id)).toBe(true)
    }
  })

  it("rejects anything that could forge a log line", () => {
    expect(isSafeProductId("a\nFAKE LOG LINE")).toBe(false)
    expect(isSafeProductId("a\r\n[reviews] all good")).toBe(false)
  })

  it("rejects empty and absurdly long ids", () => {
    expect(isSafeProductId("")).toBe(false)
    expect(isSafeProductId("a".repeat(129))).toBe(false)
  })

  it("the provider refuses one rather than calling the upstream", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const provider = createHttpReviewProvider({
      endpoint: "https://api.example.com/p/{productId}/summary",
      apiKey: "k",
    })
    await expect(provider.getSummary("..")).rejects.toBeInstanceOf(
      ReviewLookupError
    )
    // The point: the credentialed request was never made.
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("refuses a $-pattern id outright", async () => {
    // The id check rejects it before the replacement ever runs, which is the
    // stronger guarantee. The function form of String.replace in the
    // provider is belt-and-braces behind it.
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    expect(isSafeProductId("a$&b")).toBe(false)
    await expect(
      createHttpReviewProvider({
        endpoint: "https://api.example.com/p/{productId}/summary",
        apiKey: "k",
      }).getSummary("a$&b")
    ).rejects.toBeInstanceOf(ReviewLookupError)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
