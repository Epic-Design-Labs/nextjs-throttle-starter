<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Working in this repo

- **The block above is managed by Next.js.** On Next 16.3+, `next dev` upserts
  `AGENTS.md` and `CLAUDE.md` in place when it detects an AI coding agent
  (`node_modules/next/dist/docs/01-app/02-guides/ai-agents.md`). Content outside
  the markers is preserved. If `git status` shows one of these files dirty after
  a dev run, commit or revert it deliberately — don't sweep it into an unrelated
  commit.
- **Node 22+ is required** (`.nvmrc`, `engines`). Vitest fails on Node 20 with a
  `ERR_REQUIRE_ESM` startup error from `vite/dist/node/index.js`, which looks
  like a broken test suite rather than a wrong runtime. Check `node -v` first.
- **`npm run dev` is wrapped** by a watchdog - `scripts/dev.mjs` dispatches to
  `dev-watchdog.sh` (POSIX) or `dev-watchdog.ps1` (Windows). It guards a Next 16
  hazard that has crashed hosts. `npm run dev:unguarded` is the bare `next dev`.
  Before raising a limit or bypassing it, read
  `docs/dev-server-memory-leak.md`: runaway `node` processes have two different
  causes there, and only one of them is a memory problem.
- **Never cache an outage.** No repository read on a page-render path may
  turn a backend error into "not found" or an empty list. ISR caches whatever
  a render returns, so a swallowed error is served as truth until the next
  revalidation, and nothing logs it. Let it throw. `.catch(() => [])` on a
  page is the shape to look for; it reads like graceful degradation and is the
  opposite. (Guards that are genuinely optional - a best-effort write after
  the response, say - are fine.)
- **Enumeration is not pagination.** Use `listAllSlugs()` for "every product".
  Asking `list()` for a huge `limit` works against the demo JSON and silently
  truncates against a real API, which caps the page size and returns page 1
  with a 200.
- **The demo catalog carries deliberately awkward rows, on purpose.** One
  product is `draft`, one is `archived`, and one is active with no price. They
  are load-bearing fixtures: before them every product was active and priced,
  so a whole class of visibility bug could not fail a test here - which is how
  unpublished products briefly became reachable when the product page moved to
  on-demand rendering. `tests/unit/catalog-fixtures.test.ts` asserts they still
  exist. Don't "tidy them up".
- **Taxonomy is prerendered; products render on demand.** `[slug]` ships
  `dynamicParams = true`, so do NOT add a `loading.tsx` to
  `src/app/(store)/[slug]/` - it commits a 200 before the resolver can call
  `notFound()`, turning every unknown URL into a soft-404. Existence is checked
  in `generateMetadata`, which runs before the response commits. See
  `docs/live-pim-dynamicparams.md`.
- **Policies ship as drafts, and that is the feature.** `content/policies/*.md`
  all carry `draft: true`, so an untouched starter 404s them, omits the
  footer's Legal column and leaves them out of the sitemap. Their text has
  invented shipping rates and a privacy policy no lawyer has read; a fork that
  launched with it would be publishing terms that are not its own. Don't
  publish them to make a page look finished. `showDrafts()` in
  `src/lib/content/visibility.ts` is the single rule - drafts show in
  `next dev`, hide in production, and `CONTENT_SHOW_DRAFTS` forces either way
  for a staging or pre-launch preview.
- **Prose belongs in `content/`, not in a component.** Policies and About are
  markdown. A page that needs a configured value uses a `{{token}}` from
  `src/lib/content/tokens.ts` - a closed set, not a template language. An
  unknown token renders literally on purpose: a policy that silently loses a
  sentence is the failure nobody notices.
- **Studio attribution comes from `siteConfig.attribution`.** It used to be
  `epicdesignlabs.com` hardcoded in five places, which every fork inherited.
  One edit changes or removes it everywhere.
- **The adapter template is where visibility bugs live.** The demo repository
  filters on status; a real API does not. Every visibility bug this repo has
  shipped sat in that gap and could not fail a test against the demo data. So
  `tests/unit/adapter-visibility.test.ts` drives the template against a stub
  backend that returns drafts, archived rows and unpriced items. Test a change
  to catalog visibility there, not only against the demo JSON - and note the
  stub's shape is the API's (`priceFinal`, `status`), not the storefront's.
