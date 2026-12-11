import type { AnalyticsEvent, AnalyticsProvider } from "./types"

/**
 * Two providers, covering the two ends of the field a store actually picks
 * between: GA4 for reach, Plausible for a cookie-free setup. Both are small
 * because the shape is the same; a third is a dozen lines against the
 * `AnalyticsProvider` interface.
 */

declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
    plausible?: (
      name: string,
      options?: { props?: Record<string, unknown> }
    ) => void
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

export function createGtagProvider(measurementId: string): AnalyticsProvider {
  return {
    name: "gtag",
    scriptSrc: `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`,
    origins: ["https://www.googletagmanager.com", "https://www.google-analytics.com"],
    track(event) {
      if (typeof window === "undefined") return
      window.dataLayer = window.dataLayer ?? []
      // Defined by the loaded script; this is the documented bootstrap.
      window.gtag =
        window.gtag ??
        function gtag(...args: unknown[]) {
          window.dataLayer!.push(args)
        }

      if (event.name === "page_view") {
        window.gtag("config", measurementId, { page_path: event.path })
        return
      }
      window.gtag("event", event.name, payload(event))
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
    scriptSrc: `${origin}/js/script.js`,
    scriptAttributes: { "data-domain": domain },
    origins: [origin],
    track(event) {
      if (typeof window === "undefined") return
      // Plausible counts page views itself from the script; sending our own
      // would double every one of them.
      if (event.name === "page_view") return
      window.plausible?.(event.name, { props: payload(event) })
    },
  }
}
