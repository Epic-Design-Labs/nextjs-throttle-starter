"use client"

import { Link } from "@/i18n/navigation"
import { AccountDashboard, SignIn } from "@usethrottle/auth/components"
import { useAuth } from "@/hooks/use-throttle-account"
import { useTranslations } from "next-intl"

/**
 * Signed in: the SDK's tabbed account dashboard, with its tab in the URL hash
 * so a buyer can link to or reload a tab.
 *
 * Signed out: the sign-in card in place, rather than a redirect. There is no
 * server session to gate this route with - the access token lives in the
 * browser - so gating happens here, on what the client knows.
 */
export function AccountView() {
  const t = useTranslations()
  const { isAuthenticated, isLoading } = useAuth()

  if (isLoading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="h-64 animate-pulse rounded-lg bg-neutral-100" />
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t("account.yourAccount")}</h1>
        <p className="mt-2 mb-6 text-sm text-muted-foreground">
          Sign in to see your orders, addresses and saved cards.
        </p>
        <SignIn />
        <p className="mt-6 text-center text-sm text-muted-foreground">
          Just browsing?{" "}
          <Link href="/shop" className="underline hover:text-foreground">{t("common.continueShopping")}</Link>
        </p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8">
      <AccountDashboard routing="hash" />
    </div>
  )
}
