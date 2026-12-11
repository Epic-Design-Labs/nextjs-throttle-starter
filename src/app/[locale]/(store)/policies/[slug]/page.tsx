import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { MarkdownContent } from "@/components/content/markdown-content"
import { DraftBadge } from "@/components/content/draft-badge"
import { policyRepository } from "@/lib/repositories"
import { renderTokens } from "@/lib/content/tokens"

interface PageProps {
  params: Promise<{ slug: string }>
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
  const { slug } = await params
  const policy = await policyRepository.getBySlug(slug)
  if (!policy) notFound()

  return {
    title: policy.title,
    description: policy.description,
    // A draft that is being previewed must never be indexed.
    robots: policy.draft ? { index: false, follow: false } : undefined,
  }
}

export default async function PolicyPage({ params }: PageProps) {
  const { slug } = await params
  const policy = await policyRepository.getBySlug(slug)
  if (!policy) notFound()

  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      {policy.draft && <DraftBadge />}
      <h1 className="text-3xl font-bold tracking-tight">{policy.title}</h1>
      <div className="mt-8">
        <MarkdownContent>{renderTokens(policy.body)}</MarkdownContent>
      </div>
    </div>
  )
}
