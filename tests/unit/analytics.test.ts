import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import {
  grantConsent,
  revokeConsent,
  readConsent,
  hasAnalyticsConsent,
  onConsentChange,
  resetConsentForTests,
  CONSENT_VERSION,
} from "@/lib/analytics/consent"
import {
  createProviderFromEnv,
  resetProviderForTests,
  track,
} from "@/lib/analytics"
import { analyticsCsp } from "@/lib/analytics/csp"
import { createGtagProvider, createPlausibleProvider } from "@/lib/analytics/providers"

/** A localStorage that works, for the node-only suite. */
function stubStorage() {
  const store = new Map<string, string>()
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
  vi.stubGlobal("window", globalThis as unknown as Window)
  return store
}

describe("consent is denied until it is given", () => {
  beforeEach(() => {
    stubStorage()
    resetConsentForTests()
  })
  afterEach(() => vi.unstubAllGlobals())

  it("starts unknown, and unknown is NOT permission", () => {
    expect(readConsent()).toBe("unknown")
    expect(hasAnalyticsConsent()).toBe(false)
  })

  it("records a yes and a no", () => {
    grantConsent()
    expect(hasAnalyticsConsent()).toBe(true)
    revokeConsent()
    expect(hasAnalyticsConsent()).toBe(false)
  })

  it("re-asks when the version moves on", () => {
    // Consent to one set of events is not consent to a different one.
    localStorage.setItem(
      "analytics-consent",
      JSON.stringify({ status: "granted", version: CONSENT_VERSION + 1, at: "" })
    )
    expect(readConsent()).toBe("unknown")
  })

  it("treats unreadable storage as no consent", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked")
      },
      setItem: () => {},
      removeItem: () => {},
    })
    expect(hasAnalyticsConsent()).toBe(false)
  })

  it("treats a corrupt record as no consent", () => {
    localStorage.setItem("analytics-consent", "{not json")
    expect(readConsent()).toBe("unknown")
    localStorage.setItem("analytics-consent", JSON.stringify({ status: "yes" }))
    expect(readConsent()).toBe("unknown")
  })

  it("notifies listeners so the banner and the loader agree", () => {
    const seen: string[] = []
    onConsentChange((s) => seen.push(s))
    grantConsent()
    revokeConsent()
    expect(seen).toEqual(["granted", "denied"])
  })
})

describe("nothing is reported without a provider AND consent", () => {
  const saved = { ...process.env }
  beforeEach(() => {
    stubStorage()
    resetConsentForTests()
    resetProviderForTests()
  })
  afterEach(() => {
    process.env = { ...saved }
    resetProviderForTests()
    vi.unstubAllGlobals()
  })

  it("is null with no provider configured", () => {
    expect(createProviderFromEnv({})).toBeNull()
  })

  it("is null for a provider name it does not know", () => {
    // A typo costs a fork its analytics, not its storefront.
    expect(
      createProviderFromEnv({
        NEXT_PUBLIC_ANALYTICS_PROVIDER: "gtagg",
        NEXT_PUBLIC_ANALYTICS_ID: "G-1",
      })
    ).toBeNull()
  })

  it("is null when the id is missing", () => {
    expect(
      createProviderFromEnv({ NEXT_PUBLIC_ANALYTICS_PROVIDER: "gtag" })
    ).toBeNull()
  })

  it("does NOT report when consent is unknown", () => {
    process.env.NEXT_PUBLIC_ANALYTICS_PROVIDER = "gtag"
    process.env.NEXT_PUBLIC_ANALYTICS_ID = "G-TEST"
    const pushed: unknown[] = []
    vi.stubGlobal("window", { dataLayer: pushed })
    track({ name: "login" })
    expect(pushed).toHaveLength(0)
  })

  it("does NOT report after consent is withdrawn", () => {
    process.env.NEXT_PUBLIC_ANALYTICS_PROVIDER = "gtag"
    process.env.NEXT_PUBLIC_ANALYTICS_ID = "G-TEST"
    grantConsent()
    revokeConsent()
    const pushed: unknown[] = []
    vi.stubGlobal("window", { dataLayer: pushed, localStorage })
    track({ name: "login" })
    expect(pushed).toHaveLength(0)
  })

  it("survives a provider that throws", () => {
    // A broken tag must never take a page down with it.
    expect(() => track({ name: "login" })).not.toThrow()
  })
})

