"use client"

/**
 * Carries the confirmation token from the checkout page to the success page.
 *
 * sessionStorage, NOT the URL. A token in a query string is in the browser
 * history, in `document.referrer` on the next navigation, in every proxy and
 * access log along the way, and in whatever the buyer pastes into a support
 * chat when something looks wrong. It is also exactly the leak this
 * repository has already had to close once, at the referrer.
 *
 * The cost of sessionStorage is that it is per-tab and does not survive the
 * tab closing. A buyer who bookmarks the confirmation and opens it tomorrow
 * sees the order number without the line items - the same view a guest got
 * before any of this existed. That is the honest trade: their itemised
 * confirmation is in their email, and the alternative is a credential that
 * lives forever in a URL.
 */

const KEY_PREFIX = "order-confirmation-token"

/** Scoped per order so a second order in the same tab cannot read the first
 *  one's token, and so clearing one does not clear the other. */
function keyFor(orderId: string): string {
  return `${KEY_PREFIX}:${orderId}`
}

/**
 * Held against the session id at checkout, because the order id does not
 * exist yet when the token is minted.
 */
export function stashConfirmationToken(sessionId: string, token: string): void {
  try {
    sessionStorage.setItem(keyFor(sessionId), token)
  } catch {
    // Storage blocked. The guest sees the un-itemised confirmation, which is
    // a worse page, not a broken one.
  }
}

/** Move the token from the checkout session's key to the order's, once the
 *  payment embed finally tells us the order id. */
export function bindTokenToOrder(sessionId: string, orderId: string): void {
  try {
    const token = sessionStorage.getItem(keyFor(sessionId))
    if (!token) return
    sessionStorage.setItem(keyFor(orderId), token)
    sessionStorage.removeItem(keyFor(sessionId))
  } catch {
    // as above
  }
}

export function readConfirmationTokenFor(orderId: string): string | null {
  try {
    return sessionStorage.getItem(keyFor(orderId))
  } catch {
    return null
  }
}
