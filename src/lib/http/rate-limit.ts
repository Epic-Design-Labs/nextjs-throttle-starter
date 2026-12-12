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
 *
 * ## The residual, stated plainly
 *
 * A fixed-window counter in a bounded map cannot be made airtight against a
 * caller who can mint distinct identities. The map has a ceiling, so
 * something has to give when it is full, and every option gives something:
 *
 * - evicting a blocked client resets them (a bypass);
 * - refusing new keys locks out everyone (a denial of service);
 * - evicting a part-way client, which is what this does, hands back the
 *   count they had accrued - at most `limit - 1` requests, and only to a
 *   client who was not blocked yet.
 *
 * The third is chosen because it is the least damaging, and the escalation
 * below makes it rarer still. It is not nothing. If this limiter is the only
 * thing standing between a caller and something expensive, it is the wrong
 * tool - use a shared store or a WAF, where the count is not yours to lose.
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
  /**
   * The limit this bucket was created with.
   *
   * Stored per bucket because the scopes sharing this map do NOT share a
   * limit - 5 for the contact form, 6 for search, 20 for an order
   * confirmation or a cart ownership refusal, 30 for cart creation, 120 for
   * work on a proven cart. "Is this client currently limited" is a question
   * about the limit THEY were counted against, and answering it with
   * whichever limit happened to arrive with the request that triggered a
   * sweep is how a blocked client gets evicted and handed a fresh
   * allowance.
   */
  limit: number
}

const buckets = new Map<string, Bucket>()

/**
 * Hard ceiling on tracked keys. Without one, a caller who varies its apparent
 * identity gets the limiter to allocate a bucket per request, which is a
 * memory leak driven by a header.
 */
const MAX_BUCKETS = 10_000

/**
 * Highest limit any live bucket was created with. Only a ceiling for the
 * escalation loop below - the per-bucket check is what actually decides
 * whether a bucket may go. Never lowered, which costs at most some wasted
 * levels in a loop that already skips every bucket it must not touch.
 */
let highestLimitSeen = 0

function evictExpired(now: number) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key)
  }
}

let lastSweepAt = 0
let lastCapacityWarningAt = 0

/**
 * Make room for a new key, or report that there is none.
 *
 * Three steps, in this order, and the order is the whole design:
 *
 * 1. Drop expired buckets. Always safe.
 * 2. Drop buckets that are NOT currently limited - count below the limit.
 *    Evicting one of those costs that client part of their allowance and
 *    nothing else.
 * 3. Only if every remaining bucket is actively limited, refuse the new key.
 *
 * What it must never do is evict a *limited* bucket, because that resets a
 * blocked client's count and is itself the bypass. What it must also not do
 * is refuse new keys the moment the map fills, because then anyone able to
 * mint enough keys locks out every legitimate new client. Step 2 is what
 * keeps those two failures apart.
 *
 * "Limited" is measured against each bucket's OWN limit, never the limit of
 * the caller who happened to trigger the sweep. The scopes here differ by a
 * factor of twenty, so a sweep triggered on the highest-limit scope would
 * otherwise walk straight through the blocked clients of every lower one and
 * hand each of them a fresh allowance - a bypass reachable from a scope the
 * victim never touched.
 *
 * Reaching step 3 means 10,000 distinct clients are all actively rate
 * limited. That is a flood, and the honest answer at that point is a shared
 * limiter, not this one.
 */
function hasRoomForNewKey(now: number): boolean {
  if (buckets.size < MAX_BUCKETS) return true

  // The sweep is O(n). Throttle it so a sustained flood cannot turn every
  // request into a full scan of the map.
  if (now - lastSweepAt > 1000) {
    lastSweepAt = now
    evictExpired(now)
  }
  if (buckets.size < MAX_BUCKETS) return true

  // Evict the least-progressed buckets first, escalating only as needed.
  //
  // Any eviction gives that client back whatever count they had accrued, so
  // the cost is minimised by taking the ones with the least to give back. A
  // flood produces count-1 buckets, which is exactly what the first pass
  // removes, so a real buyer part-way through their allowance is untouched
  // in practice. `count >= bucket.limit` is never evicted at any level: that
  // is the blocked client whose reset would be the actual bypass.
  const target = Math.ceil(MAX_BUCKETS / 10)
  let evicted = 0

  for (let level = 1; level < highestLimitSeen && evicted < target; level++) {
    for (const [key, bucket] of buckets) {
      if (bucket.count !== level) continue
      // Against ITS limit, not the caller's.
      if (bucket.count >= bucket.limit) continue
      buckets.delete(key)
      if (++evicted >= target) break
    }
  }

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
      // Every tracked client is actively limited. Refuse rather than reset
      // one of them. Warn at most once a minute, so this cannot itself turn
      // a flood into a log flood.
      if (now - lastCapacityWarningAt > 60_000) {
        lastCapacityWarningAt = now
        console.warn(
          `[rate-limit] At capacity (${MAX_BUCKETS} keys, all limited); refusing new clients. Move to a shared limiter.`
        )
      }
      return { ok: false, remaining: 0, resetAt: now + windowMs }
    }
    const resetAt = now + windowMs
    if (limit > highestLimitSeen) highestLimitSeen = limit
    buckets.set(key, { count: 1, resetAt, limit })
    return { ok: true, remaining: limit - 1, resetAt }
  }

  existing.count += 1
  // `existing.limit` is deliberately not refreshed. Every key here is
  // scope-prefixed and a scope has one limit, so a key cannot legitimately
  // arrive with two - and changing a limit means a redeploy, which starts
  // with an empty map. Code for a case that cannot happen reads as
  // protection and is never exercised.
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
  lastSweepAt = 0
  lastCapacityWarningAt = 0
  highestLimitSeen = 0
}

/** Test seam: how many keys are currently tracked. */
export function trackedKeyCountForTests(): number {
  return buckets.size
}

export { MAX_BUCKETS }
