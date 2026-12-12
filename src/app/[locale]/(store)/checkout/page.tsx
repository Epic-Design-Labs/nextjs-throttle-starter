"use client"

import { useState, useEffect, useRef } from "react"
import { Link } from "@/i18n/navigation"
import { useRouter } from "@/i18n/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { isCartUnusableError, useCartStore } from "@/store/cart"
import { cartTokenHeaders } from "@/lib/orders/cart-token-header"
import { CartSummary } from "@/components/cart/cart-summary"
import { DiscountInput } from "@/components/cart/discount-input"
import { ThrottlePaymentEmbed } from "@/components/checkout/throttle-payment-embed"
import { formatPrice } from "@/lib/utils"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import type { CheckoutSession } from "@/types"
import { US_STATES } from "@/lib/us-states"
import { useAddresses, useCustomer } from "@/hooks/use-throttle-account"
import { useTranslations } from "next-intl"
import { track } from "@/lib/analytics"
import { siteConfig } from "@/lib/config"
import {
  stashConfirmationToken,
  bindTokenToOrder,
} from "@/lib/orders/confirmation-handoff"

const CHECKOUT_BASE_URL =
  process.env.NEXT_PUBLIC_THROTTLE_CHECKOUT_URL ?? "https://checkout.usethrottle.dev"
const PARENT_ORIGIN_OVERRIDE = process.env.NEXT_PUBLIC_THROTTLE_PARENT_ORIGIN

interface ShippingForm {
  email: string
  firstName: string
  lastName: string
  line1: string
  line2: string
  city: string
  state: string
  postalCode: string
  country: string
}

const EMPTY_FORM: ShippingForm = {
  email: "",
  firstName: "",
  lastName: "",
  line1: "",
  line2: "",
  city: "",
  state: "",
  postalCode: "",
  country: "US",
}

interface ShippingMethodOption {
  id: string
  label: string
  amount: number
  currency: string
  deliveryWindowLabel?: string
}

interface ShippingTaxQuote {
  methods: ShippingMethodOption[]
  selectedMethodId: string | null
  shippingTotal: number
  taxTotal: number
  prompts: Array<{ field: string; message: string }>
  errors: Array<{ code: string; message: string }>
  unavailable: boolean
}