- **A form that reports success must have succeeded.** The contact form and
  the newsletter both shipped as a `setTimeout` plus a cheerful toast, and the
  newsletter one sat in the footer of every page. Any new form follows the
  same shape: a provider resolved from the environment, `null` in production
  when unconfigured, a route that answers 503 rather than pretending, and a
  client that only celebrates on `response.ok`. Same for links - the footer's
  social icons were five `href="#"` and are now omitted unless
  `siteConfig.social` has a URL for them.
- **Security headers and CSP live in `src/proxy.ts`** — Next 16's replacement
  for `middleware.ts`. The CSP is composed: a base policy, a preview-only
  fragment, and a `connectorCsp` array that optional modules register into.
- **Locale lives in the URL, and metadata routes must not.** Routes sit under
  `src/app/[locale]/`, with `localePrefix: "as-needed"` - English stays at
  `/shop`, Spanish at `/es/shop`, so a fork's existing URLs don't move. Two
  traps. First, `src/proxy.ts` composes next-intl's middleware with the CSP
  and must return ITS response, not a fresh `NextResponse.next()`, or the
  redirect and locale cookie are discarded and the language never changes.
  Second, `/sitemap.xml` and `/robots.txt` have to bypass locale negotiation
  (`src/i18n/not-localized.ts`) - routed like pages they get rewritten to
  `/en/sitemap.xml`, 404, and the store silently stops being crawlable, with
  an hreflang header and a cookie attached to make it look healthy. Internal
  links go through `@/i18n/navigation`, never `next/link`: a plain
  `<Link href="/shop">` on a Spanish page switches the reader to English and
  nothing marks it as a bug. `tests/unit/i18n-routing.test.ts` guards all of
  it.

- **Translate the chrome, not the catalog, and never the brand.** UI copy goes
  through `t()`; a product or category name comes from the backend and is shown
  as the backend spells it; `siteConfig.name` is the store's own name and is
  the same in every language. Link tables carry a `labelKey`, not a `name` -
  `{ name: "All Brands" }` in a shared table put nine English labels in the
  Spanish footer and nothing marked it as a bug. A missing key is a 500 in
  production and a silent fallback in `next dev`, so
  `tests/unit/i18n-messages.test.ts` checks every `t("...")` against both
  catalogues, and checks the two catalogues have the same keys, no blanks, and
  the same `{placeholders}`.
- **A layout that translates must call `setRequestLocale` first.** Bare
  `getTranslations()` reads request state, which does not exist while a route
  is being statically generated. The store layout missed this and
  `/policies/shipping` answered 500 instead of 404 - every policy ships as a
  draft, so that route generates with zero params and every request took the
  failing path. `tsc`, lint, the build and the whole suite stayed green; the
  only trace was a `DYNAMIC_SERVER_USAGE` digest in the server log.
  `getTranslations({ locale })` takes the locale explicitly and reads nothing,
  which is why `generateMetadata` uses that form.

- **Markdown content is translated by filename, and a missing translation is
  not a 404.** `about.md` is the default locale, `about.es.md` is Spanish;
  the suffix only counts when it IS a configured locale, or a page named
  `v1.2-notes.md` becomes the slug `v1` in the locale `2-notes` and vanishes.
  A slug with no file in the requested locale falls back to the default one -
  a Spanish reader still gets `/es/about`, in English. What must NOT fall back
  is the SEO claim: `contentAlternates()` and the sitemap advertise only the
  locales a page is genuinely written in, because listing `/es/about` as the
  Spanish version and serving English is a duplicate-content signal, not a
  courtesy. `FallbackNotice` marks the seam wherever drafts are shown, so a
  half-translated site does not look finished in dev.

- **`CONTENT_SHOW_DRAFTS=1` against a production build poisons the ISR
  cache.** Pages rendered while drafts are visible are written to
  `.next/server/app/**`, and they keep being served after the flag comes back
  off - an unpublished policy stays reachable with no flag set and nothing in
  the logs. Preview drafts on a deployment with its own cache, or delete
  `.next` before serving without the flag.
- **Stars are absent, not zero, and the starter invents none.** The demo
  catalog carries no `rating` or `reviewCount`, so an untouched fork shows no
  stars anywhere. It used to ship 14 products rated 4.3-4.9 with review counts
  in the hundreds, and the product page published them to Google as an
  `aggregateRating` - fabricated social proof is a policy matter there, not a
  cosmetic one. `ReviewSummary` is optional and means both numbers or neither;
  `<StarRating />` renders NOTHING without one, and that rule lives in the
  component so the four surfaces cannot drift. A backend reporting "nothing has
  reviewed this" as `0 / 0` must map to undefined - the adapter template
  hardcoded `rating: 0, reviewCount: 0`, which put five empty stars on every
  product of every store that connected a real API. There is deliberately no
  development stand-in: a fake subscriber prints a line nobody ships, while
  fake review scores render as real stars on real staging sites.

