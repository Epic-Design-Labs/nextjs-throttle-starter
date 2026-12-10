/**
 * A fixed-window rate limiter held in process memory.
 *
 * ## Know what this is before you rely on it
 *
 * The counter lives in one server process. On a single long-lived server that
 * is a real limit. On serverless (Vercel's default for route handlers) each
 * instance keeps its own counter and instances come and go, so the effective
 * limit is "per instance, until it is recycled" - useful against a stuck
 * retry loop or a casual script, useless against a distributed flood.
 *
 * It is here because the alternative in a starter is no limit at all, and
 * because the swap is small: give `check` the same signature backed by Redis
 * or your WAF and nothing else changes. Do that before a form that costs
 * money per submission goes live.
 */

export interface RateLimitResult {
  ok: boolean
  /** Requests left in the current window. */
  remaining: number
  /** When the window resets, ms since epoch. */
  resetAt: number
}

interface Bucket {
  count: number
  resetAt: number
}

const buckets = new Map<string, Bucket>()

/**
 * Hard ceiling on tracked keys. Without one, a caller who varies its apparent
 * identity gets the limiter to allocate a bucket per request, which is a
 * memory leak driven by a header.
 */
const MAX_BUCKETS = 10_000

function evictExpired(now: number) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key)
  }
}

/**
 * Make room for a new key, or report that there is none.
 *
 * Expired buckets are dropped. Live ones are NOT: evicting a live bucket
 * resets somebody's count, so an attacker able to mint enough distinct keys
 * could flush a limited client's bucket and start over. That is the bypass
 * this function exists to avoid, and it is why a full map fails closed
 * instead of making space.
 */
function hasRoomForNewKey(now: number): boolean {
  if (buckets.size < MAX_BUCKETS) return true
  evictExpired(now)
  return buckets.size < MAX_BUCKETS
}

export function checkRateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number }
): RateLimitResult {
  const now = Date.now()

  const existing = buckets.get(key)
  if (!existing || existing.resetAt <= now) {
    if (!buckets.has(key) && !hasRoomForNewKey(now)) {
      // Saturated. Refuse the new key rather than evict a live one. New
      // clients are turned away while this lasts, which is the right way for
      // a limiter to fail - and a sign you have outgrown an in-process one.
      console.warn(
        `[rate-limit] At capacity (${MAX_BUCKETS} keys); refusing new clients.`
      )
      return { ok: false, remaining: 0, resetAt: now + windowMs }
    }
    const resetAt = now + windowMs
    buckets.set(key, { count: 1, resetAt })
    return { ok: true, remaining: limit - 1, resetAt }
  }

  existing.count += 1
  const remaining = Math.max(0, limit - existing.count)
  return { ok: existing.count <= limit, remaining, resetAt: existing.resetAt }
}

/**
 * Client identity for rate limiting, taken from the RIGHT of
 * `x-forwarded-for` rather than the left.
 *
 * This matters. `x-forwarded-for` is "client, proxy1, proxy2 ...", and each
 * hop appends what it saw. A caller can send any value it likes, and those
 * forged entries land on the LEFT - so the left-most value, the one every
 * naive implementation reads, is exactly the attacker-controlled one, and
 * rate limiting on it can be bypassed per request by varying a header.
 * The right-most entry was appended by your own edge and is the peer address
 * it actually observed.
 *
 * `TRUSTED_PROXY_HOPS` skips further left when you run more than one proxy of
 * your own in front of the app. Default 0 - the right-most entry. On Vercel,
 * and behind a single nginx, that is already the real client.
 *
 * Still not authentication: behind a proxy that does not rewrite the header,
 * or hit directly, there is nothing here to trust. Treat it as friction.
 */
export function clientKeyFromHeaders(headers: Headers, prefix: string): string {
  const hops =
    headers
      .get("x-forwarded-for")
      ?.split(",")
      .map((hop) => hop.trim())
      .filter(Boolean) ?? []

  const skip = Number(process.env.TRUSTED_PROXY_HOPS ?? "0")
  const index = hops.length - 1 - (Number.isFinite(skip) && skip > 0 ? skip : 0)
  const ip = hops[index] ?? hops[hops.length - 1] ?? headers.get("x-real-ip") ?? "unknown"

  return `${prefix}:${ip}`
}

/** Test seam. */
export function resetRateLimitsForTests(): void {
  buckets.clear()
}

/** Test seam: how many keys are currently tracked. */
export function trackedKeyCountForTests(): number {
  return buckets.size
}

export { MAX_BUCKETS }
