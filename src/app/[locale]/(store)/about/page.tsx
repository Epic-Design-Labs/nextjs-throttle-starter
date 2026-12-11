import type { Metadata } from "next"
import { Link } from "@/i18n/navigation"
import { notFound } from "next/navigation"
import { MarkdownContent } from "@/components/content/markdown-content"
import { pageRepository } from "@/lib/repositories"
import { renderTokens } from "@/lib/content/tokens"
import { siteConfig } from "@/lib/config"
import { contentAlternates } from "@/lib/content/alternates"
import { FallbackNotice } from "@/components/content/fallback-notice"
import { getTranslations } from "next-intl/server"

/**
 * About renders from `content/pages/about.md`.
 *
 * It was a hardcoded component whose prose described the starter and credited
 * the studio that wrote it, with `epicdesignlabs.com` linked twice in the
 * body. A fork inherited all of it, so someone else's store told its
 * customers who built the template and linked away to an agency they had
 * never used. The prose is content now, and the credit comes from
 * `siteConfig.attribution`, which one edit removes.
 */
const SLUG = "about"

interface PageProps {
  params: Promise<{ locale: string }>
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale } = await params
  const page = await pageRepository.getBySlug(SLUG, locale)
  if (!page) notFound()

  return {
    title: page.title,
    description: page.excerpt,
    // Only locales this page is actually written in.
    alternates: contentAlternates(`/${SLUG}`, page.availableLocales),
  }
}

export default async function AboutPage({ params }: PageProps) {
  const { locale } = await params
  const page = await pageRepository.getBySlug(SLUG, locale)
  if (!page) notFound()

  const t = await getTranslations()
  const { attribution } = siteConfig

  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold tracking-tight">{page.title}</h1>
      <div className="mt-8">
        <FallbackNotice requested={locale} actual={page.locale} />
        <MarkdownContent>{renderTokens(page.body)}</MarkdownContent>
      </div>

      {attribution && (
        <div className="mt-12 border-t pt-8 text-muted-foreground">
          <h2 className="text-xl font-semibold text-foreground">
            {t("about.builtBy", { name: attribution.name })}
          </h2>
          <p className="mt-4">
            {t.rich("about.attribution", {
              name: attribution.name,
              contact: (chunks) => (
                <Link href="/contact" className="underline hover:text-foreground">
                  {chunks}
                </Link>
              ),
              site: (chunks) => (
                <a
                  href={attribution.url}
                  target="_blank"
                  rel="noopener"
                  className="underline hover:text-foreground"
                >
                  {chunks}
                </a>
              ),
            })}
          </p>
        </div>
      )}
    </div>
  )
}
