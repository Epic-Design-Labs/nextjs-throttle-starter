import type { Metadata } from "next"
import { Link } from "@/i18n/navigation"
import { isAuthConfigured } from "@/lib/auth"
import { AccountView } from "./account-view"
import { useTranslations } from "next-intl"
import { getTranslations } from "next-intl/server"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  // An explicit locale, so this does not read request state and stays
  // safe for statically generated routes.
  const t = await getTranslations({ locale })

  return {
    title: t("account.title"),
    description: "Your orders, addresses and account settings.",
    robots: { index: false, follow: true },
  }
}

/**
 * The whole account area is one route now.
 *
 * `AccountDashboard` from `@usethrottle/auth` is a tabbed shell over the
 * buyer-plane panels - profile, addresses, orders, invoices, saved cards,
 * subscriptions and security. It replaces six hand-built pages and the server
 * routes behind them, which existed only because the previous auth provider
 * could identify the buyer on the server. This one reads browser-direct,
 * scoped by the buyer's own token.
 */
export default function AccountPage() {
  const t = useTranslations()
  if (!isAuthConfigured) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t("account.unavailable")}</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          This storefront has no auth provider configured. You can still browse
          and check out as a guest.
        </p>
        <Link
          href="/shop"
          className="mt-6 inline-block text-sm underline hover:text-foreground"
        >{t("common.continueShopping")}</Link>
      </div>
    )
  }

  return <AccountView />
}
