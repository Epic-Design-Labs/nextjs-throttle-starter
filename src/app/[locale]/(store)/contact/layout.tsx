import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

/**
 * The contact page is a client component, so it cannot export metadata of its
 * own - it had none at all, and fell back to the site-wide title. Same shape
 * as the cart, checkout and wishlist layouts.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  // An explicit locale, so this reads no request state and stays safe for
  // statically generated routes.
  const t = await getTranslations({ locale })

  return {
    title: t("contact.metaTitle"),
    description: t("contact.description"),
  }
}

export default function ContactLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}
