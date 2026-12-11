import type { Metadata } from "next"
import { Input } from "@/components/ui/input"
import { Search } from "lucide-react"
import { productRepository } from "@/lib/repositories"
import { ProductGrid } from "@/components/products/product-grid"
import { Pagination } from "@/components/products/pagination"
import { getTranslations } from "next-intl/server"
import { TrackSearch } from "@/components/analytics/track-search"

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
    title: t("common.search"),
    description: "Search our product catalog.",
    // Search results are thin, duplicate content and must not be indexed;
    // `follow` keeps the product links on them crawlable.
    robots: { index: false, follow: true },
  }
}

interface SearchPageProps {
  searchParams: Promise<{ q?: string; search_query?: string; page?: string }>
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const t = await getTranslations()
  const params = await searchParams
  // `search_query` is BigCommerce's parameter name. Stores migrating from
  // BigCommerce have it in inbound links, bookmarks and search-engine results;
  // reading it here (with /search.php redirected in src/lib/redirects.ts) means
  // those keep working instead of landing on an empty search page.
  const query = params.q ?? params.search_query ?? ""
  const page = Number(params.page) || 1

  const hasQuery = query.trim().length > 0
  const results = hasQuery
    ? await productRepository.search(query, { page, limit: 40 })
    : null

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold tracking-tight">{t("common.search")}</h1>

      <form className="relative mt-8 max-w-lg" action="/search" method="get">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          name="q"
          placeholder={t("search.placeholder")}
          defaultValue={query}
          className="pl-10 text-base"
        />
      </form>
      {hasQuery && results && (
        <TrackSearch resultCount={results.pagination.total} />
      )}
      {hasQuery && results && (
        <div className="mt-8">
          {/* The {" "} entries are load-bearing: without them JSX collapses the
              line into "12results for" / "resultsfor". */}
          <p className="text-sm text-muted-foreground">
            {results.pagination.total}{" "}
            {results.pagination.total === 1 ? "result" : "results"}{" "}
            for &quot;{results.correctedQuery ?? query}&quot;
          </p>
          {results.correctedQuery && (
            <p className="mt-1 text-sm text-muted-foreground">
              No matches for &quot;{query}&quot;. Showing results for &quot;
              {results.correctedQuery}&quot; instead.
            </p>
          )}
          <div className="mt-6">
            <ProductGrid products={results.items} />
          </div>
          <div className="mt-12">
            <Pagination
              pagination={results.pagination}
              basePath="/search"
              searchParams={{ q: query }}
            />
          </div>
        </div>
      )}

      {!hasQuery && (
        <div className="mt-16 text-center">
          <p className="text-sm text-muted-foreground">{t("search.searchTip")}</p>
        </div>
      )}

      {hasQuery && results && results.items.length === 0 && (
        <div className="mt-16 text-center">
          <p className="text-muted-foreground">
            No products found for &quot;{query}&quot;. Try a different search
            term.
          </p>
        </div>
      )}
    </div>
  )
}
