import { describe, it, expect } from "vitest"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { routing } from "@/i18n/routing"

/** Every .tsx under src, so a new component can't quietly skip the check. */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) sourceFiles(full, out)
    else if (full.endsWith(".tsx") || full.endsWith(".ts")) out.push(full)
  }
  return out
}

function stripComments(src: string): string {
  return src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
}

function flatten(o: object, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(o)) {
    if (v && typeof v === "object") Object.assign(out, flatten(v, `${prefix}${k}.`))
    else out[`${prefix}${k}`] = String(v)
  }
  return out
}

const catalogues = Object.fromEntries(
  routing.locales.map((locale) => [
    locale,
    flatten(JSON.parse(readFileSync(`messages/${locale}.json`, "utf8"))),
  ])
)

/**
 * Collects `t("some.key")` calls, resolving the namespace a component opened
 * with `useTranslations("product")` so `t("addToWishlist")` is checked as
 * `product.addToWishlist`.
 */
function referencedKeys(src: string): string[] {
  const clean = stripComments(src)
  const ns = clean.match(/use(?:Translations|Format)\(\s*"([^"]+)"\s*\)/)?.[1]
  const nsFromServer = clean.match(/getTranslations\(\s*"([^"]+)"\s*\)/)?.[1]
  const namespace = ns ?? nsFromServer
  // t("key"), and t.rich("key") for copy with a link or other markup in it.
  return [...clean.matchAll(/\bt(?:\.rich|\.markup)?\(\s*"([^"]+)"/g)].map((m) =>
    namespace ? `${namespace}.${m[1]}` : m[1]
  )
}

