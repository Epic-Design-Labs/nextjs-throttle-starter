# Next.js + Throttle Ecommerce Starter

A free, open-source, production-ready ecommerce starter built with **Next.js**, **Tailwind CSS**, and **shadcn/ui**, pre-integrated with **[Throttle](https://usethrottle.dev)** as the commerce engine for carts, checkout sessions, payments, and orders.

**[Throttle Docs](https://docs.usethrottle.dev)** · **[Live Demo](https://nextjsecommercestarter.com)** · **[Customization Guide](docs/CUSTOMIZATION.md)** · **[Report Issue](https://github.com/Epic-Design-Labs/nextjs-throttle-starter/issues)**

Built by [Epic Design Labs](https://epicdesignlabs.com)

## Features

- **Product Catalog** — Browse, filter, sort, search across 14 demo products in 5 categories
- **Shopping Cart** — Slide-out drawer with optimistic UI, **synced to Throttle in real time** (cart materialises in Throttle on the first add and stays in sync through every quantity / remove)
- **Wishlist** — Save products with heart icons, persisted to localStorage
- **Checkout** — Throttle [`PaymentEmbed`](https://docs.usethrottle.dev/developers/embedded-checkout) iframe over a **cart-backed session**, **shipping form prefilled from the signed-in buyer's saved address**, live shipping + tax quoting, discount codes, server-side pricing (no client tampering)
- **Buyer accounts** — [Throttle storefront auth](https://usethrottle.dev) (`@usethrottle/auth`): sign-in, sign-up, password reset and email verification, read browser-direct and scoped by the buyer's own token. No publishable key means the store runs signed-out; guest checkout is unaffected
- **Account** — One route, `/account`, rendering the SDK's tabbed dashboard: profile, addresses, orders, invoices, saved cards, subscriptions and security (password + active devices)
- **Brands** — Brand pages with product filtering
- **Subcategories** — Nested categories with accordion mobile menu
- **Search** — Cmd+K modal with instant results and popular searches
- **Content** — Blog posts and CMS pages authored as markdown + frontmatter (`content/blog/*.md`, `content/pages/*.md`), rendered with GFM on or off per page
- **Announcement Bar** — Dismissible top banner, configurable in one file
- **Recently Viewed** — Tracks and displays recently browsed products
- **Back to Top** — Smooth scroll button on long pages
- **SEO** — Dynamic metadata, Open Graph, canonical URLs, sitemap, robots.txt, structured data (Product, Organization, BreadcrumbList)
- **Accessibility** — Skip-to-content, focus traps, ARIA labels, keyboard navigation, 44px touch targets
- **i18n** — next-intl with English and Spanish translations
- **Responsive** — Mobile-first design, 1440px max-width, full-width cart/menu on mobile
- **Security** — server-side pricing (no client price tampering), UUID validation at every dynamic route boundary (no SSRF), HMAC-SHA256 verification on the Throttle webhook, CSP/HSTS/X-Frame-Options via a composed proxy (Next 16 `proxy.ts`)

## Tech Stack

- **Next.js 16** (App Router, React Server Components)
- **TypeScript**
- **Tailwind CSS v4** + **shadcn/ui**
- **[Throttle SDKs](https://www.npmjs.com/org/usethrottle)** — `@usethrottle/cart`, `@usethrottle/checkout-sdk`, `@usethrottle/checkout-react`, `@usethrottle/api-client`
- **[`@usethrottle/auth`](https://www.npmjs.com/package/@usethrottle/auth)** — buyer accounts, with drop-in auth and account UI
- **Zustand** (client cart UX state + legacy auth fallback)
- **Zod** (form / route-handler validation)
- **next-intl** (internationalization)
- **Sonner** (toast notifications)
- **Inter** (Google Font via next/font)
- **Vitest** (unit tests) + a Playwright-driven smoke script

## Quick Start

```bash
# Requires Node.js 22+ (see .nvmrc / package.json engines)
git clone https://github.com/Epic-Design-Labs/nextjs-throttle-starter.git
cd nextjs-throttle-starter
cp .env.local.example .env.local
# Fill in THROTTLE_API_KEY + THROTTLE_STORE_ID from https://app.usethrottle.dev
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

> **Node 22 is a hard requirement**, not a preference: on Node 20 Vitest dies at
> startup with `ERR_REQUIRE_ESM`, which reads like a broken test suite rather
> than a wrong runtime. Check `node -v` first.

> **`npm run dev` is wrapped by a watchdog** that hard-kills the dev process
> tree if it leaks memory or enters a restart storm - a real hazard that has
> crashed hosts, not a theoretical one. `scripts/dev.mjs` picks the right
> implementation for your platform (`dev-watchdog.sh` on macOS/Linux,
> `dev-watchdog.ps1` on Windows), so there is nothing to configure; both print
> `dev-watchdog: armed ...` with their limits on startup. Tune with
> `DEV_RSS_LIMIT_MB`, `DEV_MAX_PROCS`, `DEV_MAX_RESTARTS`, or use
> `npm run dev:unguarded` for a bare `next dev`.
>
> **Read [docs/dev-server-memory-leak.md](docs/dev-server-memory-leak.md)** before
> raising a limit or bypassing the watchdog - it covers the two different causes
> of runaway `node` processes and how to tell them apart.

### Required environment variables

**Throttle (commerce)**

| Var | Purpose |
|-----|---------|
| `THROTTLE_API_KEY` | Server-side secret key (`sk_…`) from the Throttle dashboard. Never expose to the browser. |
| `THROTTLE_STORE_ID` | UUID of the Throttle store you want carts/orders attached to. |
| `THROTTLE_WEBHOOK_SECRET` | Returned when you create a webhook endpoint. Verifies signatures on `/api/throttle/webhook`. |

**Buyer accounts (optional)**

| Var | Purpose |
|-----|---------|
| `NEXT_PUBLIC_THROTTLE_PUBLISHABLE_KEY` | Publishable key (`pk_…`) from the same Throttle store as `THROTTLE_API_KEY`. Public by design: the browser makes every buyer-scoped call and Throttle scopes it to the buyer's own token. |

Leave it unset and the storefront runs **permanently signed-out** — the auth and account pages say so, and guest checkout is unaffected. There is no mock sign-in fallback.

Test mode enforces the origin allow-list too, despite what the SDK README says about sandbox: an unlisted origin gets `403 origin_not_allowed`. Add your preview-deploy origins.

### Allow the embed origin

Throttle's `PaymentEmbed` only mounts when its `parentOrigin` is in your store's allow-list. Add your dev + production origins via the dashboard's Embed Config page or:

```bash
curl -X PUT https://api.usethrottle.dev/api/v1/embed-config \
  -H "x-api-key: $THROTTLE_API_KEY" \
  -H "content-type: application/json" \
  -d '{"allowed_origins":["http://localhost:3000","https://your-prod-domain.com"]}'
```

> The starter is built for **headless storefronts**. Merchant operations (orders, fulfillment, customers, discounts, subscriptions) live in Throttle's dashboard — there is no `/admin` section in this codebase. Clients who want an in-app admin build their own on top.

## Project Structure

```
src/
  app/
    (store)/                  # Storefront layout
      [slug]/                 # Product detail / category / brand
      shop/                   # Catalog with filters
      cart/, checkout/        # Cart + Throttle PaymentEmbed checkout
      account/                # Orders, addresses, settings (auth-gated)
      auth/                   # One catch-all route; the SDK's AuthFlow owns the views
    api/
      account/summary/        # Aggregated dashboard payload
      throttle/
        cart/                 # Real-time cart sync routes
        checkout-session/     # Mint Throttle PaymentEmbed session
        customer-addresses/   # Buyer-scoped address CRUD
        customer-payment-methods/ # List + set default + remove vaulted cards
        orders/               # Buyer-scoped order list + by-id (+ reorder)
        subscriptions/        # List + pause / resume / cancel
        webhook/              # Throttle event receiver (HMAC-verified)
      auth/me/                # Buyer identity + default address (prefill)
  components/
    ui/                       # shadcn/ui + custom
    layout/                   # Header, Footer, AnnouncementBar, BackToTop
    products/, cart/, search/, auth/, checkout/
  data/
    products.json             # Product catalog (Throttle is BYO-catalog)
  content/
    blog/*.md                 # Blog posts (markdown + frontmatter)
    pages/*.md                # CMS pages (markdown + frontmatter)
  lib/
    config.ts                 # Store name, contact, etc
    env.ts                    # Zod-validated env
    navigation.ts             # Menu config
    content/markdown.ts       # Markdown file loader (gray-matter)
    repositories/             # Data access (products JSON, blog/pages markdown)
    validators/               # Zod schemas
    redirects.ts              # Redirect rules consumed by next.config.ts
    analytics.ts              # Pluggable event hooks
    structured-data.ts        # JSON-LD builders (Product, Organization, …)
    auth/                     # isAuthConfigured + the publishable key
      types.ts                #   AuthProvider, AuthUser interfaces
      demo-provider.ts        #   stub when keys absent
      index.ts                #   picks active provider
    throttle/                 # Throttle SDK glue
      cart.ts, sessions.ts, orders.ts
      customers.ts, customer-addresses.ts, payment-methods.ts
      shipping-tax.ts         #   shipping quote + tax calculation
      subscriptions.ts        #   list / pause / resume / cancel
      webhook.ts              #   HMAC verify for /api/throttle/webhook
      checkout-provider.ts    #   implements local CheckoutProvider interface
      clients.ts              #   lazy SDK client singletons
      client.ts               #   ThrottleApiError + callThrottle wrapper
      types.ts                #   shared response shapes
    checkout/                 # Pluggable CheckoutProvider (Throttle default)
    http/
      validate.ts             # requireUuid — rejects non-UUID path params
      fetch-with-retry.ts     # bounded retry + per-attempt timeout for adapters
  store/                      # Zustand stores
    cart.ts                   #   cart + Throttle sync queue
    wishlist.ts, auth.ts      #   legacy auth (fallback)
    orders.ts, recently-viewed.ts
  types/                      # TypeScript types
  i18n/                       # next-intl config
  hooks/                      # useAuthGuard, useCurrentUser
  proxy.ts                    # Security headers + CSP (Next 16; was middleware.ts)
messages/
  en.json, es.json            # next-intl translations
tests/
  unit/*.test.ts              # Vitest units (pricing, webhook HMAC, validators)
  smoke-test.mjs              # Playwright-driven smoke run
  stubs/                      # server-only stub for the unit environment
scripts/
  dev.mjs                     # picks the watchdog for your platform
  dev-watchdog.sh             # POSIX watchdog around `next dev`
  dev-watchdog.ps1            # Windows watchdog (no process groups: walks the tree)
  seed-orders.sh              # push captured test orders via the Throttle API
.github/workflows/
  ci.yml                      # lint + unit tests + build on push / PR
docs/
  CUSTOMIZATION.md            # Full customization guide
  live-pim-dynamicparams.md   # Soft-404 recipe when pointing at a live PIM
  dev-server-memory-leak.md   # Why `npm run dev` runs under a watchdog
```

## Customization

Everything is configurable from a few key files:

| What | Where |
|------|-------|
| Store name, contact, social links | `src/lib/config.ts` |
| Theme colors (rating, wishlist, status) | `src/app/globals.css` |
| Navigation (desktop + mobile) | `src/lib/navigation.ts` |
| Products, categories, brands | `src/data/products.json` |
| Blog posts | `content/blog/*.md` (markdown + frontmatter) |
| CMS pages | `content/pages/*.md` (markdown + frontmatter) |
| Translations | `messages/en.json`, `messages/es.json` |
| Redirects | `src/lib/redirects.ts` (consumed by `next.config.ts`) |
| Build tuning (SSG timeout / concurrency) | `next.config.ts` — raise `staticPageGenerationTimeout` and uncomment `experimental.staticGenerationMaxConcurrency` when the repositories point at a live API |

See [CUSTOMIZATION.md](docs/CUSTOMIZATION.md) for the full guide.

## How the Throttle integration works

### Cart sync (real-time)

```
[Buyer]  → "Add to cart" on /shop or PDP
         → useCartStore optimistic local update (instant UI)
         → POST /api/throttle/cart                  (create Throttle cart, only once)
         → POST /api/throttle/cart/{id}/items       (variantId + quantity ONLY;
                                                     name and unitPrice come from
                                                     the server-side catalog)
         → maps Throttle line-item id ↔ local variantId
         → "Change quantity" → PATCH /…/items/{itemId}
         → "Remove"          → DELETE /…/items/{itemId}
         → "Clear cart"      → abandon Throttle cart; fresh one on next add
         → "Apply discount"  → POST/DELETE /…/{id}/discount
         → shipping + tax    → POST /…/{id}/shipping-tax  (quote rates, then
                                                           select a method)
```

All mutations run through a per-tab serial queue so a quick "add + update qty" can't race ahead of the original POST. The Throttle cart id and the local → Throttle line-item id mapping persist to localStorage so the cart survives reloads.

### Checkout

```
[Buyer]  → /checkout (form prefilled from /api/auth/me when signed in)
         → POST /api/throttle/cart/{id}/shipping-tax   (quote + select method)
         → POST /api/throttle/checkout-session         ({ throttleCartId, items, customer })
              ├─ Reuses the cart built up during browsing if still `open`,
              │   otherwise rebuilds one from local items
              ├─ Writes the buyer's shipping address onto the cart
              └─ Creates a CART-BACKED checkout session (@usethrottle/checkout-sdk)
                  with collect.shippingAddress = false — the cart already has it
         ← { id, url, status, metadata: { throttleCartId } }
         → Mounts <PaymentEmbed sessionId={id} /> from @usethrottle/checkout-react
              (the embed mints its own embed token from the session)
         → onSucceeded → /checkout/success?order_id=...
                          ↑ /api/throttle/orders/[id]
         → buyer backs out → POST /api/throttle/checkout-session/cancel
```

**No draft order is pre-created.** The session is bound to the cart, so the
capture finalizes one order carrying the cart's line items, address and totals —
which means **the order id does not exist until payment succeeds** and arrives via
the embed's `onSucceeded`, not in the session response.

### Authentication + customer mirror

```
[Buyer]  → /auth → <AuthFlow /> from @usethrottle/auth
         → signs in; the SDK holds the access token IN MEMORY
         → the guest cart id is handed to Throttle and claimed for the
           customer, so the eventual order inherits them
              ↑ src/components/auth/auth-provider.tsx

[Browser] → Throttle buyer plane, direct: orders, addresses, saved cards,
            invoices, subscriptions, profile, sessions. Every call is
            scoped by the buyer's own token.

There is NO server-side session. The access token never reaches the server,
Throttle publishes no JWKS, and the SDK has no server entry point - so no
route handler can identify a buyer, and none tries to.
```

### Throttle webhooks (post-payment)

```
[Throttle] → POST /api/throttle/webhook
              ├─ HMAC-SHA256 verify against THROTTLE_WEBHOOK_SECRET
              └─ fan out (order.created, payment.captured, payment.failed, …)
```

### Key files

| File | Purpose |
|------|---------|
| `src/lib/throttle/clients.ts` | Lazy `CartClient` + `CheckoutClient` singletons. |
| `src/lib/throttle/cart.ts` | `createCart`, `addCartItem(s)`, `updateCartItem`, `removeCartItem`, `getCart`, `getCartLineItems`, `setCartShippingAddress`, `applyDiscount`, `removeDiscount` — via `@usethrottle/cart`. |
| `src/lib/throttle/sessions.ts` | `createCartBackedSession`, `cancelCheckoutSession` via `@usethrottle/checkout-sdk`. |
| `src/lib/throttle/orders.ts` | `getOrder` via `checkout-sdk`; `listOrders` via `api-client`; `getOrderConfirmation` (hydrates line items from the backing cart when the order record doesn't embed them). |
| `src/lib/throttle/customers.ts` | `createCustomer`, `getCustomer`, `getCustomerByExternalId`. |
| `src/lib/throttle/customer-addresses.ts` | `listAddresses`, `createAddress`, `updateAddress`, `deleteAddress`, `saveAddressIfNew` — via `@usethrottle/api-client`. |
| `src/lib/throttle/payment-methods.ts` | `listPaymentMethods`, `setDefaultPaymentMethod`, `removePaymentMethod` — via `@usethrottle/api-client`. |
| `src/lib/throttle/shipping-tax.ts` | `calculateShippingTax`, `selectShippingMethod` — live rate quote + tax for the cart. |
| `src/lib/throttle/subscriptions.ts` | `listSubscriptions`, `getSubscription`, `pause`/`resume`/`cancelSubscription`. |
| `src/lib/throttle/webhook.ts` | `verifyThrottleSignature` (`X-Throttle-Signature`). |
| `src/lib/throttle/checkout-provider.ts` | Implements the local `CheckoutProvider` interface against Throttle. |
| `src/lib/auth/index.ts` | `isAuthConfigured` + the publishable key, and why there is deliberately no server session seam. |
| `src/lib/http/validate.ts` | `requireUuid` — boundary validation for dynamic route params; `assertSameOrigin` — lightweight CSRF guard for state-changing routes. |
| `src/lib/http/fetch-with-retry.ts` | `fetchWithRetry` — bounded retries, jittered backoff, per-attempt timeout for adapter fetches. The demo repositories read local files, so the live caller is the adapter template below. |
| `src/lib/repositories/api-product-repository.template.ts` | **Start here when swapping the catalog for a real API.** A `ProductRepository` with `fetchWithRetry`, two-layer caching, exact money parsing and 404-vs-outage handling already wired in, plus the day-0 questions to ask the catalog team. See [CUSTOMIZATION.md](docs/CUSTOMIZATION.md). |
| `src/app/api/throttle/cart/**` | Real-time cart sync (POST/PATCH/DELETE). |
| `src/app/api/throttle/checkout-session/route.ts` | Create the cart-backed PaymentEmbed session. |
| `src/app/api/throttle/checkout-session/cancel/route.ts` | Cancel the session when the buyer abandons the embed. |
| `src/app/api/throttle/cart/[cartId]/shipping-tax/route.ts` | Quote shipping rates + tax, and select a method. |
| `src/app/api/throttle/subscriptions/{,[id]}/route.ts` | Buyer-scoped subscription list + pause / resume / cancel. |
| `src/app/api/throttle/customer-addresses/**` | Buyer-scoped address CRUD. |
| `src/app/api/throttle/customer-payment-methods/**` | Buyer-scoped payment method list / set-default / remove. |
| `src/app/api/throttle/orders/{,[id]}/route.ts` | Buyer-scoped order list + by-id (ownership-checked). |
| `src/app/api/throttle/webhook/route.ts` | Throttle event receiver (HMAC-verified). |
| `src/app/api/auth/me/route.ts` | Returns identity + default address for checkout prefill. |
| `src/components/checkout/throttle-payment-embed.tsx` | Wrapper around `@usethrottle/checkout-react`'s `PaymentEmbed`. |

### Buyer accounts (Throttle storefront auth)

Accounts run on `@usethrottle/auth`. The browser talks to Throttle's buyer
plane directly and every call is scoped by the buyer's own token.

**There is deliberately no server-side session seam**, and it is worth knowing
why before anyone tries to add one back:

- the SDK ships no server entry point (`.`, `./react`, `./forms`,
  `./components`, `./styles.css`);
- the access token lives in memory in the browser client and is never written
  to storage, so client code cannot forward it;
- Throttle publishes no JWKS, so a forwarded token would not be locally
  verifiable anyway.

So no route handler identifies a buyer, and none tries. **Do not reintroduce a
client-supplied customer id on a server route** — it is forgeable.

What links a buyer to their order is the cart: `AuthProvider` hands the guest
cart to Throttle at sign-in (`claimCartOnSignIn`), and `ClaimNewCarts` claims
each new cart id while signed in — a restored session or an emptied cart would
otherwise check out with no customer attached.

**Files involved**

| File | Purpose |
|------|---------|
| `src/lib/auth/index.ts` | `isAuthConfigured`, the publishable key, and the reasoning above. |
| `src/components/auth/auth-provider.tsx` | Mounts `ThrottleProvider`; claims carts. Renders children untouched when unconfigured. |
| `src/hooks/use-throttle-account.ts` | **Guarded** re-exports of the buyer-plane hooks. Import these, not the SDK's: the SDK's throw without a provider, which would white-screen `/checkout` for every guest whenever the key is missing. |
| `src/app/(store)/auth/[[...view]]/` | One route for every auth view, via `AuthFlow`. `/auth/login`, `/auth/register` and `/auth/forgot-password` still land correctly. |
| `src/app/(store)/account/` | One route; `AccountDashboard` renders the panels. |

**Unconfigured is a first-class state.** Without a publishable key the store
runs signed-out: the auth and account pages say accounts are unavailable, the
header shows a plain sign-in link, and guest checkout is unaffected. The
previous fallback was a mock sign-in that printed working credentials on the
page.

**Known gap:** a guest's order confirmation shows the order reference but not
the line items. Showing those needs a signed, order-bound confirmation token
minted at checkout — the old server route "checked ownership" against a
session that no longer exists.

## Webhooks

One webhook surface ships with the starter, signature-verified and safe to enable in production.

### Throttle → `/api/throttle/webhook`

Receives post-payment events. Verified via HMAC-SHA256 against `THROTTLE_WEBHOOK_SECRET`.

```bash
curl -X POST https://api.usethrottle.dev/api/v1/webhook-endpoints \
  -H "x-api-key: $THROTTLE_API_KEY" \
  -H "content-type: application/json" \
  -d '{
    "url": "https://your-domain.com/api/throttle/webhook",
    "enabled_events": ["order.created", "order.completed", "payment.captured", "payment.failed"]
  }'
```

Copy the returned `secret` into `THROTTLE_WEBHOOK_SECRET`.

## Security guarantees

| Guarantee | How |
|-----------|-----|
| **No price tampering.** Server is the only source of truth for line-item prices. | `POST /api/throttle/cart/{id}/items` accepts only `{ variantId, quantity }`; `name`, `unitPrice`, `imageUrl`, `description` are read from `productRepository.findVariant(variantId)`. |
| **No buyer-scoped server routes at all.** There is nothing to enumerate. | Orders, addresses, saved cards and subscriptions are read by the browser from Throttle, scoped by the buyer's own token. The server routes that hold the secret key work from a cart id or a webhook signature and never identify a buyer — so no route can be tricked into answering for someone else. |
| **No SSRF via path traversal.** Dynamic route params can't redirect upstream fetches. | `requireUuid()` at every dynamic-route boundary rejects non-UUID segments with `400 invalid_id` before any id reaches the SDK. |
| **Webhooks verified.** The Throttle webhook is HMAC-verified before any handler runs. | `src/lib/throttle/webhook.ts` (HMAC-SHA256 + timestamp tolerance). |
| **CSP locked down.** Inline frames + external script origins explicitly allow-listed; no `'unsafe-eval'`. | `src/proxy.ts` serves a strict CSP allowing only `checkout.usethrottle.dev` to frame, plus per-connector fragments for the modules you enable. Buyer auth adds no origins: the SDK is bundled, not loaded from a vendor script. |

### Swapping the engine

`src/lib/checkout/index.ts` picks the active provider based on env. To swap to Stripe (or any other system), implement the `CheckoutProvider` interface and export it from there.

```typescript
interface CheckoutProvider {
  createSession(cart, customer?): Promise<CheckoutSession>
  getSession(sessionId): Promise<CheckoutSession>
  handleWebhook(payload, signature): Promise<WebhookResult>
}
```

## Pages

| Route | Description |
|-------|-------------|
| `/` | Home — hero, categories, featured products, developer CTA |
| `/shop` | Product catalog with filters and sorting |
| `/[slug]` | Product detail, category, or brand (auto-resolved) |
| `/cart` | Shopping cart |
| `/checkout` | Checkout form — shipping, live rates, discount, PaymentEmbed |
| `/checkout/success` | Order confirmation (reads `?order_id=`) |
| `/search` | Search (also available via Cmd+K modal) |
| `/wishlist` | Saved products |
| `/brands` | All brands |
| `/account` | The SDK's tabbed dashboard: profile, addresses, orders, invoices, saved cards, subscriptions, security. Signed out, it shows the sign-in card in place |
| `/auth` | Sign in, sign up, password reset and email verification, via `AuthFlow`. `/auth/login`, `/auth/register` and `/auth/forgot-password` all land here |
| `/blog`, `/blog/[slug]` | Blog index + post (markdown + frontmatter) |
| `/pages`, `/pages/[slug]` | CMS pages index + page (markdown + frontmatter) |
| `/about` | About the starter + Epic Design Labs |
| `/contact` | Contact details (static — no form handler until a mailer module lands) |
| `/faq` | FAQ accordion |
| `/policies/*` | Shipping, returns, privacy, terms |
| `/sitemap` | Human-readable sitemap (the XML for crawlers is at `/sitemap.xml`) |

## Scripts

| Script | What it does |
|--------|--------------|
| `npm run dev` | `next dev` under a platform-appropriate watchdog, via `scripts/dev.mjs`. Works on macOS, Linux and Windows. |
| `npm run dev:unguarded` | Bare `next dev`, no watchdog. The escape hatch - see [docs/dev-server-memory-leak.md](docs/dev-server-memory-leak.md) before reaching for it. |
| `npm run build` / `npm start` | Production build / serve. |
| `npm run lint` | ESLint (flat config). |
| `npm test` / `npm run test:watch` | Vitest unit suite (`tests/unit/**`). |
| `npm run test:smoke` | Playwright-driven smoke run against an already-running server — defaults to `http://localhost:3100`, override with `BASE_URL`. |
| `scripts/seed-orders.sh [count]` | Push captured test orders into the store over the API — TEST keys + the Card Simulator connector only. |

### Testing

Unit tests cover the parts where a regression is silent rather than loud:
server-side pricing, webhook HMAC verification (including timestamp tolerance),
the UUID/origin route guards, checkout-session cancellation, and the adapter
retry helper. They run in Vitest's `node` environment with a stub for
`server-only`, so server modules can be imported directly.

```bash
npm test              # once
npm run test:watch    # watch mode
```

`.github/workflows/ci.yml` runs lint → unit tests → build on every push and PR,
using the Node version in `.nvmrc`. **The build step runs with no secrets** —
every Throttle variable is optional (`src/lib/env.ts` defaults the rest),
so a fresh clone builds out of the box.

## Contributing / roadmap

The running backlog of starter changes — distilled from real builds, with
statuses, per-item "Done-when" checks and the reasoning behind what was
deferred — is kept in the team's internal notes rather than in this repository,
which is public. Ask for it before designing something new.

**Nothing in this repo may identify a client**: no names, domains, launch
dates, tax or shipping configuration, vendor stacks, or incidents on their
sites. Keep examples generic or drawn from the demo catalog.

## Need Help?

This starter is free and open source. If you need help customizing it or building a complete ecommerce solution:

- **Email**: support@epicdesignlabs.com
- **Website**: [epicdesignlabs.com](https://epicdesignlabs.com)
- **Issues**: [GitHub Issues](https://github.com/Epic-Design-Labs/nextjs-throttle-starter/issues)

## License

MIT — free for personal and commercial use.