- **Reviews come from a service, never from this repo.** `src/lib/reviews/` is
  the seam - env-gated provider, `null` when unconfigured, a route that answers
  503 rather than inventing a score, and `reviewsCsp()` registered in
  `connectorCsp` so the provider's widget is not silently blocked. It is
  fetched from a route and NOT folded into the product render: pages are
  cached, so a review service that is down during a revalidation would bake
  "no reviews" into the HTML and serve it as truth. A provider that cannot be
  reached THROWS; only a genuine 404 is `null`. Collapsing those two turns an
  outage into "nobody likes this product" across the whole catalog.

- **A store may only tell a shopper what its owner agreed to.** The product
  page promised "30-day hassle-free returns" in hardcoded English on every
  fork, and the FAQ was eight hardcoded answers inventing delivery estimates,
  a cancellation window, a list of accepted card brands, and a support address
  and phone number belonging to nobody. Claims are configured now:
  `returnWindowDays: 0` means SAY NOTHING, not "returns within zero days" -
  the same disabled-is-not-zero rule as `freeShippingThreshold`, checked for
  disabled-ness and never compared numerically. The FAQ is
  `content/faq/*.md`, every entry drafted like the policies, so an untouched
  starter 404s `/faq` and omits it from the footer, the HTML sitemap and
  `sitemap.xml` rather than linking at a 404. The gift-card answer is simply
  gone: the starter sells no gift cards, so there was no honest version of it.

- **A source-grep test must strip comments first.** Three separate guards in
  this repository have passed against code that still had the bug, because
  the comment EXPLAINING the removed line quoted the line. `content/faq`'s
  placeholder bodies quote `draft: true`; the adapter's doc comment quotes
  `rating: 0`; trust-signals quotes "30-day hassle-free". Parse the
  frontmatter, or strip `/*...*/` and `//...` before matching - see `code()`
  in `tests/unit/trust-claims.test.ts`.

- **Nothing is measured without permission, and the default is no
  analytics at all.** `src/lib/analytics/` is env-gated like the mailer and
  the reviews module, so an untouched fork runs no provider, loads no script
  and shows no cookie banner - a consent notice on a site that sets no
  cookies trains people to dismiss the real ones. With a provider
  configured, consent defaults to DENIED and `track()` drops events until the
  visitor agrees; they are never queued and flushed on acceptance, which
  would mean collecting the behaviour first and asking second. The provider's
  SCRIPT is injected only after consent, because a tag that loads early and
  is told about consent later has already set its cookie. Both checks live in
  `track()`, not at the ten call sites.

- **The event type is a closed union, and that is what keeps PII out.** The
  old module took `trackEvent(name: string, properties?: Record<string,
  unknown>)` and shipped a `search` event carrying the raw query - shoppers
  type names, emails and order numbers into a search box, and that went to a
  third party from a field nobody thinks of as a form. Only `resultCount`
  leaves now, the event has no field for the text, and `<TrackSearch />`
  takes no query prop so a call site cannot pass one. Money reaches the
  provider edge in minor units and is converted once, there.

- **A clean payload is half the job: the vendor script reads the URL too.**
  Keeping the search query out of our own event is the half that looks like
  the whole one. Every analytics script also collects `location.href` for
  itself - that is GA4's `page_location` and Plausible's `u` - and this
  storefront puts the query in `?q=` and the order id in
  `?order_id=`, so `/search?q=jane@example.com` reached the vendor with a
  spotless payload attached. Both providers run in MANUAL mode for that
  reason (`send_page_view: false`, `script.manual.js`) and pass a cleaned
  origin+pathname on EVERY call. Switching the automatic page view back on
  re-opens it, which is why a test asserts it is off.

- **The referrer is the query's other way out.** `Referrer-Policy` was
  `strict-origin-when-cross-origin`, whose "when-cross-origin" is the catch:
  it sends the FULL url on SAME-origin navigations. A shopper leaving
  `/search?q=jane@example.com` hands that query to every script on the next
  page through `document.referrer`, however clean the payload is. It is
  `strict-origin` now, set at the edge in `src/proxy.ts` so it covers any
  third-party script and not only the two in `src/lib/analytics`. GA4 is also
  handed an explicit cleaned `page_referrer`, because a fork that loosens the
  header should not quietly start leaking again; Plausible's browser script
  has no referrer override, so there the header is the only defence.

