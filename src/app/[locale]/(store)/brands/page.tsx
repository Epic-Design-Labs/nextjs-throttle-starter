import type { Metadata } from "next"
import { Link } from "@/i18n/navigation"
import { Card, CardContent } from "@/components/ui/card"
import { PageHeader } from "@/components/ui/page-header"
import { brandRepository } from "@/lib/repositories"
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
    title: t("brands.title"),
    description: "Browse all brands in our store.",
  }
}

export default async function BrandsPage() {
  const t = await getTranslations()
  const brands = await brandRepository.list()

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-8">
      <PageHeader
        title={t("brands.title")}
        description={`${brands.length} brands`}
      />

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {brands.map((brand) => (
          <Link key={brand.id} href={`/${brand.slug}`}>
            <Card className="h-full transition-shadow hover:shadow-md">
              <CardContent className="pt-6">
                <h2 className="text-lg font-semibold">{brand.name}</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  {brand.description}
                </p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  )
}
