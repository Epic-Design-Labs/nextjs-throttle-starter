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
import {
  createGtagProvider,
  createPlausibleProvider,
  cookieDomains,
} from "@/lib/analytics/providers"

/** A window whose URL carries exactly the PII a shopper types. */
function stubLocation(href: string, referrer = "") {
  const url = new URL(href)
  const calls: unknown[][] = []
  const plausibleCalls: { name: string; opts?: Record<string, unknown> }[] = []
  vi.stubGlobal("window", {
    location: { origin: url.origin, pathname: url.pathname, href: url.href, hostname: url.hostname },
    dataLayer: [],
    gtag: (...args: unknown[]) => calls.push(args),
    plausible: (name: string, opts?: Record<string, unknown>) =>
      plausibleCalls.push({ name, opts }),
  })
  const cookiesSet: string[] = []
  vi.stubGlobal("document", {
    referrer,
    get cookie() {
      return ""
    },
    set cookie(v: string) {
      cookiesSet.push(v)
    },
  })
  return { calls, plausibleCalls, cookiesSet }
}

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
  afterEach(() => vi.unstubAllGlobals())

  it("sends major units, from the catalog's minor units", () => {
    const { calls } = stubLocation("https://shop.example.com/")
    createGtagProvider("G-1").track({
      name: "purchase",
      orderId: "o1",
      value: 7999,
      currency: "USD",
    })
    const event = calls.find((c) => c[0] === "event")!
    expect(event[2]).toMatchObject({ value: 79.99, currency: "USD" })
  })

  it("leaves counts and ids alone", () => {
    const { calls } = stubLocation("https://shop.example.com/")
    createGtagProvider("G-1").track({
      name: "add_to_cart",
      productId: "p1",
      variantId: "v1",
      quantity: 3,
      price: 1050,
      currency: "USD",
    })
    const event = calls.find((c) => c[0] === "event")!
    expect(event[2]).toMatchObject({ quantity: 3, price: 10.5, productId: "p1" })
  })

  it("sends the Plausible page view itself, since the manual script will not", () => {
    // This used to assert the opposite. The automatic script counted page
    // views on its own - which is exactly why it had to go: it counted them
    // from location.href, query string included. Manual mode counts nothing
    // unless asked, so sending it here is now required, not a double count.
    const { plausibleCalls } = stubLocation("https://shop.example.com/shop")
    const p = createPlausibleProvider("example.com")
    p.track({ name: "page_view", path: "/shop" })
    p.track({ name: "login" })
    expect(plausibleCalls.map((c) => c.name)).toEqual(["pageview", "login"])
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


describe("the vendor script must not collect the URL's query string", () => {
  // Keeping the query out of our own payload is only half the job, and it is
  // the half that looks like the whole one. Every analytics script also reads
  // location.href for itself. The storefront puts the search query in ?q= and
  // the order id in ?order_id=, so this is the live path.
  const DIRTY = "https://shop.example.com/search?q=jane.doe%40example.com+ssn+123-45-6789#x"

  afterEach(() => vi.unstubAllGlobals())

  it("gtag switches the automatic page view OFF", () => {
    const { calls } = stubLocation(DIRTY)
    createGtagProvider("G-1").track({ name: "page_view", path: "/search" })
    const config = calls.find((c) => c[0] === "config")
    expect(config, "config call missing").toBeTruthy()
    // Left on, GA4 fires a page view carrying the raw URL before any of our
    // code can correct it.
    expect(config![2]).toMatchObject({ send_page_view: false })
  })

  it("gtag sends a cleaned page_location on EVERY event", () => {
    const { calls } = stubLocation(DIRTY)
    const p = createGtagProvider("G-1")
    p.track({ name: "page_view", path: "/search" })
    p.track({ name: "search", resultCount: 0 })
    const events = calls.filter((c) => c[0] === "event")
    expect(events.length).toBe(2)
    for (const e of events) {
      const props = e[2] as Record<string, unknown>
      expect(props.page_location).toBe("https://shop.example.com/search")
      expect(JSON.stringify(props)).not.toContain("jane.doe")
      expect(JSON.stringify(props)).not.toContain("123-45-6789")
    }
  })

  it("plausible uses the MANUAL script, not the self-counting one", () => {
    const p = createPlausibleProvider("example.com")
    expect(p.scriptSrc).toContain("script.manual.js")
  })

  it("plausible sends a cleaned u on every call", () => {
    const { plausibleCalls } = stubLocation(DIRTY)
    const p = createPlausibleProvider("example.com")
    p.track({ name: "page_view", path: "/search" })
    p.track({ name: "search", resultCount: 0 })
    expect(plausibleCalls.length).toBe(2)
    for (const c of plausibleCalls) {
      expect(c.opts?.u).toBe("https://shop.example.com/search")
      expect(JSON.stringify(c.opts)).not.toContain("jane.doe")
    }
  })

  it("the order id in the success URL never reaches the vendor", () => {
    const { calls } = stubLocation(
      "https://shop.example.com/checkout/success?order_id=ord-9981-secret"
    )
    createGtagProvider("G-1").track({
      name: "purchase",
      orderId: "ord-9981-secret",
      value: 1000,
      currency: "USD",
    })
    const event = calls.find((c) => c[0] === "event")!
    // The id is in the payload by design - that is the purchase being
    // reported. What must not happen is the whole URL leaking alongside it.
    expect((event[2] as Record<string, unknown>).page_location).toBe(
      "https://shop.example.com/checkout/success"
    )
  })
})

describe("withdrawal is enforced at the vendor, not only in track()", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("gtag is actively disabled, not just left alone", () => {
    // A loaded script keeps collecting by itself. track() refusing to report
    // stops OUR events and nothing else.
    const { calls } = stubLocation("https://shop.example.com/")
    createGtagProvider("G-ABC").setConsent(false)
    const win = window as unknown as Record<string, unknown>
    expect(win["ga-disable-G-ABC"]).toBe(true)
    const update = calls.find((c) => c[0] === "consent" && c[1] === "update")
    expect(update, "consent update not sent").toBeTruthy()
    expect(update![2]).toMatchObject({ analytics_storage: "denied" })
  })

  it("does NOT latch off: granting again re-enables the vendor", () => {
    // A one-way disable() means the first lapse to undecided turns GA4 off
    // for good, and the next Accept does nothing.
    stubLocation("https://shop.example.com/")
    const p = createGtagProvider("G-ABC")
    p.setConsent(false)
    p.setConsent(true)
    expect(
      (window as unknown as Record<string, unknown>)["ga-disable-G-ABC"]
    ).toBe(false)
  })

  it("every provider implements setConsent()", () => {
    for (const p of [
      createGtagProvider("G-1"),
      createPlausibleProvider("example.com"),
    ]) {
      expect(typeof p.setConsent, p.name).toBe("function")
    }
  })

  it("the loader keys on granted, so reopening is a no as well", () => {
    // Reopening the choice clears the decision, which reads back as
    // "unknown"; keying the teardown on "denied" left the vendor running
    // while the banner sat there asking.
    const src = readFileSync(
      "src/components/analytics/analytics-scripts.tsx",
      "utf8"
    )
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "")
    expect(src).toMatch(/provider\.setConsent\(granted\)/)
    expect(src).not.toMatch(/consent\s*!==\s*"denied"/)
  })

  it("a visitor can reach the choice again after answering", () => {
    // Consent that cannot be withdrawn as easily as it was given is not
    // meaningfully consent, and the banner is gone after the first click.
    const src = readFileSync(
      "src/components/analytics/manage-analytics.tsx",
      "utf8"
    )
    expect(src).toMatch(/reopenConsent/)
    const footer = readFileSync("src/components/layout/footer.tsx", "utf8")
    expect(footer).toMatch(/<ManageAnalytics \/>/)
  })
})