export default function CheckoutPage() {
  const t = useTranslations()
  const router = useRouter()
  const items = useCartStore((s) => s.items)
  const throttleCartId = useCartStore((s) => s.throttleCartId)
  const throttleCartToken = useCartStore((s) => s.throttleCartToken)
  const getSubtotal = useCartStore((s) => s.getSubtotal)
  const clearCart = useCartStore((s) => s.clearCart)
  const recreateCart = useCartStore((s) => s.recreateCart)
  // The buyer's locked shipping choice — ephemeral checkout state, NOT the
  // persisted cart store. Totals come live from the cart quote (P4); we only
  // track which method was picked this visit, so it resets on reload/navigation
  // instead of drifting into the next cart.
  const [lockedMethod, setLockedMethod] = useState<ShippingMethodOption | null>(
    null
  )
  // Rebuild the cart at most once per checkout visit. A once-guard (rather
  // than per-id) keeps a contention 409 on the freshly-rebuilt cart from
  // cascading into an endless recover→rebuild loop.
  const hasRecoveredRef = useRef(false)
  const [mounted, setMounted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [form, setForm] = useState<ShippingForm>(EMPTY_FORM)
  const [session, setSession] = useState<CheckoutSession | null>(null)
  const [quote, setQuote] = useState<ShippingTaxQuote | null>(null)
  const [calcing, setCalcing] = useState(false)
  const [methodLocking, setMethodLocking] = useState(false)

  useEffect(() => setMounted(true), [])

  // Prefill a signed-in buyer's details from the buyer plane.
  //
  // This used to fetch /api/auth/me, a server route that read the session and
  // the buyer's saved addresses with the secret key. There is no server
  // session any more, so the data comes browser-direct, scoped by the buyer's
  // own token. Guests (and every visitor when auth is unconfigured) get the
  // signed-out stubs and the form stays empty.
  const { data: customer } = useCustomer()
  const { data: addresses } = useAddresses()

  useEffect(() => {
    if (!customer) return
    const preferred =
      addresses?.find((a) => a.isDefault) ?? addresses?.[0] ?? null

    setForm((current) => ({
      ...current,
      email: current.email || customer.email || "",
      firstName:
        current.firstName || preferred?.firstName || customer.firstName || "",
      lastName:
        current.lastName || preferred?.lastName || customer.lastName || "",
      // The buyer plane names these differently from our form: addressLine1 /
      // stateProvince / countryCode.
      ...(preferred
        ? {
            line1: current.line1 || preferred.addressLine1 || "",
            line2: current.line2 || preferred.addressLine2 || "",
            city: current.city || preferred.city || "",
            state: current.state || preferred.stateProvince || "",
            postalCode: current.postalCode || preferred.postalCode || "",
            country: current.country || preferred.countryCode || "",
          }
        : {}),
    }))
  }, [customer, addresses])


  // Recompute shipping + tax whenever the destination changes enough
  // to matter. Throttle answers with the available methods and tax
  // total for *this* cart against *this* address; locking a chosen
  // method is a separate call (handleSelectMethod). Debounced so the
  // buyer can type without firing a request per keystroke.
  useEffect(() => {
    if (!throttleCartId) return
    const hasMin =
      form.line1.trim().length > 0 &&
      form.city.trim().length > 0 &&
      form.postalCode.trim().length > 0 &&
      form.country.trim().length >= 2
    if (!hasMin) return

    // Only the fields that affect the shipping/tax rate go into the calc — the
    // buyer's name and apartment line don't change rates, so including them
    // would re-fire this slow round-trip every keystroke in those fields (and
    // keep the method radios disabled). The full address, name included, is
    // written to the cart at session creation.
    const body = JSON.stringify({
      shippingAddress: {
        addressLine1: form.line1,
        city: form.city,
        stateProvince: form.state || undefined,
        postalCode: form.postalCode,
        countryCode: form.country.toUpperCase(),
      },
    })
    const calc = (cartId: string) =>
      fetch(`/api/throttle/cart/${cartId}/shipping-tax`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          // Read from the store at call time, not from the closure. The
          // retry below runs against a cart recreateCart() just made, and
          // this closure's `throttleCartToken` predates it - sending the old
          // cart's proof would fail ownership on the very retry we need.
          ...cartTokenHeaders(useCartStore.getState().throttleCartToken),
        },
        body,
      })

    // The debounce (clearTimeout below) already coalesces keystrokes, so by
    // the time this fires we run the calc to completion — including the
    // rebuild+retry. We deliberately don't abort mid-flight on a dep change:
    // recreateCart() swaps throttleCartId, which would itself trip an abort
    // flag and cancel the very retry we need. A late result is corrected by
    // the next debounced calc.
    const handle = setTimeout(async () => {
      setCalcing(true)
      try {
        let res = await calc(throttleCartId)
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as
            | { error?: { code?: string } }
            | null
          // An unusable cart — converted to an order, missing for the
          // active store, or one we cannot prove is ours — can't be
          // recalculated. Rebuild a fresh cart from the local items and
          // retry the calc inline against the new id (don't wait for the
          // throttleCartId change to re-run the effect — that debounced
          // re-run fires unreliably). Rebuild a given dead cart at most
          // once. The store owns the rule; see isCartUnusableError.
          if (isCartUnusableError(res.status, payload) && !hasRecoveredRef.current) {
            hasRecoveredRef.current = true
            const newCartId = await recreateCart()
            res = await calc(newCartId)
          }
        }
        if (!res.ok) {
          // Don't surface backend wobble as a toast — keep the prior quote
          // and let the buyer proceed. Log for debug.
          console.warn("[checkout] shipping-tax calc failed:", res.status)
          return
        }
        const { quote } = (await res.json()) as { quote: ShippingTaxQuote }
        setQuote(quote)
        // Reconcile the buyer's locked choice against the fresh quote. Keep it
        // only if the same method is still offered at the same rate — a changed
        // destination can drop a method or move its price, so otherwise we drop
        // it and the buyer re-picks (re-locking a current rate). Functional
        // update so this effect needn't depend on lockedMethod. We never
        // auto-select: Continue stays disabled until the buyer chooses.
        setLockedMethod((prev) => {
          if (!prev) return null
          const m = quote.methods.find((x) => x.id === prev.id)
          return m && m.amount === prev.amount ? prev : null
        })
      } catch (err) {
        console.warn("[checkout] shipping-tax calc failed:", err)
      } finally {
        setCalcing(false)
      }
    }, 500)
    return () => clearTimeout(handle)
  }, [
    throttleCartId,
    form.line1,
    form.city,
    form.state,
    form.postalCode,
    form.country,
    recreateCart,
  ])

  async function handleSelectMethod(method: ShippingMethodOption) {
    if (!throttleCartId) return
    setMethodLocking(true)
    try {
      // Server resolves label/amount/currency from the canonical quote
      // — we only send which method id the buyer picked. Sending the
      // rate here would let a malicious client zero it out.
      const res = await fetch(
        `/api/throttle/cart/${throttleCartId}/shipping-tax`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            ...cartTokenHeaders(useCartStore.getState().throttleCartToken),
          },
          body: JSON.stringify({ methodId: method.id }),
        }
      )
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null
        throw new Error(
          payload?.error?.message ?? "Could not select shipping method."
        )
      }
      const { quote: next } = (await res.json()) as { quote: ShippingTaxQuote }
      setQuote(next)
      // Lock the choice in ephemeral checkout state (totals come live from the
      // cart quote). Prefer the canonical method from the server response.
      setLockedMethod(next.methods.find((m) => m.id === method.id) ?? method)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Selection failed.")
    } finally {
      setMethodLocking(false)
    }
  }

  if (!mounted) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8">
        <h1 className="text-3xl font-bold tracking-tight">{t("common.checkout")}</h1>
      </div>
    )
  }

  if (items.length === 0 && !session) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <h1 className="text-3xl font-bold tracking-tight">{t("common.checkout")}</h1>
        <div className="mt-16 text-center">
          <p className="text-muted-foreground">
            Your cart is empty. Add some products before checking out.
          </p>
          <Button className="mt-8" asChild>
            <Link href="/shop">{t("common.continueShopping")}</Link>
          </Button>
        </div>
      </div>
    )
  }

  const subtotal = getSubtotal()

  // A locked shipping method is required before payment whenever the store
  // actually offers one. If the destination has no methods (store doesn't
  // ship there / rates are computed at fulfillment) `quote.unavailable` is
  // true and we don't block. Before a shippable address is entered there's
  // nothing to pick yet, so the address validation in handleSubmit gates
  // instead. While the quote is still loading, `quote` is null and shipping
  // is treated as unresolved, which keeps the button disabled through the
  // calc rather than letting a click race ahead of a locked rate.
  const hasShippableAddress =
    form.line1.trim().length > 0 &&
    form.city.trim().length > 0 &&
    form.postalCode.trim().length > 0
  const shippingResolved = !!lockedMethod || (quote?.unavailable ?? false)
  const needsShippingChoice = hasShippableAddress && !shippingResolved

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (
      !form.email ||
      !form.firstName ||
      !form.lastName ||
      !form.line1 ||
      !form.city ||
      !form.state ||
      !form.postalCode
    ) {
      toast.error("Please fill in all required fields")
      return
    }

    // Shipping must be locked (when the destination offers methods) so the
    // cart-backed order carries the right rate. The submit button is disabled
    // in this state, but guard here too for keyboard (Enter) submits.
    if (!lockedMethod && !quote?.unavailable) {
      toast.error("Please select a shipping method")
      return
    }

    setSubmitting(true)

    // Fired on the attempt, not on success: the drop-off between starting a
    // checkout and completing one is the number this event exists to show.
    track({
      name: "begin_checkout",
      itemCount: items.reduce((n, i) => n + i.quantity, 0),
      value: items.reduce((sum, i) => sum + i.price * i.quantity, 0),
      currency: siteConfig.currency,
    })

    try {
      const res = await fetch("/api/throttle/checkout-session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          throttleCartId: throttleCartId ?? undefined,
          throttleCartToken: throttleCartToken ?? undefined,
          items,
          customer: {
            email: form.email,
            shippingAddress: {
              firstName: form.firstName,
              lastName: form.lastName,
              line1: form.line1,
              line2: form.line2 || undefined,
              city: form.city,
              state: form.state,
              postalCode: form.postalCode,
              country: form.country,
            },
          },
        }),
      })

      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null
        throw new Error(
          payload?.error?.message ??
            "Could not create the Throttle checkout session."
        )
      }

      const checkoutSession = (await res.json()) as CheckoutSession & {
        confirmationToken?: string | null
      }
      // Held for the success page. Null when the store has no signing key,
      // in which case the guest gets the confirmation without line items.
      if (checkoutSession.confirmationToken) {
        stashConfirmationToken(
          checkoutSession.id,
          checkoutSession.confirmationToken
        )
      }
      setSession(checkoutSession)
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Checkout failed."
      toast.error(message)
    } finally {
      setSubmitting(false)
    }
  }

  if (session) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
        <h1 className="text-3xl font-bold tracking-tight">{t("common.checkout")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("checkout.paymentDetails")}</p>

        <Card className="mt-8">
          <CardHeader>
            <CardTitle className="text-lg">{t("checkout.payment")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ThrottlePaymentEmbed
              sessionId={session.id}
              baseUrl={CHECKOUT_BASE_URL}
              parentOrigin={PARENT_ORIGIN_OVERRIDE}
              onSucceeded={({ orderId }) => {
                // Re-key the token from the checkout session to the order
                // before navigating. The token itself stays in
                // sessionStorage and never enters the URL.
                bindTokenToOrder(session.id, orderId)
                clearCart()
                router.push(`/checkout/success?order_id=${orderId}`)
              }}
              onFailed={({ message }) => toast.error(message)}
              onCanceled={() => {
                // Release the abandoned session server-side (P5). Fire-and-
                // forget — the buyer is already back on the form, and the
                // route treats an already-completed session as a no-op.
                void fetch("/api/throttle/checkout-session/cancel", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ sessionId: session.id }),
                }).catch(() => {})
                setSession(null)
                toast.info("Payment cancelled.")
              }}
            />
          </CardContent>
        </Card>

        <button
          type="button"
          onClick={() => setSession(null)}
          className="mt-4 text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          ← Edit shipping details
        </button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold tracking-tight">{t("common.checkout")}</h1>

      <form onSubmit={handleSubmit} className="mt-8 grid gap-8 lg:grid-cols-5">
        <div className="space-y-8 lg:col-span-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t("checkout.contactInfo")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">{t("auth.email")}</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={handleChange}
                  placeholder="you@example.com"
                  required
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t("checkout.shippingAddress")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="firstName">{t("auth.firstName")}</Label>
                  <Input id="firstName" name="firstName" value={form.firstName} onChange={handleChange} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lastName">{t("auth.lastName")}</Label>
                  <Input id="lastName" name="lastName" value={form.lastName} onChange={handleChange} required />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="line1">{t("account.address")}</Label>
                <Input id="line1" name="line1" value={form.line1} onChange={handleChange} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="line2">Apartment, suite, etc. (optional)</Label>
                <Input id="line2" name="line2" value={form.line2} onChange={handleChange} />
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="city">{t("account.city")}</Label>
                  <Input id="city" name="city" value={form.city} onChange={handleChange} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="state">{t("account.state")}</Label>
                  {/* A picker for US addresses, free text for everywhere else.
                      A hardcoded US list on an international form is a buyer
                      who cannot enter their own address. */}
                  {form.country.trim().toUpperCase() === "US" ? (
                    <Select
                      value={form.state}
                      onValueChange={(value) =>
                        // onValueChange can hand back null when the
                        // selection is cleared; the form field is a string.
                        setForm((f) => ({ ...f, state: value ?? "" }))
                      }
                      required
                    >
                      <SelectTrigger id="state" aria-label={t("account.state")}>
                        <SelectValue placeholder={t("checkout.selectState")} />
                      </SelectTrigger>
                      <SelectContent>
                        {US_STATES.map((state) => (
                          <SelectItem key={state.code} value={state.code}>
                            {state.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input id="state" name="state" value={form.state} onChange={handleChange} required />
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="postalCode">{t("account.zipCode")}</Label>
                  <Input id="postalCode" name="postalCode" value={form.postalCode} onChange={handleChange} required />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t("checkout.shippingMethod")}</CardTitle>
            </CardHeader>
            <CardContent>
              {!quote && !calcing && (
                <p className="text-sm text-muted-foreground">{t("checkout.fillAddress")}</p>
              )}
              {calcing && !quote && (
                <div className="space-y-2" aria-busy="true" aria-live="polite">
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Calculating shipping &amp; tax…
                  </p>
                  {/* Skeleton rows keep the panel from collapsing during the
                      shipping/tax round-trip and signal that options are
                      loading. */}
                  <div className="space-y-2" aria-hidden="true">
                    {[0, 1].map((i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between rounded-md border border-border p-3"
                      >
                        <div className="h-4 w-40 animate-pulse rounded bg-muted" />
                        <div className="h-4 w-12 animate-pulse rounded bg-muted" />
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {quote && quote.unavailable && (
                <p className="text-sm text-muted-foreground">
                  No shipping rates available for this address. The store
                  may not ship here, or shipping is configured to be
                  calculated at fulfillment time.
                </p>
              )}
              {quote && quote.methods.length > 0 && (
                // Only block interaction during the method-lock round-trip.
                // A background rate refresh (`calcing`) must NOT disable the
                // radios — the options are already visible, and disabling them
                // for the multi-second recalc is what made the section feel
                // frozen. If a refresh changes the chosen method's rate, the
                // reconcile in the calc effect drops the stale selection.
                <fieldset className="space-y-2" disabled={methodLocking}>
                  {calcing && (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      Updating rates for your address…
                    </p>
                  )}
                  {quote.methods.map((m) => {
                    const selected = lockedMethod?.id === m.id
                    return (
                      <label
                        key={m.id}
                        className={`flex cursor-pointer items-center justify-between rounded-md border p-3 text-sm transition ${
                          selected
                            ? "border-foreground bg-accent"
                            : "border-border hover:bg-accent/50"
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <input
                            type="radio"
                            name="shippingMethod"
                            value={m.id}
                            checked={selected}
                            onChange={() => void handleSelectMethod(m)}
                            className="accent-foreground"
                          />
                          <span>
                            <span className="font-medium">{m.label}</span>
                            {m.deliveryWindowLabel && (
                              <span className="ml-2 text-xs text-muted-foreground">
                                {m.deliveryWindowLabel}
                              </span>
                            )}
                          </span>
                        </span>
                        <span className="tabular-nums">
                          {m.amount === 0 ? "Free" : formatPrice(m.amount, m.currency)}
                        </span>
                      </label>
                    )
                  })}
                </fieldset>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t("checkout.payment")}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Card details are collected by Throttle&apos;s PCI-scoped iframe
                on the next step. Submit your shipping details to continue.
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-2">
          <Card className="sticky top-24">
            <CardHeader>
              <CardTitle className="text-lg">{t("checkout.orderSummary")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {items.map((item) => (
                <div key={item.variantId} className="flex justify-between text-sm">
                  <span className="text-muted-foreground">
                    {item.name} &times; {item.quantity}
                  </span>
                  <span>{formatPrice(item.lineTotal)}</span>
                </div>
              ))}
              <Separator />
              <DiscountInput />
              <CartSummary
                subtotal={subtotal}
                shipping={lockedMethod ? lockedMethod.amount : null}
                tax={quote?.taxTotal ?? 0}
              />
              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={submitting || needsShippingChoice}
              >
                {submitting ? "Creating session..." : "Continue to Payment"}
              </Button>
              {needsShippingChoice && (
                <p className="text-center text-xs text-muted-foreground">{t("checkout.selectShipping")}</p>
              )}
            </CardContent>
          </Card>
        </div>
      </form>
    </div>
  )
}