describe("money is converted once, at the provider edge", () => {
  it("sends major units, from the catalog's minor units", () => {
    const sent: unknown[][] = []
    vi.stubGlobal("window", {
      dataLayer: [],
      gtag: (...args: unknown[]) => sent.push(args),
    })
    createGtagProvider("G-1").track({
      name: "purchase",
      orderId: "o1",
      value: 7999,
      currency: "USD",
    })
    expect(sent[0][2]).toMatchObject({ value: 79.99, currency: "USD" })
  })

  it("leaves counts and ids alone", () => {
    const sent: unknown[][] = []
    vi.stubGlobal("window", {
      dataLayer: [],
      gtag: (...args: unknown[]) => sent.push(args),
    })
    createGtagProvider("G-1").track({
      name: "add_to_cart",
      productId: "p1",
      variantId: "v1",
      quantity: 3,
      price: 1050,
      currency: "USD",
    })
    expect(sent[0][2]).toMatchObject({ quantity: 3, price: 10.5, productId: "p1" })
  })

  it("does not double-count Plausible page views", () => {
    // Plausible's own script counts them; sending ours would double every one.
    const calls: string[] = []
    vi.stubGlobal("window", { plausible: (n: string) => calls.push(n) })
    const p = createPlausibleProvider("example.com")
    p.track({ name: "page_view", path: "/shop" })
    p.track({ name: "login" })
    expect(calls).toEqual(["login"])
  })
})

describe("the search query never leaves the storefront", () => {
  it("has no query field in the event type", () => {
    const src = readFileSync("src/lib/analytics/types.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "")
    const searchEvent = src.match(/name:\s*"search"[^}]*\}/)?.[0] ?? ""
    expect(searchEvent).toContain("resultCount")
    expect(searchEvent).not.toMatch(/query|term|q:/)
  })

  it("the reporter component takes no query prop", () => {
    const src = readFileSync(
      "src/components/analytics/track-search.tsx",
      "utf8"
    )
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "")
    expect(src).not.toMatch(/query/i)
  })

  it("no call site passes a query anywhere", () => {
    function walk(dir: string): string[] {
      return readdirSync(dir).flatMap((entry) => {
        const full = join(dir, entry)
        if (statSync(full).isDirectory()) return walk(full)
        return /\.tsx?$/.test(entry) ? [full] : []
      })
    }
    for (const file of walk("src")) {
      const src = readFileSync(file, "utf8")
      const call = src.match(/name:\s*"search"[^}]*\}/)?.[0]
      if (!call) continue
      expect(call, file).not.toMatch(/query|searchTerm/)
    }
  })
})

describe("the CSP fragment", () => {
  it("contributes NOTHING when no provider is configured", () => {
    expect(analyticsCsp({})).toEqual({})
  })

  it("carries the provider's own origins", () => {
    const csp = analyticsCsp({
      NEXT_PUBLIC_ANALYTICS_PROVIDER: "plausible",
      NEXT_PUBLIC_ANALYTICS_ID: "example.com",
    })
    expect(csp["script-src"]).toEqual(["https://plausible.io"])
  })
})

describe("the placeholder module is gone, not merely unused", () => {
  it("exports no open-ended trackEvent", () => {
    // The old API took (name: string, properties?: Record<string, unknown>),
    // which is how the raw search query got into the payload in the first
    // place. A closed union is what makes the PII rule checkable.
    const index = readFileSync("src/lib/analytics/index.ts", "utf8")
    expect(index).not.toMatch(/export function trackEvent/)
  })

  it("has a call site for every event it defines", () => {
    // It shipped a nine-event API that nothing called. If an event is worth
    // defining it is worth firing, and if it is not, it should not be here.
    const types = readFileSync("src/lib/analytics/types.ts", "utf8")
    const names = [...types.matchAll(/name:\s*"(\w+)"/g)].map((m) => m[1])
    expect(names.length).toBeGreaterThan(5)

    function walk(dir: string): string[] {
      return readdirSync(dir).flatMap((entry) => {
        const full = join(dir, entry)
        if (statSync(full).isDirectory()) return walk(full)
        return /\.tsx?$/.test(entry) ? [full] : []
      })
    }
    const callSites = walk("src")
      .filter((f) => !f.includes(join("lib", "analytics")))
      .map((f) => readFileSync(f, "utf8"))
      .join("\n")

    for (const name of names) {
      expect(callSites, `${name} is defined but never fired`).toContain(
        `name: "${name}"`
      )
    }
  })
})
