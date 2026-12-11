"use client"

import { useEffect } from "react"
// next/navigation's usePathname, NOT the one from @/i18n/navigation. Two
// reasons: the i18n wrapper strips the locale prefix, and a report that
// records /shop for both languages cannot tell them apart - the Spanish
// storefront should show up as /es/shop. It also reads request state the
// intl wrapper needs, which does not exist while a route is being statically
// generated, so the wrapper fails the build outright. The repo's rule is
// about NAVIGATING with next/navigation (useRouter, Link), which would drop
// the locale; reading the real path is the point here.
import { usePathname } from "next/navigation"
import { getProvider, track } from "@/lib/analytics"
import { useConsent } from "@/lib/analytics/use-consent"

/**
 * Loads the analytics script, and only after consent.
 *
 * The order matters. A tag that loads on page load and is told about consent
 * afterwards has usually already set its cookie and sent its first request -
 * the script arriving late is the whole point, not an implementation detail.
 *
 * Mounted unconditionally in the layout; it renders nothing and does nothing
 * when no provider is configured, which is the starter's default.
 */
export function AnalyticsScripts() {
  const provider = getProvider()
  const granted = useConsent() === "granted"
  const pathname = usePathname()

  // Inject the script once, after consent.
  useEffect(() => {
    if (!provider?.scriptSrc || !granted) return
    if (document.querySelector(`script[src="${provider.scriptSrc}"]`)) return

    const script = document.createElement("script")
    script.src = provider.scriptSrc
    script.async = true
    script.defer = true
    for (const [key, value] of Object.entries(provider.scriptAttributes ?? {})) {
      script.setAttribute(key, value)
    }
    document.head.appendChild(script)
    // Deliberately NOT removed on unmount or on withdrawal: pulling the tag
    // out of the DOM does not un-load it, and re-adding it on the next grant
    // would load it twice. Withdrawal is enforced by `track()` refusing to
    // report, which is what actually stops the data.
  }, [provider, granted])

  // Page views, including client-side navigations the script cannot see.
  useEffect(() => {
    if (!granted || !pathname) return
    track({ name: "page_view", path: pathname })
  }, [granted, pathname])

  return null
}
