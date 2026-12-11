"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { Link } from "@/i18n/navigation"
import { ProductLink } from "@/components/products/product-link"
import { useRouter } from "@/i18n/navigation"
import Image from "next/image"
import { Search, X, ArrowRight } from "lucide-react"
import { StarRating } from "@/components/products/star-rating"
import { formatVariantPrice } from "@/lib/pricing"
import { PLACEHOLDER_IMAGE } from "@/lib/constants"
import type { ProductImage } from "@/types"
import { useTranslations } from "next-intl"

/**
 * Results come from /api/search, which runs the same ranked search as /search
 * and /shop?q= (src/lib/search). This component used to import
 * src/data/products.json and filter it in the browser, which meant a second,
 * worse search implementation AND a modal that would keep searching the demo
 * catalog after a store swapped in a real one.
 */
interface QuickResult {
  id: string
  name: string
  slug: string
  image: ProductImage | null
  rating: number
  reviewCount: number
  variant: { price: number; currency: string; unpriced: boolean } | null
}

/** Long enough to stop firing a request per keystroke, short enough to feel live. */
const DEBOUNCE_MS = 200

const popularSearches = [
  "Headphones",
  "Coffee",
  "Leather",
  "Wireless",
  "Organic",
  "Candle",
]

interface SearchModalProps {
  isOpen: boolean
  onClose: () => void
}

export function SearchModal({ isOpen, onClose }: SearchModalProps) {
  const t = useTranslations()
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<QuickResult[]>([])
  const [correctedQuery, setCorrectedQuery] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const router = useRouter()
  const modalRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const trimmed = query.trim()
    // Nothing to search. The results below are gated on `hasQuery`, so the
    // previous ones are already hidden; clearing state here would only be a
    // synchronous setState in an effect.
    if (trimmed.length === 0) return

    // Abort in flight on every keystroke, so a slow early response cannot
    // land after a later one and show results for a query already replaced.
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setSearching(true)
      fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
        signal: controller.signal,
      })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
        .then((data: { items: QuickResult[]; correctedQuery: string | null }) => {
          setResults(data.items)
          setCorrectedQuery(data.correctedQuery)
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "AbortError") return
          setResults([])
          setCorrectedQuery(null)
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false)
        })
    }, DEBOUNCE_MS)

    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [query])

  const handleClose = useCallback(() => {
    setQuery("")
    setResults([])
    setCorrectedQuery(null)
    setSearching(false)
    onClose()
  }, [onClose])

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [isOpen])

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") handleClose()

      // Focus trap
      if (e.key === "Tab" && modalRef.current) {
        const focusable = modalRef.current.querySelectorAll<HTMLElement>(
          'a[href], button, input, [tabindex]:not([tabindex="-1"])'
        )
        const first = focusable[0]
        const last = focusable[focusable.length - 1]

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last?.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first?.focus()
        }
      }
    }
    if (isOpen) {
      document.addEventListener("keydown", handleKeyDown)
      document.body.style.overflow = "hidden"
    }
    return () => {
      document.removeEventListener("keydown", handleKeyDown)
      document.body.style.overflow = ""
    }
  }, [isOpen, handleClose])

  if (!isOpen) return null

  const hasQuery = query.trim().length > 0

  return (
    <div className="fixed inset-0 z-[100]">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={handleClose}
      />

      {/* Modal */}
      <div ref={modalRef} className="relative mx-auto mt-[10vh] w-full max-w-2xl px-4" role="dialog" aria-modal="true" aria-label={t("nav.searchProducts")}>
        <div className="overflow-hidden rounded-xl bg-white shadow-2xl">
          {/* Input */}
          <div className="flex items-center border-b px-4">
            <Search className="h-5 w-5 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Enter goes to the full results page. Without this the
                // keyboard path dead-ended at the dropdown: typing a query and
                // pressing Enter did nothing at all, which is the one thing
                // everybody tries.
                if (e.key !== "Enter") return
                const trimmed = query.trim()
                if (!trimmed) return
                e.preventDefault()
                handleClose()
                router.push(`/search?q=${encodeURIComponent(trimmed)}`)
              }}
              placeholder={t("search.placeholder")}
              aria-label={t("nav.searchProducts")}
              className="flex-1 border-0 bg-transparent px-4 py-4 text-lg outline-none placeholder:text-muted-foreground/60"
            />
            {hasQuery ? (
              <button
                onClick={() => setQuery("")}
                className="rounded-md p-1 text-muted-foreground hover:text-foreground"
                aria-label={t("common.clearSearch")}
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              <kbd className="hidden rounded border bg-neutral-100 px-1.5 py-0.5 text-xs text-muted-foreground sm:inline">
                ESC
              </kbd>
            )}
          </div>

          {/* Results */}
          <div className="max-h-[60vh] overflow-y-auto">
            {hasQuery && !searching && results.length > 0 && (
              <div className="p-2">
                {correctedQuery && (
                  <p className="px-3 pb-1 pt-2 text-xs text-muted-foreground">
                    Showing results for &quot;{correctedQuery}&quot;
                  </p>
                )}
                {results.map((product) => (
                  <ProductLink
                    key={product.id}
                    href={`/${product.slug}`}
                    onClick={handleClose}
                    className="flex items-center gap-4 rounded-lg p-3 transition-colors hover:bg-neutral-50"
                  >
                    <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md bg-neutral-100">
                      <Image
                        src={product.image?.url ?? PLACEHOLDER_IMAGE}
                        alt={product.image?.alt ?? product.name}
                        fill
                        className="object-cover"
                        sizes="56px"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">
                        {product.name}
                      </p>
                      <StarRating
                        rating={product.rating}
                        reviewCount={product.reviewCount}
                        size="sm"
                      />
                    </div>
                    <span className="shrink-0 text-sm font-medium">
                      {product.variant && formatVariantPrice(product.variant)}
                    </span>
                  </ProductLink>
                ))}
                <Link
                  href={`/search?q=${encodeURIComponent(query)}`}
                  onClick={handleClose}
                  className="mt-1 flex items-center justify-center gap-2 rounded-lg p-3 text-sm text-muted-foreground transition-colors hover:bg-neutral-50 hover:text-foreground"
                >{t("search.viewAllResults")}<ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            )}

            {hasQuery && (searching || results.length === 0) && (
              <div className="px-4 py-12 text-center">
                <p className="text-sm text-muted-foreground">
                  {searching
                    ? "Searching..."
                    : `No results for "${query}"`}
                </p>
              </div>
            )}

            {!hasQuery && (
              <div className="p-4">
                <p className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">{t("search.popularSearches")}</p>
                <div className="flex flex-wrap gap-2">
                  {popularSearches.map((term) => (
                    <button
                      key={term}
                      onClick={() => setQuery(term)}
                      className="rounded-full border border-border px-3 py-1.5 text-sm transition-colors hover:border-foreground hover:bg-neutral-50"
                    >
                      {term}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
