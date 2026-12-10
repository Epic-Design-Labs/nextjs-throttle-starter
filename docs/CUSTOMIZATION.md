# Customization Guide

How to customize this starter for your store. The storefront, theming,
catalog, and i18n are all driven by a few config files. The commerce
engine and buyer accounts ([Throttle](https://usethrottle.dev))
are pre-wired but swappable.

For the architecture of the Throttle integration (cart sync,
checkout, webhooks, customer mirror, security), see the **How the
Throttle integration works** and **Authentication** sections of the
[README](../README.md).

## Quick Start Checklist

1. Copy `.env.local.example` → `.env.local` and fill in your Throttle keys (see [Environment Variables](#environment-variables))
2. Update `src/lib/config.ts` with your store name, contact info, and social links
3. Update product data in `src/data/products.json` (images fall back to `public/images/products/placeholder.png`)
4. Edit theme colors in `src/app/globals.css`
5. Configure navigation in `src/lib/navigation.ts`

## Store Configuration

All store-wide settings live in one file: `src/lib/config.ts`

```typescript
export const siteConfig = {
  name: "Your Store Name",
  tagline: "Your tagline here.",
  contact: { email: "you@yourstore.com", ... },
  social: { instagram: "https://instagram.com/yourstore", ... },
  freeShippingThreshold: 7500, // $75.00 in cents
  taxRate: 0.08,
  currency: "USD",
  locale: "en-US",
}
```

Referenced by the header, footer, metadata, cart summary, trust signals, and more. Change it once, it updates everywhere.

> Note: `freeShippingThreshold` / `taxRate` here are display estimates used before checkout. At checkout, **real** shipping rates and tax come from Throttle's `shippingTax.calculateCart` (when a shipping/tax provider is connected to your Throttle store).

## Theme & Colors

Edit CSS variables in `src/app/globals.css` under `:root`:

```css
/* Base colors (shadcn/ui) */
--primary: oklch(0.205 0 0);        /* buttons, active states */
--secondary: oklch(0.97 0 0);       /* secondary buttons */
--destructive: oklch(0.577 0.245 27.325); /* errors, delete */

/* Store accent colors */
--rating: oklch(0.795 0.184 86.047);    /* star rating color */
--wishlist: oklch(0.637 0.237 25.331);  /* wishlist heart color */
--success: oklch(0.627 0.194 149.214);  /* checkmarks, success */

/* Order status badge colors */
--status-pending-bg: ...
--status-processing-bg: ...
```

Use them in Tailwind: `text-rating`, `fill-wishlist`, `bg-status-delivered-bg`, etc.

## Font

The store uses Inter via `next/font`. To change it, edit `src/app/layout.tsx`:

```typescript
import { Poppins } from "next/font/google"
const font = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700"] })
```

And update `--font-sans` in `globals.css`.

## Navigation

All menus (desktop nav, mobile menu) are configured in `src/lib/navigation.ts`:

```typescript
export const shopLinks = [
  { name: "Electronics", href: "/electronics" },
  // add/remove categories here
]

export const mobileMenuSections = [
  { label: "Shop", items: shopLinks },
  { label: "Account", items: accountLinks },
  { label: "Info", items: infoLinks },
]
```

## Products & Categories

Product data lives in `src/data/products.json`. To add a product:

1. Add the product object to the `products` array
2. Reference existing `categoryIds` or create new categories
3. Assign a `brandId` from the `brands` array
4. Set image URLs. Missing/broken images fall back to `public/images/products/placeholder.png` automatically (see `ProductImage` in `src/components/ui/product-image.tsx`)

> Image URLs that get sent to Throttle (cart line items, orders) must be **absolute** `http(s)` URLs — Throttle rejects relative paths. The cart sync route drops relative image URLs before sending; supply absolute CDN URLs in `products.json` if you want product images to appear on Throttle-side line items.

Note: this starter is **bring-your-own-catalog** — Throttle is the commerce engine (cart, checkout, orders, customers, subscriptions), but your product catalog lives in `products.json` (or whatever you swap in).

### Swapping the catalog for a real API

**Start from `src/lib/repositories/api-product-repository.template.ts`.** Copy it, rename it `<vendor>-product-repository.ts`, fill in its three marked sections, and export it from `src/lib/repositories/index.ts` in place of the JSON repository. Do not start from a blank file — the template already wires in the things that are easy to leave out and expensive to add later:

- **Retry, timeout and backoff.** Every request goes through `fetchWithRetry` (`src/lib/http/fetch-with-retry.ts`): bounded retries on 429/5xx and network errors, exponential backoff with jitter, and a timeout per attempt. Tunable per adapter with `<PREFIX>_FETCH_MAX_ATTEMPTS` / `<PREFIX>_FETCH_TIMEOUT_MS`. A transient upstream hiccup should not fail a page render, let alone a whole static build.
- **Two layers of caching, doing different jobs.** React `cache()` dedupes repeat calls inside one render (`generateMetadata` and the page asking the same question); the Data Cache (`next: { revalidate, tags }`) persists across requests and is what a webhook purges with `revalidateTag(CATALOG_CACHE_TAG)`.
- **Exact money parsing.** `toCents("66.34")` rather than `parseFloat * 100`, which is wrong in the general case — and a price one cent out is invisible until an invoice disagrees with a cart.
- **404 vs outage.** A missing product returns `null`; anything else keeps throwing, so an outage never gets cached as "this product does not exist".

The template also carries the four questions to put to the catalog team **on day 0**, because all four have changed type definitions on previous builds:

1. Can an item exist with **no price**? (Map it to an unpriced state, never to `0` — a `0` makes the store advertise a free product.)
2. What does a **removed** item return? (404 and 410 mean different things; a sold one-off is a URL that was indexed and linked.)
3. Is money a **number or a string**?
4. Is long-form copy **HTML or plain text**? (`Product.body` is rendered with `dangerouslySetInnerHTML` and must only ever hold trusted HTML.)

Two more worth settling before writing the client: is CORS origin-locked (so the adapter must stay server-only), and is there a **feed or cursor** endpoint for enumeration? `list(..., { limit: 10_000 })` is not enumeration — a real API caps the page size and returns page 1 with a `200`, which silently truncates `app/sitemap.ts` to a fraction of the catalog.

`CategoryRepository` and `BrandRepository` follow the same shape; the interfaces are in `src/types/index.ts`.

## Site Search

All four entry points - the header's search icon, Ctrl+K, `/search`, and
`/shop?q=` - go through one module, `src/lib/search/`. They rank identically
because they are the same code: the header modal calls `/api/search`, which
calls the same repository method `/search` does.

What it does out of the box, with no configuration:

- **AND across terms, any order, partial words.** "wireless headphones" and
  "headphones wireless" find the same thing; "wire head" still finds it.
- **Category and brand names.** Searching "headphones" or "Volt Audio" finds
  products whose own name never says it. Most backends only match a product
  name, so this is usually the single biggest improvement to a store's results.
- **Plurals.** "beanies" finds the Beanie; "assemblies" finds an Assembly.
- **SKUs**, exact or prefix, ranked first - and punctuation-insensitive, so
  `WH-BLK-001`, `wh blk 001` and `whblk001` are the same SKU.
- **A typo retry.** "headphnes" returns headphones with a "showing results for"
  note, rather than an empty page.
- **Wildcards stripped.** A query of `%` returns nothing. Many backends search
  with a SQL `LIKE`, where `%` matches everything - on one project a bare `%`
  returned the entire catalog.

### Adding store-specific aliases

Edit **`src/lib/search/aliases.ts`**. It is the only file in the module meant to
be edited per store, and it ships empty. There are two hooks:

**`REWRITES`** rewrite the raw query before it is split into terms. Use them
when shoppers type something the catalog spells differently:

```ts
export const REWRITES: Rewrite[] = [
  // "12 oz" / "12-ounce" -> 12oz, which is how the SKUs write it.
  [/\b(\d{1,2})[\s-]*(?:oz|ounce)s?\b/g, "$1oz"],
  // Two words the catalog writes as one.
  [/\bpour[\s-]*over\b/g, "pourover"],
]
```

Anchor them with `\b` and the `g` flag, or you will rewrite the middle of
a word.

**`TERM_FORMS`** map one term to every spelling that should match it:

```ts
export const TERM_FORMS: TermForms = {
  // One product, three spellings a shopper might type.
  tshirt: ["t-shirt", "tshirt", "t shirt"],
  pourover: ["pour-over", "pour over", "pourover"],
}
```

Two rules worth knowing:

- A term listed in `TERM_FORMS` opts **out** of automatic singular/plural
  handling, so list every form you want, including the term itself.
- Keep both lists short. They patch naming, they are not a synonym engine. If
  shoppers keep searching a word the catalog never uses, the better fix is
  usually to put that word in a product name or a category name.

Model numbers typed with a space or dash ("s 400", "HE-351") are joined
automatically - that is not store-specific, so it ships enabled.

### Merchandising

`Product.searchWeight` (lower first, absent last) orders results that are
**equally relevant**. It only ever breaks ties; it never lifts a weaker match
above a stronger one. Map a backend's own sort-order field onto it.

### Pointing search at a real backend

`src/lib/repositories/api-product-repository.template.ts` shows the shape: ask
the API once per term, intersect the results, then rank locally with
`searchProducts()` - and **pass it your categories and brands**, or a shopper
typing a category or brand name finds nothing.

## Blog & Pages (Markdown)

Blog posts and CMS pages are plain markdown files — no CMS required:

- `content/blog/<slug>.md` → `/blog/<slug>`
- `content/pages/<slug>.md` → `/pages/<slug>`

The **filename is the URL slug**; YAML frontmatter holds the metadata; the markdown body renders via `react-markdown` (GitHub-flavored markdown, XSS-safe — raw HTML in the source is not rendered).

```markdown
---
id: "post-7"
title: "My New Post"
excerpt: "A short summary for the listing page."
author: "The Team"
tags: ["guides"]
publishedAt: "2026-01-01T10:00:00Z"
---

## A heading

Body content in **markdown**. Internal [links](/contact) work too.
```

Add a post or page by dropping a new `.md` file in the folder — no code changes. Frontmatter fields map to the `BlogPost` / `CmsPage` types in `src/types/index.ts`. The loader is `src/lib/content/markdown.ts`; the repositories (`markdown-blog-repository.ts`, `markdown-page-repository.ts`) read these folders and are swappable like the product repository.

## Commerce Engine (Throttle)

Throttle is pre-wired as the commerce engine — cart sync, checkout sessions, the `PaymentEmbed`, orders, customers, addresses, payment methods, discounts, shipping/tax, and subscriptions. The wiring lives in `src/lib/throttle/*` and `src/app/api/throttle/*`.

**To use it**, set `THROTTLE_API_KEY` + `THROTTLE_STORE_ID` (see [Environment Variables](#environment-variables)) and allow your origin for the embed:

```bash
curl -X PUT https://api.usethrottle.dev/api/v1/embed-config \
  -H "x-api-key: $THROTTLE_API_KEY" \
  -H "content-type: application/json" \
  -d '{"allowed_origins":["http://localhost:3000","https://your-domain.com"]}'
```

Without `THROTTLE_API_KEY` + `THROTTLE_STORE_ID`, the starter falls back to a stub checkout provider so the UI keeps rendering — but no real cart/order/payment is created.

**To swap engines** (e.g. Stripe), the checkout layer is behind a pluggable interface:

```typescript
interface CheckoutProvider {
  createSession(cart, customer?): Promise<CheckoutSession>
  getSession(sessionId): Promise<CheckoutSession>
  handleWebhook(payload, signature): Promise<WebhookResult>
}
```

1. Create `src/lib/checkout/your-provider.ts` implementing `CheckoutProvider`
2. Re-point the export in `src/lib/checkout/index.ts`
3. Add a webhook route under `src/app/api/`

## Buyer accounts (Throttle storefront auth)

Accounts run on `@usethrottle/auth`. Set `NEXT_PUBLIC_THROTTLE_PUBLISHABLE_KEY`
(the `pk_...` from the same store as your API key) and sign-in, sign-up,
password reset, email verification and the whole account area work.

Leave it unset and the storefront runs permanently signed-out: `/auth` and
`/account` say accounts are unavailable, and guest checkout is unaffected.

**The browser owns the session.** The access token lives in memory in the
browser and never reaches the server, so no route handler can identify a buyer
and none tries. Account data is read browser-direct, scoped by the buyer's own
token. What links a buyer to their order is the cart, claimed for them at
sign-in - see `src/components/auth/auth-provider.tsx`.

**Import the guarded hooks** from `src/hooks/use-throttle-account.ts`, not the
SDK's. The SDK's hooks throw when no provider is mounted, which would
white-screen `/checkout` for every guest whenever the key is missing.

**To swap providers**, replace `src/components/auth/auth-provider.tsx`, the
guarded hooks, and the `/auth` and `/account` routes. Be aware that anything
needing a server-readable session is a bigger change than it looks: the
buyer-scoped server routes were deleted precisely because this SDK cannot
provide one.

## Internationalization (i18n)

The starter uses `next-intl` with translation files in `messages/`:

- `messages/en.json` — English (default)
- `messages/es.json` — Spanish (example)

```tsx
// Client components
import { useTranslations } from "next-intl"
const t = useTranslations("cart")

// Server components
import { getTranslations } from "next-intl/server"
const t = await getTranslations("shop")
```

To add a language: copy `messages/en.json` to `messages/<locale>.json`, translate, and add the locale to `src/i18n/config.ts`. For locale routing (`/en/`, `/fr/`), add `next-intl` proxy handling in `src/proxy.ts`.

## Analytics

Edit `src/lib/analytics.ts` to connect your analytics provider:

```typescript
export function trackEvent(name, properties) {
  // Replace with your provider:
  window.gtag?.("event", name, properties)
  // or: window.analytics?.track(name, properties)
  // or: posthog?.capture(name, properties)
}
```

Pre-defined ecommerce events include `addToCart`, `purchase`, `search`, `viewProduct`, `signUp`, `login`.

## Security Headers

Security headers + CSP are configured in `src/proxy.ts` (Next 16's replacement for `middleware.ts`). The CSP runs in `report-only` mode in development and enforces in production, and already allow-lists the Throttle checkout origin. Buyer auth needs no origins of its own - the SDK is bundled rather than loaded from a vendor script. It is *composed*: a `baseCsp` for the core storefront, a preview-only fragment (gated on `VERCEL_ENV`), and a `connectorCsp` array where each optional module registers its own origins. Add an entry there — or extend `baseCsp` — when you introduce external scripts (analytics, other SDKs).

## Environment Variables

All env vars are validated in `src/lib/env.ts` with Zod. Copy `.env.local.example` to `.env.local` and fill in:

**Throttle (commerce)**

| Var | Required | Purpose |
|-----|----------|---------|
| `THROTTLE_API_KEY` | yes | Server-side secret key (`sk_…`). |
| `THROTTLE_STORE_ID` | yes | UUID of the Throttle store/application carts + orders attach to. |
| `THROTTLE_WEBHOOK_SECRET` | for webhooks | Verifies signatures on `/api/throttle/webhook`. |

**Buyer accounts (optional)**

| Var | Required | Purpose |
|-----|----------|---------|
| `NEXT_PUBLIC_THROTTLE_PUBLISHABLE_KEY` | for accounts | Publishable key (`pk_…`) from the same store as `THROTTLE_API_KEY`. Unset means the store runs signed-out. |

Origin defaults (`NEXT_PUBLIC_THROTTLE_CHECKOUT_URL`, etc.) ship in the committed `.env` and rarely need changing — override in `.env.local` only if you point at a different environment.
