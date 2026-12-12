import "server-only"

import { createHmac, timingSafeEqual } from "node:crypto"
import { deriveSigningKey } from "./signing"

/**
 * Proof that the browser asking about a cart is the one the server made it
 * for.
 *
 * A Throttle cart id is a bearer name: the checkout route used to take
 * whatever `throttleCartId` the request body carried and reuse that cart -
 * writing the requester's shipping address onto it, and (once the guest
 * confirmation existed) signing a token for it. Anyone who learned a
 * stranger's open cart id could therefore steer the stranger's cart and,
 * worse, be handed a token attesting they were the one checking it out. A
 * token that signs a client-supplied identifier attests to nothing.
 *
 * So the server mints this when IT creates the cart, which is the one moment
 * it knows whose cart it is, and the checkout route refuses to reuse a cart
 * id that does not come with a matching one.
 *
 * Long-lived on purpose: a cart in localStorage can be weeks old and a buyer
 * returning to it is a normal shopper, not an attack. Expiry degrades
 * gracefully - an unproven cart id is ignored and a fresh cart is built, so
 * the worst case is a new cart, never a failed checkout.
 */

const PURPOSE = "cart-ownership/v1"
const VERSION = "c1"
const TTL_SECONDS = 30 * 24 * 60 * 60

function sign(key: Buffer, body: string): string {
  return createHmac("sha256", key).update(body).digest("base64url")
}

/** `null` when the store has no signing key: ownership is then unprovable,
 *  and the checkout route treats every supplied cart id as unproven. */
export function mintCartToken(cartId: string): string | null {
  const key = deriveSigningKey(PURPOSE)
  if (!key || !cartId) return null

  const expiresAt = Math.floor(Date.now() / 1000) + TTL_SECONDS
  const body = `${VERSION}.${Buffer.from(cartId, "utf8").toString("base64url")}.${expiresAt}`
  return `${body}.${sign(key, body)}`
}

/**
 * True only for a valid, unexpired token minted for exactly this cart.
 *
 * Returns a boolean rather than throwing: the caller's response to "not
 * proven" is to ignore the cart id and build a fresh cart, which is a normal
 * outcome and not an error worth distinguishing to the client.
 */
export function verifyCartToken(
  token: string | undefined | null,
  cartId: string
): boolean {
  if (!token || !cartId) return false
  const key = deriveSigningKey(PURPOSE)
  if (!key) return false

  const parts = token.split(".")
  if (parts.length !== 4) return false
  const [version, encodedCartId, expiresRaw, provided] = parts
  if (version !== VERSION) return false

  const expected = sign(key, `${version}.${encodedCartId}.${expiresRaw}`)
  const expectedBuf = Buffer.from(expected, "base64url")
  const providedBuf = Buffer.from(provided, "base64url")
  if (expectedBuf.length !== providedBuf.length) return false
  if (!timingSafeEqual(expectedBuf, providedBuf)) return false

  const expiresAt = Number.parseInt(expiresRaw, 10)
  if (!Number.isFinite(expiresAt)) return false
  if (Math.floor(Date.now() / 1000) >= expiresAt) return false

  // The signature proves the token is ours; this proves it is THIS cart's.
  // Without it any valid cart token would open any cart.
  return Buffer.from(encodedCartId, "base64url").toString("utf8") === cartId
}
