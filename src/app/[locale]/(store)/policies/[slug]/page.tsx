import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { setRequestLocale } from "next-intl/server"
import { MarkdownContent } from "@/components/content/markdown-content"
import { DraftBadge } from "@/components/content/draft-badge"
import { policyRepository } from "@/lib/repositories"
import { renderTokens } from "@/lib/content/tokens"
import { contentAlternates } from "@/lib/content/alternates"
import { FallbackNotice } from "@/components/content/fallback-notice"

interface PageProps {
  params: Promise<{ locale: string; slug: string }>
}

/**
 * Policies render from `content/policies/*.md`.
 *
 * They were four hardcoded React components whose prose - invented shipping
 * rates, an invented return window, a privacy policy no lawyer had read -
 * shipped as the default. A store that forked the starter and launched would
 * have published all of it as its own terms. They are markdown now, and all
 * four carry `draft: true`, so they 404 in production until someone writes
 * their own and opts in.
 */
export async function generateStaticParams() {
  const policies = await policyRepository.list()
  return policies.map((p) => ({ slug: p.slug }))
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale, slug } = await params
  // Before notFound(), because the 404 UI renders inside the store layout and
  // that layout reads translations. generateMetadata runs first, so this is
  // the only place early enough.
  setRequestLocale(locale)

  const policy = await policyRepository.getBySlug(slug, locale)
  if (!policy) notFound()

  return {
    title: policy.title,
    description: policy.description,
    // Only locales this policy is actually written in.
    alternates: contentAlternates(`/policies/${policy.slug}`, policy.availableLocales),
    // A draft that is being previewed must never be indexed.
    robots: policy.draft ? { index: false, follow: false } : undefined,
  }
}

export default async function PolicyPage({ params }: PageProps) {
  const { locale, slug } = await params
  // Required before anything in this subtree reads a translation.
  //
  // Without it the shared store layout's getTranslations() falls back to
  // reading request state, which is not available while this route is being
  // statically generated - and because every policy ships as a draft, this
  // route generates with ZERO params, so every request took that path. The
  // result was a 500 where the starter is supposed to answer 404, and the
  // only sign was a DYNAMIC_SERVER_USAGE digest in the server log.
  setRequestLocale(locale)

  const policy = await policyRepository.getBySlug(slug, locale)
  if (!policy) notFound()

  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      {policy.draft && <DraftBadge />}
      <h1 className="text-3xl font-bold tracking-tight">{policy.title}</h1>
      <div className="mt-8">
        <FallbackNotice requested={locale} actual={policy.locale} />
        <MarkdownContent>{renderTokens(policy.body)}</MarkdownContent>
      </div>
    </div>
  )
}
