import { hasAnalyticsConsent } from "./consent"
import { createGtagProvider, createPlausibleProvider } from "./providers"
import type { AnalyticsEvent, AnalyticsProvider } from "./types"

export type { AnalyticsEvent, AnalyticsProvider } from "./types"
export {
  grantConsent,
  revokeConsent,
  reopenConsent,
  readConsent,
  hasAnalyticsConsent,
  onConsentChange,
  subscribeToConsent,
  getConsentSnapshot,
  getServerConsentSnapshot,
  resetConsentForTests,
  CONSENT_VERSION,
  type ConsentStatus,
} from "./consent"

/**
 * Picks an analytics provider from the environment.
 *
 *   NEXT_PUBLIC_ANALYTICS_PROVIDER   "gtag" or "plausible". Absent means the
 *                                    store has no analytics, which is the
 *                                    default and shows no cookie banner.
 *   NEXT_PUBLIC_ANALYTICS_ID         GA4 measurement id, or the site domain
 *                                    registered with Plausible.
 *   NEXT_PUBLIC_ANALYTICS_HOST       self-hosted Plausible, if you run one.
 *
 * NEXT_PUBLIC_, because the provider runs in the browser. Everything here is
 * visible to anyone who opens devtools - which is why none of it is a secret
 * and why the measurement id is the only identifier involved.
 *
 * An unknown provider name resolves to `null` rather than throwing. A typo
 * in an env var should cost a fork its analytics, not its storefront.
 */
export function createProviderFromEnv(
  env: Record<string, string | undefined> = {
    NEXT_PUBLIC_ANALYTICS_PROVIDER: process.env.NEXT_PUBLIC_ANALYTICS_PROVIDER,
    NEXT_PUBLIC_ANALYTICS_ID: process.env.NEXT_PUBLIC_ANALYTICS_ID,
    NEXT_PUBLIC_ANALYTICS_HOST: process.env.NEXT_PUBLIC_ANALYTICS_HOST,
  }
): AnalyticsProvider | null {
  const kind = env.NEXT_PUBLIC_ANALYTICS_PROVIDER?.trim().toLowerCase()
  const id = env.NEXT_PUBLIC_ANALYTICS_ID?.trim()
  if (!kind || !id) return null

  if (kind === "gtag") return createGtagProvider(id)
  if (kind === "plausible") {
    return createPlausibleProvider(id, env.NEXT_PUBLIC_ANALYTICS_HOST?.trim())
  }
  return null
}

let cached: AnalyticsProvider | null | undefined

/** The configured provider. `null` means the store has no analytics. */
export function getProvider(): AnalyticsProvider | null {
  if (cached === undefined) cached = createProviderFromEnv()
  return cached
}

/** Test seam: forget the cached provider so the next call re-reads the env. */
export function resetProviderForTests(): void {
  cached = undefined
}

/**
 * Report an event, if there is a provider AND the visitor agreed.
 *
 * Both checks live here rather than at the call sites. Twelve call sites
 * each remembering to ask about consent is twelve chances to forget, and the
 * one that forgets is the one that tracks a visitor who said no.
 *
 * Silent when there is nothing to report to. A store with no analytics is a
 * normal store, not a misconfigured one, so this logs nothing in production.
 */
export function track(event: AnalyticsEvent): void {
  const provider = getProvider()
  if (!provider) return
  if (!hasAnalyticsConsent()) return

  try {
    provider.track(event)
  } catch (error) {
    // A broken tag must never take a page down with it. Nothing a shopper
    // does depends on this call succeeding.
    if (process.env.NODE_ENV !== "production") {
      console.warn(`[analytics] ${provider.name} threw:`, error)
    }
  }
}
