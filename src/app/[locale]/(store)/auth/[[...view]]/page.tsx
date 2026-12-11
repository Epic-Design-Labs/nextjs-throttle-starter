import type { Metadata } from "next"
import { isAuthConfigured } from "@/lib/auth"
import { AuthFlowView } from "./auth-flow-view"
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
    title: t("common.signIn"),
    description: "Sign in to your account.",
    // Account entry points are per-visitor; keep them out of the index.
    robots: { index: false, follow: true },
  }
}

/**
 * One route for every auth view. `@usethrottle/auth`'s `AuthFlow` owns the
 * switching between sign-in, sign-up, forgot-password, reset-password and
 * verify-email, including the token-bearing links in Throttle's emails.
 *
 * The catch-all keeps the old paths working: /auth/login, /auth/register and
 * /auth/forgot-password all land here and open the matching view.
 */
export default async function AuthPage({
  params,
}: {
  params: Promise<{ view?: string[] }>
}) {
  const t = await getTranslations()
  const { view } = await params

  if (!isAuthConfigured) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t("account.unavailable")}</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          This storefront has no auth provider configured, so sign-in is turned
          off. You can still browse and check out as a guest.
        </p>
      </div>
    )
  }

  return <AuthFlowView segment={view?.[0]} />
}
