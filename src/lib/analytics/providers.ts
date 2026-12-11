import type { AnalyticsEvent, AnalyticsProvider } from "./types"

/**
 * Two providers, covering the two ends of the field a store actually picks
 * between: GA4 for reach, Plausible for a cookie-free setup. Both are small
 * because the shape is the same; a third is a dozen lines against the
 * `AnalyticsProvider` interface.
 *
 * Both run in MANUAL mode. That is not a detail - see `cleanLocation()`.
 */

declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
    plausible?: (
      name: string,
      options?: { props?: Record<string, unknown>; u?: string }
    ) => void
  }
}

/**
 * The current URL with the query string and fragment REMOVED.
 *
 * Keeping the search query out of our own event payload is only half the
 * job, and it is the half that looks like the whole one. Every analytics
 * script also reads `location.href` for itself - that is what `page_location`
 * and Plausible's `u` are - so on `/search?q=jane@example.com` the vendor
 * collects the email from the URL no matter how careful the payload is. The
 * storefront puts the query in the URL (`?q=`) and the order id too
 * (`/checkout/success?order_id=`), so this is the live path, not a
 * hypothetical one.
 *
 * Hence manual mode on both providers, and an explicit location on every
 * call. The automatic page view is switched OFF rather than corrected after
 * the fact, because the automatic one fires before anything can correct it.
 */
function cleanLocation(): string {
  if (typeof window === "undefined") return ""
  return window.location.origin + window.location.pathname
}

/**
 * The referring URL, stripped the same way.
 *
 * Belt and braces. `Referrer-Policy: strict-origin` in src/proxy.ts already
 * keeps the query out of document.referrer for every script on the page,
 * but a fork that loosens that header should not silently start leaking the
 * search query again through this one. GA4 reads document.referrer for
 * `page_referrer` unless it is given one.
 *
 * Plausible's browser script has no referrer override, so there the header
 * is the only defence - another reason it is set at the edge rather than
 * only here.
 */
function cleanReferrer(): string | undefined {
  if (typeof document === "undefined" || !document.referrer) return undefined
  try {
    const url = new URL(document.referrer)
    return url.origin + url.pathname
  } catch {
    return undefined
  }
}

/**
 * Money reaches here in minor units, because that is how the catalog stores
 * it and rounding early is how totals drift. Analytics providers want a
 * decimal amount.
 */
function toMajorUnits(minor: number): number {
  return Math.round(minor) / 100
}

/** The payload a provider gets: the event minus its discriminator. */
function payload(event: AnalyticsEvent): Record<string, unknown> {
  const { name: _name, ...rest } = event as { name: string } & Record<
    string,
    unknown
  >
  const out: Record<string, unknown> = { ...rest }
  // Only the money fields are converted; counts and ids are left alone.
  for (const key of ["price", "value"]) {
    if (typeof out[key] === "number") out[key] = toMajorUnits(out[key] as number)
  }
  return out
}

/**
 * Every domain a cookie for this host might have been scoped to: the host
 * itself and each parent, with and without the leading dot.
 *
 * Stops at two labels, so it never tries to clear on a bare TLD. A host with
 * no dot (localhost) just gets itself.
 */
export function cookieDomains(hostname: string): string[] {
  const labels = hostname.split(".")
  const out: string[] = []
  for (let i = 0; i <= Math.max(0, labels.length - 2); i++) {
    const domain = labels.slice(i).join(".")
    if (!domain) continue
    out.push(domain, `.${domain}`)
  }
  return out
}

export function createGtagProvider(measurementId: string): AnalyticsProvider {
  let configured = false

  function bootstrap(): boolean {
    if (typeof window === "undefined") return false
    window.dataLayer = window.dataLayer ?? []
    window.gtag =
      window.gtag ??
      function gtag(...args: unknown[]) {
        window.dataLayer!.push(args)
      }
    if (!configured) {
      // send_page_view: false is load-bearing. Left on, GA4 fires a page view
      // the moment it configures, carrying the raw location - query string
      // and all - before any of our code runs.
      window.gtag("js", new Date())
      window.gtag("config", measurementId, {
        send_page_view: false,
        page_location: cleanLocation(),
        page_referrer: cleanReferrer(),
      })
      configured = true
    }
    return true
  }

  return {
    name: "gtag",
    scriptSrc: `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`,
    origins: [
      "https://www.googletagmanager.com",
      "https://www.google-analytics.com",
    ],
    track(event) {
      if (!bootstrap()) return
      // page_location goes on EVERY event, not just the page view: GA4
      // otherwise fills it in from the live URL for each one.
      window.gtag!("event", event.name, {
        ...payload(event),
        page_location: cleanLocation(),
        page_referrer: cleanReferrer(),
        ...(event.name === "page_view" ? { page_path: event.path } : {}),
      })
    },
    setConsent(granted) {
      if (typeof window === "undefined") return
      // The script cannot be un-loaded once it is in the document, so
      // consent has to be told to the vendor in its own terms. Without this,
      // GA4 keeps collecting after the visitor has said no - our track()
      // refusing to call it stops OUR events and nothing else.
      //
      // Set both ways: a flag that is only ever turned ON latches the vendor
      // off for good once consent has lapsed once.
      ;(window as unknown as Record<string, unknown>)[
        `ga-disable-${measurementId}`
      ] = !granted
      window.gtag?.("consent", "update", {
        analytics_storage: granted ? "granted" : "denied",
        ad_storage: "denied",
      })
      if (granted) return

      // Drop the cookies it already set.
      //
      // GA4 writes _ga on the highest registrable domain it can, so on
      // shop.example.com the cookie lives on .example.com - a cleanup that
      // only tries the current host leaves the tracking id in place and the
      // visitor keeps their identity after withdrawing. Walk the parents.
      for (const name of ["_ga", `_ga_${measurementId.replace(/^G-/, "")}`]) {
        document.cookie = `${name}=; Max-Age=0; path=/`
        for (const domain of cookieDomains(window.location.hostname)) {
          document.cookie = `${name}=; Max-Age=0; path=/; domain=${domain}`
        }
      }
    },
  }
}

export function createPlausibleProvider(
  domain: string,
  host = "https://plausible.io"
): AnalyticsProvider {
  const origin = host.replace(/\/+$/, "")
  return {
    name: "plausible",
    // The MANUAL build. The default script counts page views by itself from
    // location.href, which would carry the search query and the order id.
    scriptSrc: `${origin}/js/script.manual.js`,
    scriptAttributes: { "data-domain": domain },
    origins: [origin],
    track(event) {
      if (typeof window === "undefined") return
      const u = cleanLocation()
      if (event.name === "page_view") {
        window.plausible?.("pageview", { u })
        return
      }
      window.plausible?.(event.name, { props: payload(event), u })
    },
    setConsent(granted) {
      if (typeof window === "undefined") return
      // The manual script sends nothing we do not ask for, so refusing to
      // call it is already enough. This is the documented opt-out as well,
      // for the case where the script is swapped back to the automatic one.
      try {
        if (granted) localStorage.removeItem("plausible_ignore")
        else localStorage.setItem("plausible_ignore", "true")
      } catch {
        // storage blocked; manual mode still sends nothing on its own
      }
    },
  }
}
