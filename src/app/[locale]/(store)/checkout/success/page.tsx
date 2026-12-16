"use client"

import { Suspense, useEffect, useState } from "react"
import { Link } from "@/i18n/navigation"
import { useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { CheckCircle } from "lucide-react"
import { formatPrice, formatDate } from "@/lib/utils"
import { useAuth, useOrder } from "@/hooks/use-throttle-account"
import { useTranslations } from "next-intl"
import { track } from "@/lib/analytics"
import { siteConfig } from "@/lib/config"
import { readConfirmationTokenFor } from "@/lib/orders/confirmation-handoff"
import type { ThrottleOrder } from "@/lib/throttle/types"

export default function CheckoutSuccessPage() {
  return (
    <Suspense>
      <CheckoutSuccessContent />
    </Suspense>
  )
}

function CheckoutSuccessContent() {
  const t = useTranslations()
  const searchParams = useSearchParams()
  const orderId = searchParams.get("order_id")

  // A signed-in buyer's order is read browser-direct, scoped by their own
  // token. There is deliberately no server route for this: the old one took an
  // order id and the secret key, and the ownership check it tried to do was
  // only as good as a session the server no longer has.
  //
  // A guest has no such token, so they redeem a signed one minted at
  // checkout. It binds the CART rather than the order: at mint time the
  // server knows the cart and the order does not exist yet. See the effect
  // below - without a token the guest still gets the order number, just not
  // the itemisation.
  const { isAuthenticated } = useAuth()
  const { data: accountOrder, isLoading, error } = useOrder(orderId ?? "")

  // A guest redeems the token minted for them at checkout. It is read after
  // mount, not during render: sessionStorage does not exist on the server
  // and reading it in the render body hydrate-mismatches every visit.
  const [guestOrder, setGuestOrder] = useState<ThrottleOrder | null>(null)
  const [guestLoading, setGuestLoading] = useState(false)

  useEffect(() => {
    if (isAuthenticated || !orderId) return
    const token = readConfirmationTokenFor(orderId)
    // No token means no claim to this order: an un-itemised confirmation is
    // the correct view, not a failure to report.
    if (!token) return

    let cancelled = false
    setGuestLoading(true)
    void fetch("/api/orders/confirmation", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ orderId, token }),
    })
      .then(async (res) => {
        if (!res.ok) return null
        const data = (await res.json()) as { order?: ThrottleOrder }
        return data.order ?? null
      })
      .catch(() => null)
      .then((result) => {
        if (cancelled) return
        setGuestOrder(result)
        setGuestLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, orderId])

  // One order, whichever way it was proved.
  const order = accountOrder ?? guestOrder
  const loading =
    Boolean(orderId) && ((isAuthenticated && isLoading) || guestLoading)

  // Once per order, not once per render. This page is a bookmarkable URL and
  // a refresh is a normal thing for a buyer to do; without the guard every
  // reload books another sale and the revenue figure drifts upward on its
  // own. Keyed by order id in sessionStorage so a genuine second order in
  // the same tab still counts.
  useEffect(() => {
    if (!orderId || !order) return
    const key = `purchase-tracked:${orderId}`
    try {
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, "1")
    } catch {
      // Storage blocked. Reporting a possible duplicate is better than
      // losing the sale from the numbers entirely.
    }
    track({
      name: "purchase",
      orderId,
      value: order.total,
      currency: order.currency ?? siteConfig.currency,
    })
  }, [orderId, order])


  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <div className="flex flex-col items-center text-center">
        <CheckCircle className="h-16 w-16 text-success" />
        <h1 className="mt-6 text-3xl font-bold tracking-tight">{t("checkout.thankYou")}</h1>
        <p className="mt-4 text-muted-foreground">
          {t("checkout.confirmedBlurb")}
        </p>

        {loading && (
          <p className="mt-8 text-sm text-muted-foreground">
            {t("checkout.loadingOrder")}
          </p>
        )}

        {error && (
          <p className="mt-8 text-sm text-destructive">{error.message}</p>
        )}

        {orderId && !isAuthenticated && !order && !loading && (
          <Card className="mt-8 w-full text-left">
            <CardContent className="space-y-2 pt-6">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{t("checkout.orderReference")}</span>
                <span className="font-mono text-xs">{orderId}</span>
              </div>
              <p className="text-sm text-muted-foreground">
                {t("checkout.guestReceiptNote")}
              </p>
            </CardContent>
          </Card>
        )}

        {order && (
          <Card className="mt-8 w-full text-left">
            <CardContent className="pt-6 space-y-4">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{t("checkout.orderNumber")}</span>
                <span className="font-medium">{order.orderNumber}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{t("checkout.date")}</span>
                <span>{formatDate(order.createdAt)}</span>
              </div>
              <Separator />
              {order.lineItems?.map((item) => (
                <div key={item.id} className="flex justify-between text-sm">
                  <span className="text-muted-foreground">
                    {item.name} &times; {item.quantity}
                  </span>
                  <span>{formatPrice(item.total)}</span>
                </div>
              ))}
              <Separator />
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{t("cart.subtotal")}</span>
                <span>{formatPrice(order.subtotal)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{t("cart.shipping")}</span>
                <span>
                  {order.shippingTotal === 0
                    ? t("cart.free")
                    : formatPrice(order.shippingTotal)}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{t("checkout.tax")}</span>
                <span>{formatPrice(order.taxTotal)}</span>
              </div>
              <Separator />
              <div className="flex justify-between font-medium">
                <span>{t("cart.total")}</span>
                <span>{formatPrice(order.total)}</span>
              </div>
            </CardContent>
          </Card>
        )}

        <div className="mt-8 flex gap-4">
          <Button asChild>
            <Link href="/account">{isAuthenticated ? "View Orders" : "Sign In"}</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/shop">{t("common.continueShopping")}</Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
