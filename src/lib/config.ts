// ============================================================================
// Store Configuration — Single source of truth for all store-wide settings.
// Edit this file to customize the store name, contact info, social links, etc.
// ============================================================================

export const siteConfig = {
  // Branding
  name: "Next.js Ecommerce Starter",
  tagline: "A free, open-source Next.js ecommerce template.",
  description:
    "A free, production-ready Next.js ecommerce starter template built with Tailwind CSS and shadcn/ui. Responsive, accessible, SEO optimized, and ready to connect to any checkout system. Built by Epic Design Labs.",

  // Announcement bar. Your own copy, or null to derive the free-shipping
  // message from freeShippingThreshold (and show nothing when the offer is
  // off). Set "" to hide it outright.
  //
  // It ships as null rather than as hardcoded text on purpose: the previous
  // default said "orders over $75" regardless of the threshold, so turning the
  // offer off left the banner promising it anyway. Copy that repeats a
  // configured number diverges from it the first time someone changes one.
  announcement: null as string | null,

  // URLs
  url: process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:3000",

  /**
   * Who built this storefront, shown in the footer and on the About page.
   *
   * It used to be `epicdesignlabs.com` hardcoded in five places across the
   * footer, the home page and About. A fork inherited all five, so a store
   * that had nothing to do with that studio credited and linked to it on
   * every page. Set `attribution: null` to remove the credit everywhere, or
   * change the name and url to your own - one edit, not five.
   */
  attribution: {
    name: "Epic Design Labs",
    url: "https://epicdesignlabs.com",
  } as { name: string; url: string } | null,

  // Contact
  //
  // These ship as empty placeholders on purpose. A starter that ships a real
  // inbox sends a client's preview enquiries to whoever built the starter -
  // which has happened: demo contact details reached a client preview, linked
  // from the footer, and were found in prelaunch QA rather than by us.
  //
  // The contact form reads the inbox from CONTACT_INBOX first and falls back
  // to `email` here. With neither set the form says it cannot take messages
  // instead of pretending to send them.
  contact: {
    // `as string` so a project filling these in does not fight the literal
    // type that an empty default would otherwise infer.
    email: "" as string,
    phone: "" as string,
    address: {
      street: "",
      suite: "",
      city: "",
      state: "",
      zip: "",
    },
  },

  // Social links (set to "" to hide). Empty by default for the same reason
  // the contact block is: an unedited starter must not point a client's
  // storefront at someone else's accounts.
  social: {
    twitter: "",
    instagram: "",
    facebook: "",
    youtube: "",
    tiktok: "",
  },

  // Shipping
  //
  // 0 means the free-shipping offer is OFF, not "every order qualifies". Check
  // it with freeShippingOffered() from src/lib/shipping-offer.ts, never with a
  // bare `subtotal >= freeShippingThreshold` - that comparison is true for
  // every order at 0 and turns a disabled feature into a promise the checkout
  // will not keep.
  //
  // The general rule, which applies to any setting here: a default of 0 or null
  // that means *disabled* must be checked for disabled-ness, never compared
  // numerically.
  freeShippingThreshold: 7500, // in cents ($75.00); 0 disables the offer
  // Return window advertised beside every product, in days.
  //
  // 0 means "say nothing", NOT "returns within zero days". The product page
  // used to state "30-day hassle-free returns" in hardcoded English, which
  // every fork inherited and no fork had agreed to - the same invented
  // promise that content/policies/returns.md ships as a draft to avoid.
  // Set it to your real window, and keep it in step with that policy.
  returnWindowDays: 0,
  // Display-only, and deliberately unused by the cart summary: tax shown to a
  // buyer comes from the live Throttle quote at checkout, never from a local
  // guess. Kept for marketing copy or a project that wants an explicit
  // "estimated tax" surface of its own.
  taxRate: 0.08, // 8%

  // Currency & locale
  currency: "USD",
  locale: "en-US",

  // Legal
  copyrightYear: new Date().getFullYear(),
} as const

export type SiteConfig = typeof siteConfig

/**
 * The inbox the contact form delivers to, or null if the store has none.
 *
 * CONTACT_INBOX wins so a project can point at a real inbox without editing
 * tracked config. Returns null rather than a placeholder so the caller can
 * tell the buyer the truth.
 */
export function contactInbox(): string | null {
  const fromEnv = process.env.CONTACT_INBOX?.trim()
  if (fromEnv) return fromEnv
  const configured = siteConfig.contact.email.trim()
  return configured === "" ? null : configured
}
