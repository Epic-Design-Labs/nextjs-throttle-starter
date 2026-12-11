import type { Metadata } from "next"
import { Link } from "@/i18n/navigation"
import Image from "next/image"
import { notFound } from "next/navigation"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Badge } from "@/components/ui/badge"
import { MarkdownContent } from "@/components/content/markdown-content"
import { breadcrumbJsonLd } from "@/lib/structured-data"
import { blogRepository } from "@/lib/repositories"
import { formatDate } from "@/lib/utils"
import { PLACEHOLDER_IMAGE } from "@/lib/constants"
import { siteConfig } from "@/lib/config"
import { serializeJsonLd } from "@/lib/json-ld"
import { getTranslations } from "next-intl/server"
import { contentAlternates } from "@/lib/content/alternates"
import { FallbackNotice } from "@/components/content/fallback-notice"

interface PostProps {
  params: Promise<{ locale: string; slug: string }>
}

export async function generateStaticParams() {
  // listAllSlugs, not list({ limit: 10_000 }). See the repository note.
  const slugs = await blogRepository.listAllSlugs()
  return slugs.map((slug) => ({ slug }))
}

export async function generateMetadata({
  params,
}: PostProps): Promise<Metadata> {
  const { locale, slug } = await params
  const post = await blogRepository.getBySlug(slug, locale)
  // A real 404 before the response commits, not a 200 with a "Not Found"
  // title. Posts are prerendered, so this only matters if dynamicParams is
  // ever turned on here - but the wrong shape is the one that gets copied.
  if (!post) notFound()

  return {
    title: post.title,
    description: post.excerpt,
    alternates: {
      canonical: `/blog/${post.slug}`,
      ...contentAlternates(`/blog/${post.slug}`, post.availableLocales),
    },
    openGraph: {
    title: post.title,
    description: post.excerpt,
    type: "article",
    url: `${siteConfig.url}/blog/${post.slug}`,
    publishedTime: post.publishedAt,
    authors: [post.author],
    tags: post.tags,
    images: post.coverImage
    ? [{ url: post.coverImage.url, alt: post.coverImage.alt }]
    : [],
    },
  }
}

export default async function BlogPostPage({ params }: PostProps) {
  const t = await getTranslations()
  const { locale, slug } = await params
  const post = await blogRepository.getBySlug(slug, locale)
  if (!post) notFound()

  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.excerpt,
    datePublished: post.publishedAt,
    dateModified: post.updatedAt ?? post.publishedAt,
    author: { "@type": "Person", name: post.author },
    image: post.coverImage?.url,
    publisher: {
      "@type": "Organization",
      name: siteConfig.name,
      url: siteConfig.url,
    },
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd([
            articleJsonLd,
            breadcrumbJsonLd([
              { name: "Blog", href: "/blog" },
              { name: post.title, href: `/blog/${post.slug}` },
            ]),
          ]),
        }}
      />

      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href="/blog" />}>{t("blog.title")}</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{post.title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <article className="mt-6">
        <header>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <time dateTime={post.publishedAt}>
              {formatDate(post.publishedAt)}
            </time>
            <span>·</span>
            <span>{post.author}</span>
          </div>
          <h1 className="mt-3 text-4xl font-bold tracking-tight">
            {post.title}
          </h1>
          <p className="mt-4 text-lg text-muted-foreground">{post.excerpt}</p>
        </header>

        {/* 16:10 cover */}
        <div className="relative mt-8 aspect-[16/10] overflow-hidden rounded-lg bg-neutral-100">
          <Image
            src={post.coverImage?.url ?? PLACEHOLDER_IMAGE}
            alt={post.coverImage?.alt ?? post.title}
            fill
            className="object-cover"
            sizes="(max-width: 768px) 100vw, 768px"
            priority
          />
        </div>

        <FallbackNotice requested={locale} actual={post.locale} />
        <MarkdownContent className="mt-10">{post.body}</MarkdownContent>

        {post.tags.length > 0 && (
          <footer className="mt-12 border-t pt-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">Tags:</span>
              {post.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="text-xs">
                  {tag}
                </Badge>
              ))}
            </div>
          </footer>
        )}
      </article>
    </div>
  )
}
