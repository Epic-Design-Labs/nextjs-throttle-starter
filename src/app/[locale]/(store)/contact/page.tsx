"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { PageHeader } from "@/components/ui/page-header"
import { Mail, Globe } from "lucide-react"
import { toast } from "sonner"
import { contactFormSchema } from "@/lib/validators"
import { siteConfig } from "@/lib/config"
import { useTranslations } from "next-intl"

const EMPTY = { name: "", email: "", subject: "", message: "" }

export default function ContactPage() {
  const t = useTranslations()
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState(EMPTY)
  // Honeypot. Hidden from buyers and from screen readers; bots fill it in.
  const [company, setCompany] = useState("")

  function handleChange(
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    const result = contactFormSchema.safeParse(form)
    if (!result.success) {
      toast.error(result.error.issues[0].message)
      return
    }

    setLoading(true)
    try {
      // This used to be a setTimeout and a success toast. The message went
      // nowhere and the buyer was told it had been sent. Report what actually
      // happened, including the failures.
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...result.data, company }),
      })

      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as {
          error?: string
        } | null
        toast.error(payload?.error ?? "We could not send your message.")
        return
      }

      toast.success("Message sent. We'll get back to you soon.")
      setForm(EMPTY)
    } catch {
      toast.error("We could not reach the server. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  const contactEmail = siteConfig.contact.email
  const websiteUrl = siteConfig.url

  return (
    <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8">
      <PageHeader
        title={t("contact.title")}
        description="Have a question about an order, a product, or anything else? Send us a message and we'll get back to you."
      />

      <div className="mt-12 grid gap-8 lg:grid-cols-3">
        {/* Contact info. Each card is configuration-driven and hides itself
            when unset, so an unedited starter shows nothing rather than
            someone else's details. */}
        <div className="space-y-4 lg:col-span-1">
          {contactEmail && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Mail className="h-4 w-4" />{t("auth.email")}</CardTitle>
              </CardHeader>
              <CardContent>
                <a
                  href={`mailto:${contactEmail}`}
                  className="text-sm text-muted-foreground hover:text-foreground hover:underline"
                >
                  {contactEmail}
                </a>
              </CardContent>
            </Card>
          )}
          {siteConfig.contact.phone && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Globe className="h-4 w-4" />{t("contact.phone")}</CardTitle>
              </CardHeader>
              <CardContent>
                <a
                  href={`tel:${siteConfig.contact.phone.replace(/[^\d+]/g, "")}`}
                  className="text-sm text-muted-foreground hover:text-foreground hover:underline"
                >
                  {siteConfig.contact.phone}
                </a>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Globe className="h-4 w-4" />{t("contact.website")}</CardTitle>
            </CardHeader>
            <CardContent>
              <a
                href={websiteUrl}
                className="text-sm text-muted-foreground hover:text-foreground hover:underline"
              >
                {websiteUrl.replace(/^https?:\/\//, "")}
              </a>
            </CardContent>
          </Card>
        </div>

        {/* Contact form */}
        <Card className="lg:col-span-2">
          <CardContent className="pt-6">
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="name">{t("contact.name")}</Label>
                  <Input
                    id="name"
                    name="name"
                    placeholder={t("contact.yourName")}
                    value={form.name}
                    onChange={handleChange}
                    required
                    aria-required="true"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">{t("auth.email")}</Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    placeholder={t("contact.emailPlaceholder")}
                    value={form.email}
                    onChange={handleChange}
                    required
                    aria-required="true"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="subject">{t("contact.subject")}</Label>
                <Input
                  id="subject"
                  name="subject"
                  placeholder={t("contact.whatCanWeHelp")}
                  value={form.subject}
                  onChange={handleChange}
                  required
                  aria-required="true"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="message">{t("contact.message")}</Label>
                <Textarea
                  id="message"
                  name="message"
                  placeholder={t("contact.subjectPlaceholder")}
                  rows={5}
                  value={form.message}
                  onChange={handleChange}
                  required
                  aria-required="true"
                />
              </div>

              {/* Honeypot: off-screen, not announced, never tab-focusable. */}
              <div aria-hidden="true" className="sr-only">
                <Label htmlFor="company">{t("footer.companyColumn")}</Label>
                <Input
                  id="company"
                  name="company"
                  tabIndex={-1}
                  autoComplete="off"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                />
              </div>

              <Button type="submit" className="w-full sm:w-auto" disabled={loading}>
                {loading ? t("contact.sending") : t("contact.send")}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
