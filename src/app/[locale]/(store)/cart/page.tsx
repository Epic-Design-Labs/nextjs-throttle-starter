"use client"

import { Link } from "@/i18n/navigation"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { ShoppingBag } from "lucide-react"
import { PageHeader } from "@/components/ui/page-header"
import { EmptyState } from "@/components/ui/empty-state"
import { useCartStore } from "@/store/cart"
import { CartItem } from "@/components/cart/cart-item"
import { CartSummary } from "@/components/cart/cart-summary"
import { DiscountInput } from "@/components/cart/discount-input"
import { useEffect, useState } from "react"
import { useTranslations } from "next-intl"

export default function CartPage() {
  const t = useTranslations()
  const items = useCartStore((s) => s.items)
  const getSubtotal = useCartStore((s) => s.getSubtotal)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  if (!mounted) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <PageHeader title={t("cart.shoppingCart")} />
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <PageHeader title={t("cart.shoppingCart")} />
        <EmptyState
          icon={ShoppingBag}
          title={t("cart.empty")}
          description="Looks like you haven't added anything to your cart yet."
          actionLabel="Continue Shopping"
          actionHref="/shop"
        />
      </div>
    )
  }

  const subtotal = getSubtotal()

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 pb-16 sm:px-6 sm:py-16 lg:px-8">
      <PageHeader title={t("cart.shoppingCart")} />
      <div className="mt-8">
        <div className="divide-y">
          {items.map((item) => (
            <CartItem key={item.variantId} item={item} />
          ))}
        </div>
        <Separator className="my-6" />
        <div className="mb-4">
          <DiscountInput />
        </div>
        <CartSummary subtotal={subtotal} withTotals={false} />
        <div className="mt-8 flex flex-col gap-3">
          <Button size="lg" asChild>
            <Link href="/checkout">{t("common.proceedToCheckout")}</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/shop">{t("common.continueShopping")}</Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
