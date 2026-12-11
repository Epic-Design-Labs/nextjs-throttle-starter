import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

// Utility pages: never indexed. A cart or wishlist is per-visitor and a search
// results page is thin, duplicate content Google asks you to keep out of the
// index. `follow` so the product links on them still pass crawl paths.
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
    title: t("nav.wishlist"),
    robots: { index: false, follow: true },
    description: t("wishlist.metaDescription"),
  }
}

export default function WishlistLayout({ children }: { children: React.ReactNode }) {
  return children
}
