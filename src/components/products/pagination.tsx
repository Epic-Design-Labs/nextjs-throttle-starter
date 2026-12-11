import { Link } from "@/i18n/navigation"
import { cn } from "@/lib/utils"
import type { PaginationMeta } from "@/types"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { useTranslations } from "next-intl"

interface PaginationProps {
  pagination: PaginationMeta
  basePath: string
  searchParams?: Record<string, string>
  /**
   * Build the href for a page yourself, instead of the default
   * `${basePath}?page=N`.
   *
   * Listings that live on a statically-rendered route pass a path builder
   * (`/{slug}/page/{n}`): reading a `page` search param on such a route would
   * opt the whole route into dynamic rendering, and path URLs are better for
   * SEO besides. `/shop` and `/search` keep the query form - they are dynamic
   * regardless because they carry real filter params.
   */
  hrefFor?: (page: number) => string
}

export function Pagination({
  pagination,
  basePath,
  searchParams = {},
  hrefFor,
}: PaginationProps) {
  const t = useTranslations()
  const { page, totalPages, hasNext, hasPrev } = pagination

  if (totalPages <= 1) return null

  function buildHref(pageNum: number) {
    if (hrefFor) return hrefFor(pageNum)
    const params = new URLSearchParams(searchParams)
    params.set("page", String(pageNum))
    return `${basePath}?${params.toString()}`
  }

  // Sliding 6-page window: keep 6 visible pages centered on current where possible
  const WINDOW_SIZE = 6
  const pages: number[] = []
  let start = Math.max(1, page - Math.floor(WINDOW_SIZE / 2))
  const end = Math.min(totalPages, start + WINDOW_SIZE - 1)
  // If we're near the end, shift window back so we always show up to WINDOW_SIZE pages
  start = Math.max(1, end - WINDOW_SIZE + 1)
  for (let i = start; i <= end; i++) {
    pages.push(i)
  }

  return (
    <nav
      className="flex items-center justify-center gap-1"
      aria-label={t("common.pagination")}
    >
      {hasPrev ? (
        <Link
          href={buildHref(page - 1)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-accent"
          aria-label={t("common.previousPage")}
        >
          <ChevronLeft className="h-4 w-4" />
        </Link>
      ) : (
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground/60">
          <ChevronLeft className="h-4 w-4" />
        </span>
      )}

      {pages.map((p) => (
        <Link
          key={p}
          href={buildHref(p)}
          className={cn(
            "inline-flex h-10 w-10 items-center justify-center rounded-md text-sm font-medium",
            p === page
              ? "bg-foreground text-background"
              : "hover:bg-accent"
          )}
          aria-current={p === page ? "page" : undefined}
        >
          {p}
        </Link>
      ))}

      {hasNext ? (
        <Link
          href={buildHref(page + 1)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-accent"
          aria-label={t("common.nextPage")}
        >
          <ChevronRight className="h-4 w-4" />
        </Link>
      ) : (
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground/60">
          <ChevronRight className="h-4 w-4" />
        </span>
      )}
    </nav>
  )
}
