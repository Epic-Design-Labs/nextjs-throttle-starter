"use client"

import { useState, useEffect } from "react"
import { Link } from "@/i18n/navigation"
import { ShoppingBag, Heart } from "lucide-react"
import { toast } from "sonner"
import { useCartStore } from "@/store/cart"
import { useWishlistStore } from "@/store/wishlist"
import { useRecentlyViewedStore } from "@/store/recently-viewed"
import { RecentlyViewed } from "@/components/products/recently-viewed"
import { StarRating } from "@/components/products/star-rating"
import { TrustSignals } from "@/components/products/trust-signals"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { Badge } from "@/components/ui/badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { ProductGallery } from "@/components/products/product-gallery"
import { VariantSelector } from "@/components/products/variant-selector"
import { QuantitySelector } from "@/components/products/quantity-selector"
import { ProductGrid } from "@/components/products/product-grid"
import { formatPrice } from "@/lib/utils"
import {
  PRICE_ON_REQUEST,
  formatVariantPrice,
  hasSalePrice,
  isUnpriced,
} from "@/lib/pricing"
import { LOW_STOCK_THRESHOLD } from "@/lib/constants"
import { breadcrumbJsonLd } from "@/lib/structured-data"
import type { Product, Brand, Category } from "@/types"
import { serializeJsonLd } from "@/lib/json-ld"
import { useTranslations } from "next-intl"
import { ProviderReviewSummary } from "@/components/products/provider-review-summary"
import { aggregateRatingLd } from "@/lib/json-ld"
import { track } from "@/lib/analytics"
import { siteConfig } from "@/lib/config"

interface ProductDetailViewProps {
  product: Product
  relatedProducts: Product[]
  brand: Brand | null
  categoryAncestors?: Category[]
  /** True when a third-party review provider is configured. */
  hasReviewProvider?: boolean
}

