/**
 * The header a cart-ownership token travels in.
 *
 * Deliberately NOT "server-only": the browser store and the checkout page
 * import this to set the header, and the routes import it to read it. One
 * constant, so the two halves cannot drift apart into a silently unsent
 * proof - which would look like an unowned cart and degrade every shopper
 * into a fresh cart on every action.
 *
 * A header rather than the URL, for the reason the confirmation token is not
 * in the URL either: a query string lands in the history, in
 * `document.referrer` on the next navigation, and in every proxy log on the
 * way. A body is no good here because two of these routes are DELETEs.
 *
 * It falls out of this that these routes can no longer be driven
 * cross-origin: a form post cannot set a custom header, and an XHR that
 * tries is preflighted and refused. Ownership proof is the CSRF defence.
 */
export const CART_TOKEN_HEADER = "x-throttle-cart-token"

/** Spread into a `fetch` headers object. Omits the header entirely when there
 *  is no token, so the server sees "unproven" rather than an empty string. */
export function cartTokenHeaders(
  token: string | null | undefined
): Record<string, string> {
  return token ? { [CART_TOKEN_HEADER]: token } : {}
}
