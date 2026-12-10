/**
 * Buyer accounts — Throttle storefront auth (`@usethrottle/auth`).
 *
 * ## There is deliberately no server-side session seam here
 *
 * This module used to export an `AuthProvider` with `getCurrentUser()`, which
 * route handlers called to learn who was asking. Under Throttle storefront
 * auth that cannot be implemented, and the reasons are worth knowing before
 * anyone tries to add it back:
 *
 * - `@usethrottle/auth` ships no server entry point. Its export map is
 *   `.`, `./react`, `./forms`, `./components`, `./styles.css`.
 * - The access token lives in memory inside the browser client and is never
 *   written to storage (only the refresh token is), so client code cannot
 *   forward it to the server.
 * - Throttle publishes no JWKS, so a forwarded token would not be locally
 *   verifiable anyway.
 *
 * ## What replaces it
 *
 * The browser talks to Throttle directly for everything buyer-scoped — orders,
 * addresses, saved cards, invoices, subscriptions, profile, sessions — and
 * Throttle scopes every call to the buyer's own token. Server routes that hold
 * the secret key never identify the buyer:
 *
 * - **Checkout:** the cart is claimed for the customer at sign-in, and again
 *   whenever a signed-in buyer starts a new cart, so the resulting order
 *   inherits the customer. See `src/components/auth/auth-provider.tsx`.
 *
 * **Do not reintroduce a client-supplied customer id on a server route.** It is
 * forgeable, and it was the shape of the old customer mirror.
 */

/**
 * Whether buyer accounts are available.
 *
 * Without a publishable key the storefront runs permanently signed-out: the
 * auth pages say so plainly, account pages send buyers to sign-in, and guest
 * checkout is unaffected. That is the honest unconfigured state - the previous
 * fallback was a mock sign-in that printed working credentials on the page.
 *
 * `NEXT_PUBLIC_*` is inlined at build time, so this is safe in server and
 * client components alike, and changing the key needs a redeploy.
 */
export const isAuthConfigured = Boolean(
  process.env.NEXT_PUBLIC_THROTTLE_PUBLISHABLE_KEY
)

/** The publishable key, or `""` when unconfigured. */
export const throttlePublishableKey =
  process.env.NEXT_PUBLIC_THROTTLE_PUBLISHABLE_KEY ?? ""