- **Refusing to send is not withdrawal.** `track()` dropping events stops
  OUR events and nothing else; a script already in the document keeps
  collecting on its own - page views on history changes, cookies, heartbeats
  - so a visitor who said yes and then no carried on being tracked. A loaded
  tag cannot be un-loaded, so withdrawal is expressed in each vendor's own
  terms through `provider.setConsent()` (`ga-disable-<id>`, a denied consent
  update, cookies cleared). Clearing walks the PARENT domains: GA4 writes
  `_ga` on the highest registrable domain, so on `shop.example.com` it lives
  on `.example.com` and a cleanup that only tries the current host leaves the
  visitor's tracking id intact after they said no. And it has to be reachable: the banner is gone
  after the first click, so `ManageAnalytics` in the footer reopens the
  choice. Consent that cannot be withdrawn as easily as it was given is not
  meaningfully consent.

- **Never sign an identifier the client supplied.** The checkout route took
  whatever `throttleCartId` the request body carried, reused that cart, wrote
  the request's shipping address onto it, and - once the guest confirmation
  existed - minted a token attesting the requester had been checking it out.
  Anyone who learned a stranger's open cart id could therefore steer that
  cart and be handed a token that opened the resulting order. A token over a
  client-supplied id attests to nothing. `src/lib/orders/cart-ownership.ts`
  is the proof: minted server-side in `POST /api/throttle/cart`, the one
  moment the server knows whose cart it is, and required before the checkout
  route will reuse a cart id. Unproven, the id is DROPPED and a fresh cart is
  built - so naming someone else's cart gets you your own new one, and
  expiry degrades to a new cart rather than a failed checkout. The two token
  purposes derive separate keys through `deriveSigningKey()`, so neither can
  forge the other.

- **A guest's confirmation is proved by a signed token, and the token binds
  the CART.** `/checkout/success?order_id=ORD-123` is a plain URL; serving
  line items, an address and a total on the strength of an order id is an
  IDOR with a confirmation screen around it. The cart is what is signed
  because of when each id exists: the server mints the token while creating
  the checkout session, when it knows the cart but the order does not exist
  yet - the order id arrives in the browser later, from the payment embed.
  Redemption fetches the order server-side and hands it over only if
  `order.cartId` matches the signed one, so a guessed order id opens nothing
  and a real buyer's token opens only their own. Both failures answer with
  the SAME 403: "that order exists but is not yours" is the sentence an
  enumeration attempt is looking for. No signing key means the feature is
  absent - no token, a 503, and the un-itemised confirmation - never an
  unsigned or constant-key fallback.

- **The token never goes in a URL.** It is held in sessionStorage and posted
  in a request body. A credential in a query string is in the history, in
  `document.referrer` on the next navigation, in every proxy log on the way,
  and in whatever the buyer pastes into a support chat. The cost is that it
  does not survive the tab: a bookmarked confirmation opened tomorrow shows
  the order number without the line items, which is the view a guest had
  before any of this and is why the itemised receipt is emailed.

- **Every route that takes a cart id in its path checks ownership first.**
  The id is a bearer name sitting in a URL, so `/api/throttle/cart/[cartId]/`
  items, discount and shipping-tax let anyone who learned a stranger's cart
  id add lines to it, change quantities, burn a single-use discount code, or
  drive its shipping quote. `guardCartRequest()` in
  `src/lib/orders/cart-guard.ts` is the one place that decides - ownership
  first, then how often this cart may be worked on - for the same reason the
  consent check lives inside `track()`: a handler added later that forgets
  the line is the bug, and seven copies of a check drift. It runs
  BEFORE any backend call - not only so an unauthorised request costs
  nothing, but because a check that ran after the lookup would answer 404 for
  an invented cart id and something else for a real one, which is an
  enumeration oracle with a refusal wrapped around it. Every refusal is the
  same 403 with the same sentence. There is deliberately no "unconfigured"
  branch: these routes already 503 without `THROTTLE_API_KEY` and
  `deriveSigningKey` falls back to it, so a reachable cart route can always
  sign, and the guard cannot degrade into waving everything through.