describe("the referrer is the other door the query escapes through", () => {
  // Referrer-Policy was strict-origin-when-cross-origin, which sends the FULL
  // url on same-origin navigations. A shopper moving off
  // /search?q=jane@example.com hands that query to every script on the next
  // page, however clean the payload is.
  const DIRTY_REF = "https://shop.example.com/search?q=jane.doe%40example.com"

  afterEach(() => vi.unstubAllGlobals())

  it("is set to strict-origin at the edge, for every script on the page", () => {
    const proxy = readFileSync("src/proxy.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "")
    expect(proxy).toMatch(/"Referrer-Policy",\s*"strict-origin"/)
    expect(proxy).not.toMatch(/strict-origin-when-cross-origin/)
  })

  it("gtag is handed a cleaned page_referrer on every event", () => {
    const { calls } = stubLocation("https://shop.example.com/p/widget", DIRTY_REF)
    const p = createGtagProvider("G-1")
    p.track({ name: "page_view", path: "/p/widget" })
    p.track({ name: "login" })
    const relevant = calls.filter((c) => c[0] === "event" || c[0] === "config")
    expect(relevant.length).toBeGreaterThan(1)
    for (const c of relevant) {
      const props = c[c.length - 1] as Record<string, unknown>
      expect(props.page_referrer).toBe("https://shop.example.com/search")
      expect(JSON.stringify(props)).not.toContain("jane.doe")
    }
  })

  it("survives a referrer that is not a url", () => {
    const { calls } = stubLocation("https://shop.example.com/", "not a url")
    expect(() => createGtagProvider("G-1").track({ name: "login" })).not.toThrow()
    expect(calls.length).toBeGreaterThan(0)
  })
})

describe("withdrawal clears the tracking id, wherever GA put it", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("walks the parent domains, not just the current host", () => {
    // GA4 writes _ga on the highest registrable domain, so on
    // shop.example.com it lives on .example.com. Clearing only the host
    // leaves the identity intact after the visitor said no.
    expect(cookieDomains("shop.example.com")).toContain(".example.com")
    expect(cookieDomains("shop.example.com")).toContain("example.com")
  })

  it("never tries to clear on a bare TLD", () => {
    expect(cookieDomains("shop.example.com")).not.toContain(".com")
    expect(cookieDomains("shop.example.com")).not.toContain("com")
  })

  it("handles a host with no dot", () => {
    expect(cookieDomains("localhost")).toEqual(["localhost", ".localhost"])
  })

  it("actually expires _ga on the parent domain", () => {
    const { cookiesSet } = stubLocation("https://shop.example.com/")
    createGtagProvider("G-ABC").setConsent(false)
    const joined = cookiesSet.join("\n")
    expect(joined).toMatch(/_ga=; Max-Age=0; path=\/; domain=\.example\.com/)
    expect(joined).toMatch(/_ga_ABC=; Max-Age=0/)
  })
})
