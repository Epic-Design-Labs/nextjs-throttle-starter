"use client"

import { useTransition } from "react"
import { useLocale, useTranslations } from "next-intl"
import { usePathname, useRouter } from "@/i18n/navigation"
import { routing } from "@/i18n/routing"
import { Globe } from "lucide-react"

/**
 * Language picker.
 *
 * Until this existed there was no way for any visitor to reach the Spanish
 * site: `getRequestConfig` always returned the default locale, so 199
 * translated strings were unreachable by route, cookie or header.
 *
 * It is a plain <select> rather than a styled dropdown on purpose. It works
 * before hydration, it is keyboard and screen-reader navigable for free, and
 * on mobile it opens the platform picker.
 */
const LOCALE_LABELS: Record<string, string> = {
  en: "English",
  es: "Español",
}

export function LocaleSwitcher() {
  const t = useTranslations("common")
  const locale = useLocale()
  const pathname = usePathname()
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  // Only worth showing when there is somewhere to switch to.
  if (routing.locales.length < 2) return null

  return (
    <label className="relative inline-flex items-center">
      <Globe className="pointer-events-none absolute left-2 h-4 w-4 text-muted-foreground" />
      <span className="sr-only">{t("language")}</span>
      <select
        value={locale}
        disabled={isPending}
        onChange={(event) => {
          const next = event.target.value
          // `pathname` here is the path WITHOUT the locale prefix, so this
          // lands on the same page in the other language rather than sending
          // the reader back to the home page.
          startTransition(() => {
            router.replace(pathname, { locale: next })
          })
        }}
        className="appearance-none rounded-md border bg-transparent py-1.5 pl-8 pr-7 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
      >
        {routing.locales.map((value) => (
          <option key={value} value={value}>
            {LOCALE_LABELS[value] ?? value}
          </option>
        ))}
      </select>
    </label>
  )
}
