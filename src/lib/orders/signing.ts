import "server-only"

import { hkdfSync } from "node:crypto"
import { env } from "@/lib/env"

/**
 * One secret, separate keys per purpose.
 *
 * `GUEST_ORDER_TOKEN_SECRET` when set, otherwise derived from the Throttle
 * API key. Either way the raw secret is never used to sign anything
 * directly: every caller asks for a key by PURPOSE, and HKDF gives each
 * purpose a key that cannot be used to forge the others. A cart-ownership
 * token and an order-confirmation token must not be interchangeable, and the
 * cheapest way to guarantee that is to make them unforgeable from each other
 * by construction rather than by remembering to check a field.
 *
 * `null` when nothing is configured. Callers treat that as "this feature is
 * absent", never as "sign it with a constant".
 */
export function deriveSigningKey(purpose: string): Buffer | null {
  const explicit = env.GUEST_ORDER_TOKEN_SECRET?.trim()
  const base = explicit || env.THROTTLE_API_KEY?.trim()
  if (!base) return null

  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(base, "utf8"),
      Buffer.alloc(0),
      Buffer.from(`nextjs-throttle-starter/${purpose}`, "utf8"),
      32
    )
  )
}

export function isSigningConfigured(): boolean {
  return deriveSigningKey("probe") !== null
}
