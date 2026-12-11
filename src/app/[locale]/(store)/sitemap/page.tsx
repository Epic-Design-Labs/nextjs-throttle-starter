import type { Metadata } from "next"
import { Link } from "@/i18n/navigation"
import { PageHeader } from "@/components/ui/page-header"
import { siteConfig } from "@/lib/config"
import { accountLinks, infoLinks } from "@/lib/navigation"
import { faqRepository, policyRepository } from "@/lib/repositories"
import { categoryRepository } from "@/lib/repositories"
import type { Category } from "@/types"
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
    title: t("pages.sitemap"),
    description: `Browse the main sections of ${siteConfig.name}.`,
    alternates: { canonical: `${siteConfig.url}/sitemap` },
  }
}

// The human-readable counterpart to app/sitemap.ts (which serves the XML for
// crawlers at /sitemap.xml). Footer "Sitemap" links point here.

const mainLinks: SitemapLink[] = [
  { labelKey: "common.home", href: "/" },
  { labelKey: "nav.shopAll", href: "/shop" },
  { labelKey: "brands.title", href: "/brands" },
  { labelKey: "common.search", href: "/search" },
  { labelKey: "cart.title", href: "/cart" },
]

// Policies are NOT listed here. They come from content files and every one
// ships as a draft, so a hardcoded list advertises four URLs that 404 - the
// footer was taught this and this page was missed. They are read from the
// repository below, and the section is omitted when nothing is published.

/** A link whose label is a translation key, not display text. */
interface SitemapLink {
  labelKey: string
  href: string
}

/**
 * Takes labels already resolved, not keys.
 *
 * It is handed two different kinds of list: these static tables, whose labels
 * are translation keys, and category names from the catalog, which are shown
 * as the backend spells them. Resolving at the call site is what keeps a
 * category name from being looked up as a key and rendering as "electronics".
 */
function LinkList({ links }: { links: { label: string; href: string }[] }) {
  return (
    <ul className="mt-3 space-y-2">
      {links.map((link) => (
        <li key={link.href}>
          <Link
            href={link.href}
            className="text-sm text-muted-foreground transition-colors hover:text-foreground hover:underline"
          >
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section>
      <h2 className="text-sm font-semibold tracking-wide uppercase">{title}</h2>
      {children}
    </section>
  )
}

export default async function SitemapPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  const t = await getTranslations()
  const resolve = (links: SitemapLink[]) =>
    links.map((l) => ({ label: t(l.labelKey), href: l.href }))
  // NEVER CACHE AN OUTAGE.
  //
  // This used to `.catch(() => [])`, which reads like graceful degradation and
  // is the opposite on a cached page: ISR caches whatever a render returns, so
  // one blip bakes a sitemap with no categories in it and serves that until
  // the next revalidation. A throw fails the render, which is recoverable; a
  // cached empty page is not, and nothing in the logs says it happened.
  const categories: Category[] = await categoryRepository.list()
  const policies = await policyRepository.list(locale)
  const faqEntries = await faqRepository.list(locale)

  // Same rule as the footer: every FAQ entry ships as a draft, so the route
  // 404s until one is published. A link to a 404 is worse than no link.
  const informationLinks = infoLinks.filter(
    (link) => link.href !== "/faq" || faqEntries.length > 0
  )

  const topLevel = categories
    .filter((category) => !category.parentId)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))

  const childrenOf = (parentId: string) =>
    categories
      .filter((category) => category.parentId === parentId)
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-8">
      <PageHeader
        title={t("pages.sitemap")}
        description="Every main section of the store in one place."
      />

      <p className="mt-4 max-w-2xl text-sm text-muted-foreground">
        {t("pages.machineReadable")}{" "}
        <a href="/sitemap.xml" className="underline hover:text-foreground">{t("pages.xmlSitemap")}</a>
        .
      </p>

      <div className="mt-10 grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
        <Section title={t("common.main")}>
          <LinkList links={resolve(mainLinks)} />
        </Section>
        <Section title={t("common.information")}>
          <LinkList links={resolve(informationLinks)} />
        </Section>
        <Section title={t("account.yourAccount")}>
          <LinkList links={resolve(accountLinks)} />
        </Section>
        {policies.length > 0 && (
          <Section title={t("pages.policies")}>
            <LinkList
              links={policies.map((p) => ({
                // A policy's title is its own content, not a UI string.
                label: p.title,
                href: `/policies/${p.slug}`,
              }))}
            />
          </Section>
        )}
      </div>

      {topLevel.length > 0 && (
        <div className="mt-14">
          <h2 className="text-sm font-semibold tracking-wide uppercase">{t("home.shopByCategory")}</h2>
          <div className="mt-3 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {topLevel.map((category) => {
              const children = childrenOf(category.id)
              return (
                <div key={category.id}>
                  <Link
                    href={`/${category.slug}`}
                    className="text-sm font-medium hover:underline"
                  >
                    {category.name}
                  </Link>
                  {children.length > 0 && (
                    <LinkList
                      links={children.map((child) => ({
                        label: child.name,
                        href: `/${child.slug}`,
                      }))}
                    />
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
