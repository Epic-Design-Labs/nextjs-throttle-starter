/**
 * Analytics consent, which defaults to DENIED.
 *
 * Fail closed. A fork that configures a provider and forgets to wire consent
 * gets NO analytics, never analytics without permission - the same shape as
 * the unpriced product that becomes a draft rather than a $0 sale. Getting
 * this backwards is not a bug a fork notices; it is a bug a regulator
 * notices.
 *
 * Events fired before consent are DROPPED, not queued. Queuing and flushing
 * on acceptance would mean collecting the behaviour first and asking after,
 * which is the thing consent exists to prevent.
 *
 * The decision itself is kept in localStorage. That is first-party
 * functional storage holding the answer to the question, not tracking, and
 * it has to outlive the tab or the banner asks on every page.
 */

export type ConsentStatus = "granted" | "denied" | "unknown"

/**
 * Bumping this re-asks everyone. Change it when what you collect changes -
 * consent to the old set is not consent to a new one.
 */
export const CONSENT_VERSION = 1

const STORAGE_KEY = "analytics-consent"

interface StoredConsent {
  status: "granted" | "denied"
  version: number
  at: string
}

type Listener = (status: ConsentStatus) => void
const listeners = new Set<Listener>()

/** Server-side there is no consent and no browser to ask. */
function canRead(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined"
}

export function readConsent(): ConsentStatus {
  if (!canRead()) return "unknown"

  let raw: string | null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
  } catch {
    // Private mode, or storage blocked entirely. No stored answer means no
    // consent, which is the safe reading.
    return "unknown"
  }
  if (!raw) return "unknown"

  try {
    const parsed = JSON.parse(raw) as StoredConsent
    // A decision about an older set of events is not a decision about this
    // one. Anything unrecognised is treated as never having been asked.
    if (parsed.version !== CONSENT_VERSION) return "unknown"
    if (parsed.status !== "granted" && parsed.status !== "denied") {
      return "unknown"
    }
    return parsed.status
  } catch {
    return "unknown"
  }
}

function write(status: "granted" | "denied"): void {
  if (!canRead()) return
  try {
    const record: StoredConsent = {
      status,
      version: CONSENT_VERSION,
      at: new Date().toISOString(),
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
  } catch {
    // Storage refused. The decision still applies to this page view through
    // the listeners below; it simply will not be remembered.
  }
  for (const listener of listeners) listener(status)
}

/** Record that the visitor agreed. Call this from your CMP or the banner. */
export function grantConsent(): void {
  write("granted")
}

/**
 * Record that the visitor refused, or withdrew.
 *
 * Withdrawal has to be as easy as granting, so this is exported for a
 * "manage cookies" control, not only for the banner's reject button.
 */
export function revokeConsent(): void {
  write("denied")
}

/**
 * Forget the decision so the banner asks again.
 *
 * Withdrawal has to be as easy to reach as agreement was, and a banner that
 * is gone forever after the first click is not a way to reach it. This backs
 * the footer's "Manage analytics" control.
 */
export function reopenConsent(): void {
  if (canRead()) {
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // nothing stored to clear
    }
  }
  // Treated as a withdrawal until they answer again: the vendor is told to
  // stop now, rather than carrying on while the banner sits there.
  for (const listener of listeners) listener("denied")
}

/** True only for an explicit yes. "unknown" is not permission. */
export function hasAnalyticsConsent(): boolean {
  return readConsent() === "granted"
}

/** Subscribe to changes. Returns an unsubscribe function. */
export function onConsentChange(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Test seam: forget the stored decision and every listener. */
export function resetConsentForTests(): void {
  listeners.clear()
  if (!canRead()) return
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // nothing to clear
  }
}

/**
 * Subscribe/snapshot pair for `useSyncExternalStore`.
 *
 * Consent is external state that the server cannot know, which is exactly
 * what that hook is for. Reading localStorage during render would
 * hydrate-mismatch every visit, and the usual workaround - setState inside
 * an effect - is the pattern React now warns about. The server snapshot is
 * "unknown", because on the server nobody has been asked.
 */
export function subscribeToConsent(listener: () => void): () => void {
  return onConsentChange(listener)
}

export function getConsentSnapshot(): ConsentStatus {
  return readConsent()
}

export function getServerConsentSnapshot(): ConsentStatus {
  return "unknown"
}
