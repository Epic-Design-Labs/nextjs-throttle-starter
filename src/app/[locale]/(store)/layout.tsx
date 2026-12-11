import { Header } from "@/components/layout/header"
import { Footer } from "@/components/layout/footer"
import { AnnouncementBar } from "@/components/layout/announcement-bar"
import { CartDrawer } from "@/components/cart/cart-drawer"
import { BackToTop } from "@/components/layout/back-to-top"
import { categoryRepository } from "@/lib/repositories"
import { getTranslations, setRequestLocale } from "next-intl/server"

export default async function StoreLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  /**
   * Declare the locale before anything below reads a translation.
   *
   * Without it, `getTranslations()` falls back to reading request state, and
   * this layout wraps every store route - including ones Next renders by
   * on-demand static generation, where there is no request to read. The
   * symptom was /policies/shipping answering 500 instead of 404 (every policy
   * ships as a draft, so that route generates with zero params and every
   * request took that path), with nothing in the log but a
   * DYNAMIC_SERVER_USAGE digest.
   */
  setRequestLocale(locale)

  const t = await getTranslations()
  // Fetch category tree server-side so the Header doesn't depend on
  // a specific data source — the repository layer handles that.
  const categories = await categoryRepository.list()

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring"
      >{t("common.skipToContent")}</a>
      <AnnouncementBar />
      <Header categories={categories} />
      <main id="main-content" className="flex-1">
        {children}
      </main>
      <Footer />
      <CartDrawer />
      <BackToTop />
    </>
  )
}
