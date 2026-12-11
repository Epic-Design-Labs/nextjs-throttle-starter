import { Link } from "@/i18n/navigation"
import { Button } from "@/components/ui/button"
import { Header } from "@/components/layout/header"
import { Footer } from "@/components/layout/footer"
import { AnnouncementBar } from "@/components/layout/announcement-bar"
import { categoryRepository } from "@/lib/repositories"
import { getTranslations } from "next-intl/server"

export default async function NotFound() {
  const t = await getTranslations()
  // Fetch categories so the header nav still works on 404
  const categories = await categoryRepository.list()

  return (
    <>
      <AnnouncementBar />
      <Header categories={categories} />
      <main className="flex-1">
        <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
          <p className="text-sm font-medium text-muted-foreground">404</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">{t("errors.notFound")}</h1>
          <p className="mt-4 text-muted-foreground">
            Sorry, we couldn&apos;t find the page you&apos;re looking for.
          </p>
          <div className="mt-8 flex gap-4">
            <Button asChild>
              <Link href="/">{t("common.goHome")}</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/shop">{t("common.browseProducts")}</Link>
            </Button>
          </div>
        </div>
      </main>
      <Footer />
    </>
  )
}
