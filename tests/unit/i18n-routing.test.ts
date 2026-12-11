import { describe, it, expect } from "vitest"
import { readFileSync, readdirSync } from "node:fs"
import { isLocalized } from "@/i18n/not-localized"
import { routing } from "@/i18n/routing"
import { resolveLocale } from "@/i18n/resolve-locale"
import en from "../../messages/en.json"
import es from "../../messages/es.json"

describe("routing config", () => {
  it("keeps the default locale unprefixed", () => {
    // Prefixing both would have renamed every URL in an existing storefront.
    expect(routing.localePrefix).toBe("as-needed")
  })

  it("ships both locales", () => {
    expect(routing.locales).toContain("en")
    expect(routing.locales).toContain("es")
    expect(routing.defaultLocale).toBe("en")
  })
})

describe("paths excluded from locale negotiation", () => {
  it.each([
    "/sitemap.xml",
    "/robots.txt",
    "/favicon.ico",
    "/manifest.webmanifest",
    "/api/newsletter",
    "/api/throttle/webhook",
    "/opengraph-image-a1b2c3",
    "/icon.png",
  ])("%s is not localized", (path) => {
    // Found the hard way: routed as pages, the intl middleware rewrote
    // /sitemap.xml to /en/sitemap.xml and both the sitemap and robots.txt
    // started returning 404, with an hreflang header and a locale cookie
    // attached. Nothing threw. The store simply stopped being crawlable.
    expect(isLocalized(path)).toBe(false)
  })

  it.each(["/", "/shop", "/es/shop", "/contact", "/some-product-slug"])(
    "%s IS localized",
    (path) => {
      expect(isLocalized(path)).toBe(true)
    }
  )

  it("does not swallow a page whose slug starts like a metadata route", () => {
    // "/iconic-mugs" starts with "icon" but is a product page.
    expect(isLocalized("/iconic-mugs")).toBe(true)
  })
})

describe("resolving the locale from the route segment", () => {
  // Behavioural, not a source grep. A source assertion here passed happily
  // when the body was mutated back to a constant `routing.defaultLocale`,
  // which is the exact bug this is meant to catch.
  it("returns the requested locale, not the default", () => {
    // This used to ignore its argument entirely, which is why 199 translated
    // strings were unreachable by route, cookie or header.
    expect(resolveLocale("es")).toBe("es")
  })

  it("falls back for an unknown locale", () => {
    expect(resolveLocale("fr")).toBe("en")
  })

  it("falls back rather than reading a stray file", () => {
    // The segment is interpolated into a messages filename, so this check is
    // load-bearing beyond tidiness.
    expect(resolveLocale("../../../etc/passwd")).toBe("en")
  })

  it("falls back when there is no segment at all", () => {
    expect(resolveLocale(undefined)).toBe("en")
    expect(resolveLocale("")).toBe("en")
  })

  it("the config module delegates rather than re-implementing the rule", () => {
    const source = readFileSync("src/i18n/request.ts", "utf8")
    expect(source).toContain("resolveLocale")
    expect(source).toContain("requestLocale")
  })
})

describe("the catalogues stay in step", () => {
  const flatten = (o: object, prefix = ""): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      v && typeof v === "object"
        ? flatten(v as object, `${prefix}${k}.`)
        : [`${prefix}${k}`]
    )

  it("has the same keys in both languages", () => {
    const enKeys = flatten(en).sort()
    const esKeys = flatten(es).sort()
    expect(esKeys).toEqual(enKeys)
  })

  it("has a message file for every configured locale", () => {
    const files = readdirSync("messages")
    for (const locale of routing.locales) {
      expect(files).toContain(`${locale}.json`)
    }
  })

  it("is actually translated, not copied", () => {
    const flat = (o: object, p = ""): [string, string][] =>
      Object.entries(o).flatMap(([k, v]) =>
        v && typeof v === "object"
          ? flat(v as object, `${p}${k}.`)
          : ([[`${p}${k}`, String(v)]] as [string, string][])
      )
    const E = Object.fromEntries(flat(en))
    const S = Object.fromEntries(flat(es))
    const identical = Object.keys(E).filter((k) => E[k] === S[k])

    // A handful genuinely match across both languages ("Total", "Info").
    // A large overlap would mean es.json is a stale copy of en.json.
    expect(identical.length).toBeLessThan(Object.keys(E).length * 0.1)
  })
})

describe("internal links keep the locale", () => {
  it("no component imports next/link directly", () => {
    // A plain <Link href="/shop"> on a Spanish page sends the reader to the
    // English page, and the only symptom is the language quietly changing.
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = `${dir}/${entry.name}`
        if (entry.isDirectory()) walk(full)
        else if (full.endsWith(".tsx")) {
          const src = readFileSync(full, "utf8").replace(/^\s*\/\/.*$/gm, "")
          if (src.includes('from "next/link"')) offenders.push(full)
        }
      }
    }
    walk("src")
    expect(offenders).toEqual([])
  })

  it("no client component navigates with next/navigation's router", () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = `${dir}/${entry.name}`
        if (entry.isDirectory()) walk(full)
        else if (full.endsWith(".tsx")) {
          const src = readFileSync(full, "utf8").replace(/^\s*\/\/.*$/gm, "")
          if (/import \{[^}]*useRouter[^}]*\} from "next\/navigation"/.test(src)) {
            offenders.push(full)
          }
        }
      }
    }
    walk("src")
    expect(offenders).toEqual([])
  })
})
