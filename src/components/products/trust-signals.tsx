import { Truck, RotateCcw, Shield } from "lucide-react"
import { formatPrice } from "@/lib/utils"
import { siteConfig } from "@/lib/config"
import { freeShippingOffered } from "@/lib/shipping-offer"
import { useTranslations } from "next-intl"

export function TrustSignals() {
  const t = useTranslations()
  // With the threshold at 0 the offer is off, and the line would read "Free
  // shipping on orders over $0.00" on every product page. Say nothing instead.
  const showFreeShipping = freeShippingOffered()

  // Same rule, same reason. 0 means "say nothing", not "returns within zero
  // days" - and an unset window must not become a promise. This line used to
  // claim a 30-day hassle-free window in hardcoded English on every product
  // page of every fork.
  const returnWindowDays = siteConfig.returnWindowDays
  const showReturns =
    typeof returnWindowDays === "number" && returnWindowDays > 0

  return (
    <div className="space-y-3">
      {showFreeShipping && (
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Truck className="h-4 w-4" />
          <span>
            Free shipping on orders over{" "}
            {formatPrice(siteConfig.freeShippingThreshold)}
          </span>
        </div>
      )}
      {showReturns && (
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <RotateCcw className="h-4 w-4" />
          <span>{t("product.returnWindow", { days: returnWindowDays })}</span>
        </div>
      )}
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <Shield className="h-4 w-4" />
        <span>{t("product.secureCheckout")}</span>
      </div>
    </div>
  )
}
