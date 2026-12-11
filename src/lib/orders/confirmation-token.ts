import "server-only"

import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto"
import { env } from "@/lib/env"

/**
 * A signed, cart-bound confirmation token, so a guest can see the order they
 * just placed and nobody else's.
 *
 * The problem this solves: `/checkout/success?order_id=ORD-123` is a plain
 * URL. A signed-in buyer's order is read browser-direct under their own
 * token, so the page can prove who is asking. A guest has no token and no
 * session - the server was deliberately left with neither - so an order id in
 * a query string was the only thing identifying them, and an order id is
 * shared, bookmarked, pasted into support chats and, depending on the
 * backend, guessable. Serving line items, an address and a total on that
 * basis is an IDOR with a nice confirmation screen around it.
 *
 * What is signed is the CART id, not the order id, because of when each one
 * exists. The server mints this while creating the checkout session, at which
 * point it knows the cart it just created a session for; the order id does
 * not exist yet and arrives in the browser afterwards, from the payment
 * embed. So the token says "whoever holds this was the one checking out cart
 * X", and redemption fetches the order server-side and hands it over only if
 * that order belongs to cart X. A stranger who guesses an order id holds no
 * token; a real buyer's token is bound to their own cart and opens nothing
 * else.
 *
 * It is a BEARER credential: whoever holds it, for the window it is valid,
 * can read that one order. That is why it is short-lived, why it never goes
 * in a URL (see the success page), and why redemption is rate limited.
 */

/** Keep it short. The confirmation is read seconds after checkout; the window
 *  only has to cover a slow payment and a buyer who leaves the tab sitting. */
const DEFAULT_TTL_SECONDS = 2 * 60 * 60

const VERSION = "v1"

export class ConfirmationTokenError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ConfirmationTokenError"
  }
}

/**
 * The signing key.
 *
 * `GUEST_ORDER_TOKEN_SECRET` when set. Otherwise derived from the Throttle
 * API key with HKDF and a purpose label - key separation, so this token can
 * never be confused with, or used to forge, anything else signed with that
 * key. Deriving rather than demanding a new env var is what keeps the
 * feature from being dead on arrival for every fork that already has
 * Throttle configured; rotating the API key invalidates tokens in flight,
 * which within a two-hour window is not a real cost.
 *
 * `null` when neither is available. The feature is then ABSENT - no token is
 * minted and the route answers 503 - rather than falling back to a constant
 * or to no signature at all.
 */
export function getSigningKey(): Buffer | null {
  const explicit = env.GUEST_ORDER_TOKEN_SECRET?.trim()
  if (explicit) return Buffer.from(explicit, "utf8")

  const apiKey = env.THROTTLE_API_KEY?.trim()
  if (!apiKey) return null

  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(apiKey, "utf8"),
      Buffer.alloc(0),
      Buffer.from("nextjs-throttle-starter/guest-order-confirmation/v1", "utf8"),
      32
    )
  )
}

/** Whether this store can issue confirmation tokens at all. */
export function isConfirmationTokenConfigured(): boolean {
  return getSigningKey() !== null
}

function ttlSeconds(): number {
  const raw = env.GUEST_ORDER_TOKEN_TTL_SECONDS
  if (!raw) return DEFAULT_TTL_SECONDS
  const parsed = Number.parseInt(raw, 10)
  // A nonsense value falls back rather than producing a token that never
  // expires or one that is already expired.
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_TTL_SECONDS
  return parsed
}

function sign(key: Buffer, body: string): string {
  return createHmac("sha256", key).update(body).digest("base64url")
}

/**
 * Mint a token for a cart. Returns `null` when the store has no signing key,
 * which the caller passes through as "no token" rather than treating as an
 * error - a store without one simply does not offer guests the itemisation.
 */
export function mintConfirmationToken(cartId: string): string | null {
  const key = getSigningKey()
  if (!key) return null
  if (!cartId) return null

  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds()
  // The cart id is base64url'd so the dot separator cannot appear inside it
  // and shift the field boundaries.
  const body = `${VERSION}.${Buffer.from(cartId, "utf8").toString("base64url")}.${expiresAt}`
  return `${body}.${sign(key, body)}`
}

/**
 * Verify a token and return the cart id it was minted for.
 *
 * Throws `ConfirmationTokenError` for anything that is not a valid,
 * unexpired token. The caller must not distinguish the reasons to the client
 * - "bad signature" and "expired" are the same 403 outside, or the response
 * becomes an oracle.
 */
export function readConfirmationToken(token: string): { cartId: string } {
  const key = getSigningKey()
  if (!key) throw new ConfirmationTokenError("No signing key configured.")

  const parts = token.split(".")
  if (parts.length !== 4) throw new ConfirmationTokenError("Malformed token.")

  const [version, encodedCartId, expiresRaw, providedSignature] = parts
  if (version !== VERSION) throw new ConfirmationTokenError("Unknown version.")

  const body = `${version}.${encodedCartId}.${expiresRaw}`
  const expected = sign(key, body)

  const expectedBuf = Buffer.from(expected, "base64url")
  const providedBuf = Buffer.from(providedSignature, "base64url")
  // Compare BEFORE looking at the expiry, and length-check first because
  // timingSafeEqual throws on a length mismatch.
  if (expectedBuf.length !== providedBuf.length) {
    throw new ConfirmationTokenError("Bad signature.")
  }
  if (!timingSafeEqual(expectedBuf, providedBuf)) {
    throw new ConfirmationTokenError("Bad signature.")
  }

  const expiresAt = Number.parseInt(expiresRaw, 10)
  if (!Number.isFinite(expiresAt)) {
    throw new ConfirmationTokenError("Malformed expiry.")
  }
  if (Math.floor(Date.now() / 1000) >= expiresAt) {
    throw new ConfirmationTokenError("Token expired.")
  }

  const cartId = Buffer.from(encodedCartId, "base64url").toString("utf8")
  if (!cartId) throw new ConfirmationTokenError("Empty cart id.")

  return { cartId }
}
