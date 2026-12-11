import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getTranslations, setRequestLocale } from "next-intl/server"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { MarkdownContent } from "@/components/content/markdown-content"
import { DraftBadge } from "@/components/content/draft-badge"
import { FallbackNotice } from "@/components/content/fallback-notice"
import { faqRepository } from "@/lib/repositories"
import { renderTokens } from "@/lib/content/tokens"

interface PageProps {
  params: Promise<{ locale: string }>
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale } = await params
  // An explicit locale, so this does not read request state and stays
  // safe for statically generated routes.
  const t = await getTranslations({ locale })

  // Checked before the response commits, like every other content route: an
  // untouched starter has no published FAQ and this URL must 404, not render
  // an empty accordion.
  const entries = await faqRepository.list(locale)
  if (entries.length === 0) notFound()

  return {
    title: t("nav.faq"),
    description: t("faq.metaDescription"),
    // Drafts being previewed must never be indexed.
    robots: entries.some((e) => e.draft)
      ? { index: false, follow: false }
      : undefined,
  }
}

/**
 * The FAQ renders from `content/faq/*.md`.
 *
 * It was eight hardcoded English questions whose answers invented delivery
 * estimates, a return window, a cancellation window, a list of accepted card
 * brands, and a support email and phone number that belonged to nobody. They
 * were also the last block of untranslated prose on the site, so a Spanish
 * reader got the English answers under Spanish navigation.
 *
 * Every entry ships as a draft, so an untouched starter 404s this route and
 * omits the link, rather than answering its customers with another store's
 * invented facts.
 */
export default async function FAQPage({ params }: PageProps) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = await getTranslations()

  const entries = await faqRepository.list(locale)
  if (entries.length === 0) notFound()

  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold tracking-tight">
        {t("contact.faqTitle")}
      </h1>
      <p className="mt-4 text-muted-foreground">{t("faq.intro")}</p>

      <Accordion className="mt-8">
        {entries.map((entry) => (
          <AccordionItem key={entry.slug} value={entry.slug}>
            <AccordionTrigger className="text-left">
              {entry.question}
            </AccordionTrigger>
            <AccordionContent>
              {entry.draft && <DraftBadge />}
              <FallbackNotice requested={locale} actual={entry.locale} />
              <MarkdownContent>{renderTokens(entry.body)}</MarkdownContent>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  )
}
