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

function makeRoom(now: number) {
  if (buckets.size < MAX_BUCKETS) return
  evictExpired(now)
  if (buckets.size < MAX_BUCKETS) return
  // Still full: every bucket is live. Drop the ones closest to resetting,
  // which are the least useful to keep. Map preserves insertion order and
  // windows are fixed, so the oldest entries are at the front.
  const toDrop = Math.ceil(MAX_BUCKETS / 10)
  let dropped = 0
  for (const key of buckets.keys()) {
    buckets.delete(key)
    if (++dropped >= toDrop) break
  }
}

export function checkRateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number }
): RateLimitResult {
  const now = Date.now()
  makeRoom(now)

  const existing = buckets.get(key)
  if (!existing || existing.resetAt <= now) {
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
