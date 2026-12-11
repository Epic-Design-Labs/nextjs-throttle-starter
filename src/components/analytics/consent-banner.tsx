"use client"

import { Link } from "@/i18n/navigation"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { getProvider, grantConsent, revokeConsent } from "@/lib/analytics"
import { useConsent } from "@/lib/analytics/use-consent"

/**
 * Asks before anything is tracked.
 *
 * Shown only when there is something to consent TO: a configured provider
 * and no decision on record. An untouched starter has no provider, so it
 * shows no banner at all - a cookie notice on a site that sets no cookies is
 * its own small dishonesty, and it trains people to dismiss the real ones.
 *
 * Reject is a button, not a link in small print, and it is the same size as
 * Accept. A refusal that is harder to give than an agreement is not a
 * refusal anyone has actually collected.
 *
 * This is the minimum that works, not a consent platform. A store running a
 * CMP already (OneTrust, Cookiebot, Osano) should delete this component and
 * call `grantConsent()` / `revokeConsent()` from that instead - two banners
 * is worse than either one.
 */
export function ConsentBanner() {
  const t = useTranslations()
  const provider = getProvider()
  // "unknown" means nobody has been asked yet. On the server it is always
  // unknown, so the banner renders on the client only, with no mismatch.
  const undecided = useConsent() === "unknown"

  if (!provider || !undecided) return null

  return (
    <div
      role="region"
      aria-label={t("consent.title")}
      className="fixed inset-x-0 bottom-0 z-50 border-t bg-background p-4 shadow-lg sm:p-6"
    >
      <div className="mx-auto flex max-w-[1440px] flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {t("consent.description")}{" "}
          <Link href="/policies/privacy" className="underline hover:text-foreground">
            {t("consent.privacyLink")}
          </Link>
        </p>
        <div className="flex shrink-0 gap-3">
          {/* Reject first, and the same weight as accept. */}
          <Button variant="outline" onClick={() => revokeConsent()}>
            {t("consent.reject")}
          </Button>
          <Button onClick={() => grantConsent()}>{t("consent.accept")}</Button>
        </div>
      </div>
    </div>
  )
}
