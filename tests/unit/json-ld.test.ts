import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { serializeJsonLd } from "@/lib/json-ld"

// JSON.stringify escapes nothing an HTML parser cares about, so catalog or CMS
// text containing `</script>` closed the tag and everything after it was parsed
// as markup. With a live PIM that text is edited outside the codebase.

describe("serializeJsonLd", () => {
  it("escapes a closing script tag out of existence", () => {
    const payload = {
      name: 'Headphones</script><script>alert(1)</script>',
    }
    const out = serializeJsonLd(payload)
    expect(out).not.toContain("</script>")
    expect(out).not.toContain("<script>")
    expect(out).toContain("\\u003c")
  })

  it("escapes angle brackets and ampersands anywhere in the value", () => {
    const out = serializeJsonLd({ name: "A < B & C > D" })
    expect(out).not.toMatch(/[<>&]/)
  })

  it("escapes the line separators that break older consumers", () => {
    const out = serializeJsonLd({ name: "a\u2028b\u2029c" })
    expect(out).not.toMatch(/[\u2028\u2029]/)
    expect(out).toContain("\\u2028")
    expect(out).toContain("\\u2029")
  })

  it("still parses back to exactly the same data", () => {
    // The escapes are JSON unicode escapes, so a consumer sees the original
    // string - this is not sanitising, it is encoding.
    const payload = {
      "@type": "Product",
      name: 'Bucket </script> "quoted" & <b>bold</b>',
      offers: { price: "19.99" },
    }
    expect(JSON.parse(serializeJsonLd(payload))).toEqual(payload)
  })

  it("leaves ordinary content readable", () => {
    expect(serializeJsonLd({ name: "Wireless Headphones" })).toContain(
      "Wireless Headphones"
    )
  })
})

describe("every JSON-LD block uses it", () => {
  // The fix is only as good as its adoption: one page left on raw
  // JSON.stringify reopens the hole.
  const pages = [
    "src/app/[locale]/layout.tsx",
    "src/app/[locale]/(store)/[slug]/product-detail-view.tsx",
    "src/app/[locale]/(store)/[slug]/category-view.tsx",
    "src/app/[locale]/(store)/blog/[slug]/page.tsx",
    "src/app/[locale]/(store)/pages/[slug]/page.tsx",
  ]

  for (const page of pages) {
    it(`${page} serializes through serializeJsonLd`, () => {
      const source = readFileSync(page, "utf8")
      expect(source).not.toMatch(/__html:\s*JSON\.stringify/)
      expect(source).toContain("serializeJsonLd(")
    })
  }
})
