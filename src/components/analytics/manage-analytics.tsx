"use client"

import { useTranslations } from "next-intl"
import { getProvider, reopenConsent } from "@/lib/analytics"
import { useConsent } from "@/lib/analytics/use-consent"

/**
 * Lets a visitor change their mind.
 *
 * Shown only once there is a provider AND a decision on record - with no
 * analytics configured there is nothing to manage, and before the first
 * answer the banner is already on screen.
 *
 * Without this the banner is a one-time door: click either button and the
 * choice can never be revisited. Consent that cannot be withdrawn as easily
 * as it was given is not meaningfully consent.
 */
export function ManageAnalytics() {
  const t = useTranslations()
  const provider = getProvider()
  const decided = useConsent() !== "unknown"

  if (!provider || !decided) return null

  return (
    <button
      type="button"
      onClick={() => reopenConsent()}
      className="text-xs text-muted-foreground underline hover:text-foreground"
    >
      {t("consent.manage")}
    </button>
  )
}
