"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import { useTranslations } from "next-intl"

/**
 * Newsletter signup.
 *
 * This used to be a `setTimeout` that showed "Thanks for subscribing!" and
 * dropped the address. It sits in the footer, so it made that promise on
 * every page. It posts to /api/newsletter now, and every outcome it reports
 * is one that actually happened.
 */
export function NewsletterForm() {
  const t = useTranslations("common")
  const [email, setEmail] = useState("")
  const [company, setCompany] = useState("")
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!email.trim() || loading) return

    setLoading(true)
    try {
      const response = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), company }),
      })

      if (response.ok) {
        toast.success("Thanks for subscribing!")
        setEmail("")
        return
      }

      const data = (await response.json().catch(() => null)) as
        | { error?: string }
        | null
      toast.error(data?.error ?? "Something went wrong. Please try again.")
    } catch {
      // A network failure is not a subscription.
      toast.error("Couldn't reach the server. Please check your connection.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-8 flex w-full max-w-md gap-2">
      <input
        type="email"
        placeholder={t("emailPlaceholder")}
        aria-label={t("newsletterEmailLabel")}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
        className="flex-1 rounded-md border border-neutral-700 bg-neutral-800 px-4 py-2 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-white/20"
      />
      {/* Honeypot: hidden from people, irresistible to bots. */}
      <input
        type="text"
        name="company"
        value={company}
        onChange={(e) => setCompany(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="sr-only"
      />
      <Button variant="secondary" type="submit" disabled={loading}>
        {loading ? "..." : t("subscribe")}
      </Button>
    </form>
  )
}
