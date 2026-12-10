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

/** Stop the map growing without bound on a long-lived server. */
function evictExpired(now: number) {
  if (buckets.size < 1000) return
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key)
  }
}

export function checkRateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number }
): RateLimitResult {
  const now = Date.now()
  evictExpired(now)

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
 * Best-effort client identity for rate limiting.
 *
 * Trusts `x-forwarded-for` only because a route handler behind a proxy has
 * nothing better. It is spoofable by anyone talking to the origin directly,
 * so treat it as friction, not authentication.
 */
export function clientKeyFromHeaders(headers: Headers, prefix: string): string {
  const forwarded = headers.get("x-forwarded-for")
  const ip = forwarded?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown"
  return `${prefix}:${ip}`
}

/** Test seam. */
export function resetRateLimitsForTests(): void {
  buckets.clear()
}