- **An unprovable cart is rebuilt, never refused to the shopper.** A cart
  persisted before ownership tokens existed, or one whose token aged out,
  would otherwise 403 on every action and strand a real buyer. The store
  treats 403 `cart_not_owned` exactly like a converted or missing cart -
  `isCartUnusableError()` in `src/store/cart.ts`, exported so the checkout
  page uses the same rule rather than a second copy of the list - and
  rebuilds from the local items. Same degradation as the checkout route:
  naming a cart you cannot prove gets you a new one of your own. The trap
  inside the rebuild is that `recreateCart()` must send the token it just
  minted, not `get().throttleCartToken`, which still holds the OLD cart's
  token until the swap at the end; sending that one fails ownership on every
  line and leaves the buyer with an empty server cart and no error. The
  checkout page has the same trap in its retry, and reads the token from
  `useCartStore.getState()` at call time instead of the effect's closure.

- **The proof travels in a header, and the header name has one home.**
  `CART_TOKEN_HEADER` in `src/lib/orders/cart-token-header.ts` is the only
  module in `src/lib/orders/` that is NOT `server-only`, because the browser
  store and the checkout page import it too. Two string literals would drift,
  the proof would stop being sent, and every shopper would be silently
  rebuilt into a fresh cart on every action - no error anywhere. A header
  rather than the URL for the usual reason, and rather than a body because
  two of these handlers are DELETEs. It falls out of this that the cart
  routes can no longer be driven cross-site: a form post cannot set a custom
  header and an XHR that tries is preflighted. Ownership proof is also the
  CSRF defence.

- **The cart limiter keys on the CART; every other limiter keys on the IP.**
  That is deliberate and the exception is the point. A contact form protects
  a mailbox, so one abuser is one address. The cart routes are the chattiest
  in the store, and a mobile carrier or an office NAT puts hundreds of
  unrelated shoppers behind one address - an IP-keyed limit there stops the
  busiest carrier's customers from shopping, silently, in a way that looks
  like the store is broken. Keying on the cart is only safe because the limit
  runs AFTER ownership is proven: keyed on a cart id straight off the URL,
  anyone could spend a stranger's budget and lock them out of their own cart,
  which turns a rate limit into a denial of service aimed at one shopper.
  `tests/unit/cart-rate-limit.test.ts` pins that ordering. Two IP-keyed
  buckets remain, both for the same reason - no proven cart to key on:
  `POST /api/throttle/cart`, the only route that allocates a backend resource
  with no proof at all, and ownership REFUSALS, counted only when the guard
  says no, so a shopper whose requests are proven never touches that bucket.

- **A 429 is not an unusable cart.** `isCartUnusableError()` lists 403, 404
  and 409 and must never grow a 429. A rebuild POSTs a new cart plus one
  request per line, so a client that rebuilt on every refusal would turn the
  rate limit into an amplifier pointed at the backend, which is the opposite
  of what it is for. The limits themselves are set so a person never reaches
  them: a limit a buyer trips is worse than no limit, because the failure is
  silent and looks like the store. Raise `CREATE_LIMIT` in
  `src/app/api/throttle/cart/route.ts` first if a busy fork sees shoppers
  unable to start a cart - it is the IP-keyed one, so it is the one NAT hits.

- **One bucket map, limits that differ by twenty times.** `src/lib/http/
  rate-limit.ts` is shared by every scope: 5 for the contact form, 6 for
  search, 20 for an order confirmation or a cart ownership refusal, 30 for
  cart creation, 120 for work on a proven cart. Its one rule is that a bucket
  which is ALREADY limited is never evicted, because resetting a blocked
  client is the bypass the design exists to prevent - and that rule has to be
  read against the limit the bucket was CREATED with, which is why `Bucket`
  carries its own `limit`. Read against the limit of whichever caller
  triggered the sweep, a request on the highest-limit scope walks straight
  through the blocked clients of every lower one and hands each a fresh
  allowance, from a scope the victim never touched. The bug was latent the
  moment the limits stopped matching and only became worth reaching when the
  cart routes added a 120. Adding a scope with a bigger limit is safe now;
  adding one that compares against anything but `bucket.limit` is not.
  `tests/unit/contact-hardening.test.ts` holds the line.

- **The starter backlog is kept outside this repo.** Findings distilled from
  client builds live in the team's internal notes, not in `docs/` - this
  repository is public, so nothing here may name a client, their domain, their
  tax or shipping configuration, their vendors, or an incident on their site.
  Ask for the current backlog before designing something new.