describe("every translation key a component asks for exists", () => {
  // next-intl throws on a missing key at render time, so without this the
  // failure mode is a 500 on one page in one language - exactly the kind that
  // ships because nobody browses the site in Spanish.
  const files = sourceFiles("src").filter((f) => /\bt\(\s*"/.test(readFileSync(f, "utf8")))

  it("finds components that use translations at all", () => {
    expect(files.length).toBeGreaterThan(20)
  })

  for (const locale of routing.locales) {
    it(`resolves every referenced key in ${locale}`, () => {
      const catalogue = catalogues[locale]
      const missing: string[] = []
      for (const file of files) {
        for (const key of referencedKeys(readFileSync(file, "utf8"))) {
          if (!(key in catalogue)) missing.push(`${file}: ${key}`)
        }
      }
      expect(missing).toEqual([])
    })
  }
})

describe("the catalogues do not drift", () => {
  it("has identical key sets across locales", () => {
    const [first, ...rest] = routing.locales
    const expected = Object.keys(catalogues[first]).sort()
    for (const locale of rest) {
      expect(Object.keys(catalogues[locale]).sort()).toEqual(expected)
    }
  })

  it("has no empty values", () => {
    for (const locale of routing.locales) {
      const blank = Object.entries(catalogues[locale])
        .filter(([, v]) => v.trim() === "")
        .map(([k]) => `${locale}: ${k}`)
      expect(blank).toEqual([])
    }
  })

  it("keeps interpolation placeholders consistent across locales", () => {
    // A translation that drops {threshold} renders a sentence missing its
    // number, which reads as finished copy and is wrong.
    const placeholders = (s: string) =>
      [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
    const [first, ...rest] = routing.locales
    const mismatched: string[] = []
    for (const [key, value] of Object.entries(catalogues[first])) {
      for (const locale of rest) {
        const other = catalogues[locale][key]
        if (other === undefined) continue
        if (placeholders(value).join() !== placeholders(other).join()) {
          mismatched.push(`${key} (${first} vs ${locale})`)
        }
      }
    }
    expect(mismatched).toEqual([])
  })
})

describe("navigation tables hold keys, not English", () => {
  // These were plain `{ name: "All Brands" }` tables rendered in both
  // languages. The Spanish footer showed nine English labels and the only way
  // to notice was to read the page in Spanish.
  const tables = [
    "src/lib/navigation.ts",
    "src/components/layout/footer.tsx",
    "src/components/products/sort-dropdown.tsx",
    "src/app/[locale]/(store)/sitemap/page.tsx",
  ]

  for (const file of tables) {
    it(`${file} has no English link labels`, () => {
      const src = stripComments(readFileSync(file, "utf8"))
        // fallbackShopLinks is category names, shown as the catalog spells
        // them. The live nav is built from the category repository and is not
        // translated either, so translating the outage fallback would make the
        // two disagree.
        .replace(/export const fallbackShopLinks[\s\S]*?\n\]/, "")
      // Only entries that are actually links. Brand names in the social table
      // (Twitter, TikTok) carry a `label` and no `href`, and must NOT be
      // translated; category names from the catalog keep `name` for the same
      // reason.
      const literalLinkLabels = [
        ...src.matchAll(/\{[^{}]*\b(?:label|name):\s*"([A-Z][^"]+)"[^{}]*\bhref:[^{}]*\}/g),
        ...src.matchAll(/\{[^{}]*\bhref:[^{}]*\b(?:label|name):\s*"([A-Z][^"]+)"[^{}]*\}/g),
      ].map((m) => m[1])
      expect(literalLinkLabels).toEqual([])
    })
  }

  it("every labelKey in those tables resolves in both locales", () => {
    const missing: string[] = []
    for (const file of tables) {
      const src = stripComments(readFileSync(file, "utf8"))
      for (const m of src.matchAll(/labelKey:\s*"([^"]+)"/g)) {
        for (const locale of routing.locales) {
          if (!(m[1] in catalogues[locale])) missing.push(`${locale}: ${m[1]}`)
        }
      }
    }
    expect(missing).toEqual([])
  })
})

describe("layouts declare their locale before translating", () => {
  /**
   * The rule: a LAYOUT under `[locale]` that calls the async
   * `getTranslations()` must call `setRequestLocale(locale)` first.
   *
   * Without it, `getTranslations()` falls back to reading request state. That
   * works for a route Next renders dynamically and fails for one it renders
   * by on-demand static generation, where there is no request to read. The
   * store layout had exactly this, so /policies/shipping answered 500 instead
   * of 404 - every policy ships as a draft, so that route generates with zero
   * params and every request took the failing path. The only sign was a
   * DYNAMIC_SERVER_USAGE digest in the server log; tsc, lint, the build and
   * the whole suite were green.
   *
   * Pages are deliberately not required to repeat it: a layout renders before
   * the subtree beneath it, and declaring it on the two layouts is what
   * actually fixed the 500. Requiring it on all 11 pages as well would be
   * ceremony this repository has not verified the need for.
   */
  /**
   * Only the no-argument form matters. `getTranslations({ locale })` is handed
   * the locale explicitly and reads no request state, which is exactly why
   * generateMetadata uses that form - it runs before the layout body.
   */
  const READS_REQUEST_STATE = /\bgetTranslations\s*\(\s*\)/

  const layouts = sourceFiles("src/app").filter(
    (f) =>
      /[\\/]layout\.tsx$/.test(f) &&
      READS_REQUEST_STATE.test(stripComments(readFileSync(f, "utf8")))
  )

  it("finds the layouts that translate on the server", () => {
    expect(layouts.length).toBeGreaterThan(0)
  })

  it("every one of them calls setRequestLocale first", () => {
    const offenders: string[] = []
    for (const file of layouts) {
      const src = stripComments(readFileSync(file, "utf8"))
      if (!/setRequestLocale\s*\(/.test(src)) {
        offenders.push(file)
        continue
      }
      // Order matters: declaring the locale after the first read is too late.
      const firstRead = src.search(READS_REQUEST_STATE)
      if (src.indexOf("setRequestLocale(") > firstRead) {
        offenders.push(`${file} (declared after the first read)`)
      }
    }
    expect(offenders).toEqual([])
  })
})