export function ProductDetailView({
  product,
  relatedProducts,
  brand,
  hasReviewProvider = false,
  categoryAncestors = [],
}: ProductDetailViewProps) {
  const t = useTranslations()
  const [selectedVariantId, setSelectedVariantId] = useState(
    product.variants[0]?.id ?? ""
  )
  const [quantity, setQuantity] = useState(1)

  const addToCart = useCartStore((s) => s.addItem)
  const openCart = useCartStore((s) => s.openCart)
  const wishlistItems = useWishlistStore((s) => s.items)
  const addToWishlist = useWishlistStore((s) => s.addItem)
  const removeFromWishlist = useWishlistStore((s) => s.removeItem)

  const addRecentlyViewed = useRecentlyViewedStore((s) => s.addItem)

  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const isWishlisted = mounted && wishlistItems.some((i) => i.productId === product.id)

  // Keyed on the product, not the selected variant: switching colour is not
  // a second product view, and counting it as one inflates every view count
  // on a catalog with variants.
  useEffect(() => {
    track({
      name: "view_product",
      productId: product.id,
      price: product.variants[0]?.price ?? 0,
      currency: product.variants[0]?.currency ?? siteConfig.currency,
    })
  }, [product.id, product.variants])

  // Track recently viewed
  useEffect(() => {
    addRecentlyViewed({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      price: product.variants[0]?.price ?? 0,
      unpriced: isUnpriced(product.variants[0]),
      imageUrl: product.images[0]?.url ?? "",
      imageAlt: product.images[0]?.alt ?? product.name,
    })
  }, [product.id])

  const selectedVariant = product.variants.find(
    (v) => v.id === selectedVariantId
  )
  if (!selectedVariant) return null

  const unpriced = isUnpriced(selectedVariant)
  // hasSalePrice is false for an unpriced variant: there is nothing to
  // discount, so a stray compareAtPrice must not render a strikethrough.
  const isOnSale = hasSalePrice(selectedVariant)
  const inventory = selectedVariant.inventory
  const inStock = inventory.quantity > 0 || inventory.allowBackorder
  // "Only N left" applies only to tracked variants that can't be
  // backordered (a backorderable item is effectively never low).
  const lowStock =
    inventory.trackInventory &&
    !inventory.allowBackorder &&
    inventory.quantity > 0 &&
    inventory.quantity <= LOW_STOCK_THRESHOLD

  function handleAddToCart() {
    // Blocked in the handler, not only by disabling the button: a disabled
    // button is a UI state, and this is a correctness rule. Nothing without a
    // price may become a cart line - the server cart route refuses it too.
    if (isUnpriced(selectedVariant)) {
      toast(`${PRICE_ON_REQUEST} - contact us for a quote on this item.`)
      return
    }
    addToCart({
      variantId: selectedVariant!.id,
      productId: product.id,
      name: product.name,
      variantName: selectedVariant!.name,
      image: product.images[0] ?? { url: "", alt: product.name },
      slug: product.slug,
      price: selectedVariant!.price,
      unpriced: false, // guarded above; keeps the store's contract explicit
      quantity,
    })
    openCart()
  }

  function handleToggleWishlist() {
    if (isWishlisted) {
      removeFromWishlist(product.id)
      toast("Removed from wishlist")
    } else {
      addToWishlist({
        productId: product.id,
        name: product.name,
        slug: product.slug,
        price: selectedVariant!.price,
        image: product.images[0] ?? { url: "", alt: product.name },
      })
      toast.success("Added to wishlist")
    }
  }

  const breadcrumbLd = breadcrumbJsonLd([
    { name: "Shop", href: "/shop" },
    ...categoryAncestors.map((c) => ({ name: c.name, href: `/${c.slug}` })),
    { name: product.name, href: `/${product.slug}` },
  ])

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description,
    image: product.images.map((img) => img.url),
    sku: selectedVariant.sku,
    brand: brand ? { "@type": "Brand", name: brand.name } : undefined,
    aggregateRating: aggregateRatingLd(product.reviews),
    // An unpriced item publishes an Offer WITHOUT a price. Emitting 0 here
    // would put "free" into rich results and Merchant Center, which is a
    // harder mistake to walk back than a missing field.
    offers: {
      "@type": "Offer",
      ...(unpriced
        ? {}
        : {
            price: (selectedVariant.price / 100).toFixed(2),
            priceCurrency: selectedVariant.currency,
          }),
      availability: inStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
    },
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd([jsonLd, breadcrumbLd]) }}
      />
      {/* Breadcrumb — shows category ancestry; product name is in the H1 below */}
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href="/shop" />}>{t("nav.shop")}</BreadcrumbLink>
          </BreadcrumbItem>
          {categoryAncestors.map((cat, idx) => {
            const isLast = idx === categoryAncestors.length - 1
            return (
              <div key={cat.id} className="contents">
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  {isLast ? (
                    <BreadcrumbPage>{cat.name}</BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink render={<Link href={`/${cat.slug}`} />}>
                      {cat.name}
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              </div>
            )
          })}
        </BreadcrumbList>
      </Breadcrumb>

      {/* Product */}
      <div className="mt-2 grid gap-8 lg:grid-cols-2 lg:gap-16">
        {/* Gallery */}
        <ProductGallery images={product.images} productName={product.name} />

        {/* Info */}
        <div className="flex flex-col">
          <div>
            {/* The catalog's aggregate wins: it is already here and needs
                no request. The provider lookup is for the store whose
                reviews the catalog knows nothing about. */}
            {product.reviews ? (
              <StarRating summary={product.reviews} />
            ) : hasReviewProvider ? (
              <ProviderReviewSummary productId={product.id} />
            ) : null}
          </div>

          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            {product.name}
          </h1>

          {brand && (
            <Link
              href={`/${brand.slug}`}
              className="mt-1 text-sm text-muted-foreground hover:text-foreground hover:underline"
            >
              {brand.name}
            </Link>
          )}

          <div className="mt-4 flex items-center gap-3">
            <span className="text-2xl font-semibold">
              {formatVariantPrice(selectedVariant)}
            </span>
            {isOnSale && (
              <>
                <span className="text-lg text-muted-foreground line-through">
                  {formatPrice(
                    selectedVariant.compareAtPrice!,
                    selectedVariant.currency
                  )}
                </span>
                <Badge variant="secondary">
                  {Math.round(
                    (1 -
                      selectedVariant.price /
                        selectedVariant.compareAtPrice!) *
                      100
                  )}
                  % off
                </Badge>
              </>
            )}
          </div>

          <p className="mt-4 text-muted-foreground">{product.description}</p>

          {/* Variants */}
          {product.variants.length > 1 && (
            <div className="mt-6 mb-6">
              <VariantSelector
                variants={product.variants}
                selectedVariantId={selectedVariantId}
                onSelect={setSelectedVariantId}
              />
            </div>
          )}

          {/* Quantity + Add to Cart */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
            <div className="flex items-center gap-4">
              <QuantitySelector
                quantity={quantity}
                onQuantityChange={setQuantity}
                max={selectedVariant.inventory.quantity || 99}
              />
              <Button
                variant="outline"
                size="icon"
                aria-label={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
                onClick={handleToggleWishlist}
              >
                <Heart className={`h-4 w-4 ${isWishlisted ? "fill-wishlist text-wishlist" : ""}`} />
              </Button>
            </div>
            <Button
              size="lg"
              className="w-full sm:flex-1"
              disabled={!inStock || unpriced}
              onClick={handleAddToCart}
            >
              <ShoppingBag className="mr-2 h-4 w-4" />
              {unpriced
                ? PRICE_ON_REQUEST
                : inStock
                  ? "Add to Cart"
                  : "Out of Stock"}
            </Button>
          </div>

          {inStock && lowStock && (
            <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-amber-600 dark:text-amber-500">
              <span
                className="inline-block h-2 w-2 rounded-full bg-amber-500"
                aria-hidden
              />
              Only {inventory.quantity} left in stock — order soon
            </p>
          )}

          {!inStock && (
            <p className="mt-2 text-sm text-destructive">{t("product.outOfStockNotice")}</p>
          )}

          <Separator className="my-6" />

          <TrustSignals />
        </div>
      </div>

      {/* Full HTML description (below gallery/add-to-cart) */}
      {product.body && (
        <section className="mt-16 border-t pt-12">
          <div className="mx-auto max-w-3xl">
            <div
              className="blog-body"
              dangerouslySetInnerHTML={{ __html: product.body }}
            />
          </div>
        </section>
      )}

      {/* Related products */}
      {relatedProducts.length > 0 && (
        <section className="mt-16">
          <h2 className="text-xl font-bold tracking-tight">{t("product.youMayAlsoLike")}</h2>
          <div className="mt-6">
            <ProductGrid products={relatedProducts} />
          </div>
        </section>
      )}

      {/* Recently viewed */}
      <RecentlyViewed excludeProductId={product.id} />
    </div>
  )
}
