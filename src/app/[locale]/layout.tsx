import type { Metadata } from "next"
import { Inter } from "next/font/google"
import { NextIntlClientProvider, hasLocale } from "next-intl"
import { getMessages, setRequestLocale } from "next-intl/server"
import { notFound } from "next/navigation"
import { routing } from "@/i18n/routing"
import { Toaster } from "sonner"
import { siteConfig } from "@/lib/config"
import { AuthProvider } from "@/components/auth/auth-provider"
import "@usethrottle/auth/styles.css"
import "../globals.css"
import { serializeJsonLd } from "@/lib/json-ld"
import { AnalyticsScripts } from "@/components/analytics/analytics-scripts"
import { ConsentBanner } from "@/components/analytics/consent-banner"

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
})

export const metadata: Metadata = {
  title: {
    default: `${siteConfig.name} — ${siteConfig.tagline}`,
    template: `%s | ${siteConfig.name}`,
  },
  description: siteConfig.description,
  metadataBase: new URL(siteConfig.url),
  openGraph: {
    type: "website",
    siteName: siteConfig.name,
    locale: siteConfig.locale.replace("-", "_"),
  },
}

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: siteConfig.name,
  url: siteConfig.url,
}

const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: siteConfig.name,
  url: siteConfig.url,
  potentialAction: {
    "@type": "SearchAction",
    target: `${siteConfig.url}/search?q={search_term_string}`,
    "query-input": "required name=search_term_string",
  },
}

/**
 * Render a page per locale rather than on demand.
 *
 * Without this every localized page becomes dynamic, which would quietly undo
 * the ISR posture set in #23.
 */
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }))
}

export default async function RootLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode
  params: Promise<{ locale: string }>
}>) {
  const { locale } = await params
  // An unknown prefix is a 404, not a silent fallback to English. Serving
  // English at /fr/shop tells a crawler the page exists in French.
  if (!hasLocale(routing.locales, locale)) notFound()

  // Required for the static rendering above: it tells next-intl which locale
  // this render is for, since there is no request to read.
  setRequestLocale(locale)

  const messages = await getMessages()

  const body = (
    <html lang={locale} className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-white">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd([organizationJsonLd, websiteJsonLd]),
          }}
        />
        <AuthProvider>
          <NextIntlClientProvider messages={messages}>
            {children}
            {/* Both render nothing when no provider is configured, which is
                the starter's default: no banner, no script, no events. */}
            <ConsentBanner />
          </NextIntlClientProvider>
        </AuthProvider>
        <Toaster position="bottom-right" />
        <AnalyticsScripts />
      </body>
    </html>
  )

  return body
}
