import { describe, it, expect } from "vitest"
import { readFileSync, readdirSync } from "node:fs"
import matter from "gray-matter"
import { siteConfig } from "@/lib/config"

/**
 * Source with comments removed.
 *
 * Every grep over source in this file goes through it. A comment that
 * EXPLAINS a removed claim contains the claim, so a plain substring search
 * matches the explanation and passes against code that still has the bug.
 * That has now happened three times in this repository; it is not a trap
 * worth stepping in a fourth.
 */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
}

/**
 * A store may only tell a shopper things its owner has actually agreed to.
 *
 * The starter shipped a 30-day returns promise on every product page, and an
 * FAQ that invented delivery estimates, a cancellation window, a list of
 * accepted card brands, a support address and a phone number. Every fork
 * inherited all of it. These are the guards that keep it gone.
 */

describe("the return window is configured, never assumed", () => {
  it("ships disabled, so an untouched fork promises nothing", () => {
    expect(siteConfig.returnWindowDays).toBe(0)
  })

  it("is checked for disabled-ness, not compared numerically", () => {
    // `days >= 0` is true at 0 and turns a disabled setting into
    // "0-day returns" on every product page - the same shape as the
    // free-shipping threshold bug.
    const src = code("src/components/products/trust-signals.tsx")
    expect(src).toMatch(/returnWindowDays > 0/)
  })

  it("states no window in hardcoded prose", () => {
    const src = code("src/components/products/trust-signals.tsx")
    expect(src).not.toMatch(/30-day/)
    expect(src).not.toMatch(/hassle-free/)
    expect(src).toMatch(/t\("product\.returnWindow"/)
  })
})

describe("no invented claim survives in the message catalogues", () => {
  // A string nothing renders is still a claim a fork will reach for. The
  // 30-day returns promise sat unused in both catalogues since the initial
  // commit, under `product`, not `common` - which is how a first attempt at
  // deleting it silently removed nothing at all.
  const catalogues = ["en", "es"].map((l) =>
    readFileSync(`messages/${l}.json`, "utf8")
  )

  it("carries no fixed return window", () => {
    for (const raw of catalogues) {
      expect(raw).not.toMatch(/hassleReturns/)
      expect(raw).not.toMatch(/30-day/)
      expect(raw).not.toMatch(/30 días/)
    }
  })

  it("states the window as a placeholder, so it comes from config", () => {
    for (const raw of catalogues) {
      expect(JSON.parse(raw).product.returnWindow).toMatch(/\{days\}/)
    }
  })
})

describe("the FAQ is content, and it ships unpublished", () => {
  const dir = "content/faq"
  const files = readdirSync(dir).filter((f) => f.endsWith(".md"))

  it("exists as a collection", () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it("has every entry drafted", () => {
    // Parsed, not substring-matched: an answer's own body may quote
    // `draft: true` in its placeholder note.
    for (const file of files) {
      const { data } = matter(readFileSync(`${dir}/${file}`, "utf8"))
      expect(data.draft, `${file} is published`).toBe(true)
      expect(data.question, `${file} has no question`).toBeTruthy()
    }
  })

  it("carries no invented contact details", () => {
    // The old answer published support@store.com and (555) 123-4567. The
    // phone number is fictional; the domain belongs to somebody.
    const all = files.map((f) => readFileSync(`${dir}/${f}`, "utf8")).join("\n")
    expect(all).not.toMatch(/support@store\.com/)
    expect(all).not.toMatch(/\(\d{3}\)\s*\d{3}-\d{4}/)
  })

  it("does not advertise a feature the starter cannot deliver", () => {
    // The gift-card answer offered four denominations that never expire.
    // There is no gift card anywhere in this codebase.
    const all = files.map((f) => readFileSync(`${dir}/${f}`, "utf8")).join("\n")
    expect(all).not.toMatch(/gift card/i)
  })
})

describe("nothing links to a route that 404s", () => {
  it("the FAQ page 404s rather than rendering an empty accordion", () => {
    const src = code("src/app/[locale]/(store)/faq/page.tsx")
    // Twice: generateMetadata runs before the response commits, which is the
    // only place early enough to avoid a soft 404.
    expect(src.match(/entries\.length === 0\) notFound\(\)/g)?.length).toBe(2)
  })

  it("the footer drops the FAQ link when nothing is published", () => {
    const src = code("src/components/layout/footer.tsx")
    expect(src).toMatch(/faqEntries\.length > 0/)
  })

  it("the XML sitemap lists /faq only when something is published", () => {
    const src = code("src/app/sitemap.ts")
    expect(src).toMatch(/faqEntries\.length > 0/)
    // A hardcoded entry would advertise a URL that 404s.
    expect(src).not.toMatch(/\{\s*path:\s*"\/faq"/)
  })

  it("the HTML sitemap reads real policies instead of a hardcoded four", () => {
    const src = code("src/app/[locale]/(store)/sitemap/page.tsx")
    // All four policies ship as drafts. The footer learned this in #25; this
    // page was still listing them.
    expect(src).not.toMatch(/href:\s*"\/policies\/shipping"/)
    expect(src).toMatch(/policyRepository\.list\(/)
  })
})
