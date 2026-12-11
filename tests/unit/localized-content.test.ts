import { describe, it, expect } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import matter from "gray-matter"
import { parseName, loadCollection } from "@/lib/content/markdown"
import { contentAlternates } from "@/lib/content/alternates"
import { routing } from "@/i18n/routing"

describe("the locale suffix rule", () => {
  it("reads a translation suffix", () => {
    expect(parseName("about.es.md")).toEqual({ slug: "about", locale: "es" })
  })

  it("treats a bare name as the default locale", () => {
    expect(parseName("about.md")).toEqual({ slug: "about", locale: "en" })
  })

  it("does not mistake a dotted slug for a locale", () => {
    // Without the "is it a configured locale" check, this parses as the slug
    // "v1" in the locale "2-release-notes", and the page disappears.
    expect(parseName("v1.2-release-notes.md")).toEqual({
      slug: "v1.2-release-notes",
      locale: "en",
    })
  })

  it("does not treat an unknown language as a locale", () => {
    expect(parseName("about.fr.md")).toEqual({ slug: "about.fr", locale: "en" })
  })
})

describe("the content fixtures exercise both paths", () => {
  // Deliberate, like the awkward catalog rows: some content is translated and
  // some is not, so a change that breaks either path fails here rather than
  // in a reader's browser.
  const pages = readdirSync("content/pages")
  const policies = readdirSync("content/policies")

  it("has a page with a Spanish translation", () => {
    expect(pages).toContain("about.md")
    expect(pages).toContain("about.es.md")
  })

  it("has a page with NO Spanish translation", () => {
    expect(pages).toContain("our-story.md")
    expect(pages).not.toContain("our-story.es.md")
  })

  it("has a policy translated in both languages, both still drafts", () => {
    expect(policies).toContain("shipping.md")
    expect(policies).toContain("shipping.es.md")
    for (const f of ["shipping.md", "shipping.es.md"]) {
      // A translation that quietly publishes itself would put invented
      // shipping rates live in one language only.
      //
      // Parsed, not substring-matched: both bodies TELL the reader to remove
      // `draft: true`, so a search of the whole file passes even when the
      // frontmatter says false. That is exactly how this check first failed
      // to catch its own mutation.
      const { data } = matter(readFileSync(`content/policies/${f}`, "utf8"))
      expect(data.draft).toBe(true)
    }
  })
})

describe("loading a collection in a locale", () => {
  it("serves the translation when there is one", async () => {
    const docs = await loadCollection("pages", "es")
    const about = docs.find((d) => d.slug === "about")
    expect(about?.locale).toBe("es")
    expect(about?.data.title).toBe("Acerca de esta plantilla")
  })

  it("falls back to the default locale rather than dropping the page", async () => {
    const docs = await loadCollection("pages", "es")
    const story = docs.find((d) => d.slug === "our-story")
    // Reachable...
    expect(story).toBeDefined()
    // ...and honest about what it actually is.
    expect(story?.locale).toBe("en")
  })

  it("reports every locale a slug has content for", async () => {
    const docs = await loadCollection("pages", "es")
    expect(docs.find((d) => d.slug === "about")?.availableLocales).toEqual([
      "en",
      "es",
    ])
    expect(docs.find((d) => d.slug === "our-story")?.availableLocales).toEqual([
      "en",
    ])
  })

  it("strips the suffix from the slug, so URLs do not change", async () => {
    const docs = await loadCollection("pages", "es")
    expect(docs.map((d) => d.slug)).not.toContain("about.es")
  })

  it("returns one doc per slug, not one per file", async () => {
    const docs = await loadCollection("pages", "en")
    const slugs = docs.map((d) => d.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
  })

  it("defaults to the default locale when none is given", async () => {
    const docs = await loadCollection("pages")
    expect(docs.find((d) => d.slug === "about")?.locale).toBe("en")
  })
})

describe("hreflang is only claimed where content exists", () => {
  it("advertises a page that is genuinely translated", () => {
    const alt = contentAlternates("/about", ["en", "es"])
    expect(Object.keys(alt?.languages ?? {})).toEqual(["en", "es"])
  })

  it("advertises NOTHING for a page that is not translated", () => {
    // Listing /es/our-story as the Spanish version and serving English is a
    // duplicate content claim, not a courtesy.
    expect(contentAlternates("/pages/our-story", ["en"])).toBeUndefined()
  })

  it("ignores a locale the site does not serve", () => {
    const alt = contentAlternates("/about", ["en", "es", "fr"])
    expect(Object.keys(alt?.languages ?? {})).toEqual(["en", "es"])
  })

  it("leaves the default locale unprefixed", () => {
    const alt = contentAlternates("/about", ["en", "es"])
    expect(alt?.languages.en).not.toContain(`/${routing.defaultLocale}/`)
    expect(alt?.languages.es).toContain("/es/about")
  })
})
