import type { Metadata } from "next"
import { Link } from "@/i18n/navigation"
import { notFound } from "next/navigation"
import { MarkdownContent } from "@/components/content/markdown-content"
import { pageRepository } from "@/lib/repositories"
import { renderTokens } from "@/lib/content/tokens"
import { siteConfig } from "@/lib/config"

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

export async function generateMetadata(): Promise<Metadata> {
  const page = await pageRepository.getBySlug(SLUG)
  if (!page) notFound()

  return {
    title: page.title,
    description: page.excerpt,
  }
}

export default async function AboutPage() {
  const page = await pageRepository.getBySlug(SLUG)
  if (!page) notFound()

  const { attribution } = siteConfig

  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold tracking-tight">{page.title}</h1>
      <div className="mt-8">
        <MarkdownContent>{renderTokens(page.body)}</MarkdownContent>
      </div>

      {attribution && (
        <div className="mt-12 border-t pt-8 text-muted-foreground">
          <h2 className="text-xl font-semibold text-foreground">
            Built by {attribution.name}
          </h2>
          <p className="mt-4">
            This template is free to use, modify and deploy. If you need help
            customizing it, integrating a payment provider, or building
            something more complex,{" "}
            <Link href="/contact" className="underline hover:text-foreground">
              get in touch
            </Link>{" "}
            or visit{" "}
            <a
              href={attribution.url}
              target="_blank"
              rel="noopener"
              className="underline hover:text-foreground"
            >
              {attribution.name}
            </a>
            .
          </p>
        </div>
      )}
    </div>
  )
}
