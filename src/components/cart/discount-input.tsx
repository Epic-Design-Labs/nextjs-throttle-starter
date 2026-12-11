"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { X } from "lucide-react"
import { useCartStore } from "@/store/cart"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

export function DiscountInput() {
  const t = useTranslations()
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const applied = useCartStore((s) => s.appliedDiscount)
  const applyDiscountCode = useCartStore((s) => s.applyDiscountCode)
  const removeDiscountCode = useCartStore((s) => s.removeDiscountCode)
  const items = useCartStore((s) => s.items)

  async function handleApply(e?: React.FormEvent) {
    e?.preventDefault()
    if (items.length === 0) {
      toast.error("Add an item before applying a discount.")
      return
    }
    const trimmed = code.trim()
    if (!trimmed) return
    setBusy(true)
    try {
      await applyDiscountCode(trimmed)
      toast.success(`Code ${trimmed.toUpperCase()} applied`)
      setCode("")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not apply.")
    } finally {
      setBusy(false)
    }
  }

  async function handleRemove() {
    setBusy(true)
    try {
      await removeDiscountCode()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove.")
    } finally {
      setBusy(false)
    }
  }

  if (applied) {
    return (
      <div className="flex items-center justify-between rounded-md border border-success/40 bg-success/5 px-3 py-2 text-sm">
        <span>
          <span className="text-muted-foreground">{t("common.code")}</span>
          <span className="font-mono">{applied.code}</span>
          <span className="text-muted-foreground"> applied</span>
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={handleRemove}
          disabled={busy}
          aria-label={t("cart.removeDiscountCode")}
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
    )
  }

  // NOT a <form>. This renders inside the checkout page's own form, and a
  // browser drops a nested form tag entirely - so "Apply" submitted the
  // CHECKOUT form and reloaded the page, losing what the buyer had typed.
  // Enter is handled here instead, which keeps the same keyboard behaviour
  // without the nesting.
  return (
    <div className="flex items-center gap-2">
      <Input
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            if (!busy && code.trim()) void handleApply()
          }
        }}
        placeholder={t("cart.discountCode")}
        autoComplete="off"
        spellCheck={false}
        className="h-9 font-mono text-sm uppercase"
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => void handleApply()}
        disabled={busy || !code.trim()}
      >
        {busy ? "…" : "Apply"}
      </Button>
    </div>
  )
}
