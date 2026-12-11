import type { Metadata } from "next"
import { Link } from "@/i18n/navigation"
import { Card, CardContent } from "@/components/ui/card"
import { PageHeader } from "@/components/ui/page-header"
import { pageRepository } from "@/lib/repositories"
import { formatDate } from "@/lib/utils"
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
    title: t("pages.title"),
    description: "Browse helpful pages and resources.",
  }
}

export default async function PagesIndex({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  const t = await getTranslations()
  const pages = await pageRepository.list(locale)

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-8">
      <PageHeader title={t("pages.title")} description={`${pages.length} pages`} />

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {pages.map((page) => (
          <Link key={page.id} href={`/pages/${page.slug}`}>
            <Card className="h-full transition-shadow hover:shadow-md">
              <CardContent className="pt-6">
                <h2 className="text-lg font-semibold">{page.title}</h2>
                {page.excerpt && (
                  <p className="mt-2 text-sm text-muted-foreground">
                    {page.excerpt}
                  </p>
                )}
                <p className="mt-4 text-xs text-muted-foreground">
                  Updated {formatDate(page.updatedAt ?? page.publishedAt)}
                </p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  )
}
