"use client"

import { useEffect, useState } from "react"
import { Heart } from "lucide-react"
import { PageHeader } from "@/components/ui/page-header"
import { EmptyState } from "@/components/ui/empty-state"
import { ProductCard } from "@/components/products/product-card"
import { useWishlistStore } from "@/store/wishlist"
import type { Product } from "@/types"
import { useTranslations } from "next-intl"

/**
 * This page deliberately does NOT import the catalog.
 *
 * It used to `import data from "@/data/products.json"` and filter in the
 * browser, which shipped every product - draft and archived rows included -
 * into a public JS chunk. Product ids now go to `/api/products/by-ids`, which
 * resolves them through the repository and returns only active products.
 */
export default function WishlistPage() {
  const t = useTranslations()
  const wishlistItems = useWishlistStore((s) => s.items)
  const removeItem = useWishlistStore((s) => s.removeItem)

  const [mounted, setMounted] = useState(false)
  const [products, setProducts] = useState<Product[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => setMounted(true), [])

  const ids = wishlistItems.map((i) => i.productId).join(",")

  useEffect(() => {
    if (!mounted) return

    if (ids === "") {
      setProducts([])
      return
    }

    let cancelled = false
    setFailed(false)

    fetch(`/api/products/by-ids?ids=${encodeURIComponent(ids)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then((data: { items: Product[] }) => {
        if (cancelled) return
        setProducts(data.items)

        // A product that no longer comes back has been unpublished or
        // deleted. Drop it from the stored wishlist so it stops being asked
        // for on every visit. Only done on a successful response - an outage
        // must never clear someone's wishlist.
        const returned = new Set(data.items.map((p) => p.id))
        for (const item of wishlistItems) {
          if (!returned.has(item.productId)) removeItem(item.productId)
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, ids])

  if (!mounted || (products === null && !failed)) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <PageHeader title={t("nav.wishlist")} />
      </div>
    )
  }

  if (failed) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <PageHeader title={t("nav.wishlist")} />
        <EmptyState
          icon={Heart}
          title={t("wishlist.loadError")}
          description="Something went wrong on our end. Your saved items are safe - please try again."
          actionLabel="Browse Products"
          actionHref="/shop"
        />
      </div>
    )
  }

  const wishlistedProducts = products ?? []

  if (wishlistedProducts.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <PageHeader title={t("nav.wishlist")} />
        <EmptyState
          icon={Heart}
          title={t("wishlist.empty")}
          description="Save products you love to find them easily later."
          actionLabel="Browse Products"
          actionHref="/shop"
        />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 lg:px-8">
      <PageHeader
        title={t("nav.wishlist")}
        description={`${wishlistedProducts.length} ${wishlistedProducts.length === 1 ? "item" : "items"}`}
      />
      <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">
        {wishlistedProducts.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </div>
  )
}
