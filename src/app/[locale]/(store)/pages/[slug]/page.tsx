import type { Metadata } from "next"
import { Link } from "@/i18n/navigation"
import { notFound } from "next/navigation"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { MarkdownContent } from "@/components/content/markdown-content"
import { breadcrumbJsonLd } from "@/lib/structured-data"
import { pageRepository } from "@/lib/repositories"
import { formatDate } from "@/lib/utils"
import { siteConfig } from "@/lib/config"
import { serializeJsonLd } from "@/lib/json-ld"
import { getTranslations } from "next-intl/server"
import { contentAlternates } from "@/lib/content/alternates"
import { FallbackNotice } from "@/components/content/fallback-notice"

interface PageProps {
  params: Promise<{ locale: string; slug: string }>
}

export async function generateStaticParams() {
  const pages = await pageRepository.list()
  return pages.map((p) => ({ slug: p.slug }))
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale, slug } = await params
  const page = await pageRepository.getBySlug(slug, locale)
  if (!page) return { title: "Not Found" }

  return {
    title: page.title,
    description: page.excerpt ?? page.title,
    alternates: {
      canonical: `/pages/${page.slug}`,
      ...contentAlternates(`/pages/${page.slug}`, page.availableLocales),
    },
    openGraph: {
    title: page.title,
    description: page.excerpt ?? page.title,
    type: "article",
    url: `${siteConfig.url}/pages/${page.slug}`,
    },
  }
}

export default async function CmsPageDetail({ params }: PageProps) {
  const t = await getTranslations()
  const { locale, slug } = await params
  const page = await pageRepository.getBySlug(slug, locale)
  if (!page) notFound()

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            breadcrumbJsonLd([
              { name: "Pages", href: "/pages" },
              { name: page.title, href: `/pages/${page.slug}` },
            ])
          ),
        }}
      />

      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href="/pages" />}>{t("pages.title")}</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{page.title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <article className="mt-6">
        <header>
          <h1 className="text-4xl font-bold tracking-tight">{page.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Updated {formatDate(page.updatedAt ?? page.publishedAt)}
          </p>
        </header>

        <FallbackNotice requested={locale} actual={page.locale} />
        <MarkdownContent className="mt-10">{page.body}</MarkdownContent>
      </article>
    </div>
  )
}
