import { consoleSubscriber } from "./console-subscriber"
import { createHttpSubscriber } from "./http-subscriber"
import type { Subscriber } from "./types"

export type { Subscriber, Subscription } from "./types"
export { NewsletterNotConfiguredError, SubscribeError } from "./types"
export { consoleSubscriber } from "./console-subscriber"
export { createHttpSubscriber } from "./http-subscriber"

/**
 * Picks a newsletter provider from the environment.
 *
 *   NEWSLETTER_API_KEY    the provider's key. Its presence is what
 *                         "configured" means.
 *   NEWSLETTER_ENDPOINT   the provider's signup endpoint.
 *   NEWSLETTER_LIST_ID    optional list identifier.
 *
 * With no key and endpoint the store has no newsletter. In development that
 * is the console subscriber, so a fresh clone works. In production it is
 * `null`, and the route answers 503 rather than thanking someone for
 * subscribing to nothing.
 */
export function createSubscriberFromEnv(): Subscriber | null {
  const apiKey = process.env.NEWSLETTER_API_KEY
  const endpoint = process.env.NEWSLETTER_ENDPOINT

  if (apiKey && endpoint) {
    return createHttpSubscriber({
      apiKey,
      endpoint,
      listId: process.env.NEWSLETTER_LIST_ID,
      name: "http",
    })
  }

  if (process.env.NODE_ENV === "production") return null
  return consoleSubscriber
}

let cached: Subscriber | null | undefined

/** The process-wide subscriber. `null` means none is configured. */
export function getSubscriber(): Subscriber | null {
  if (cached === undefined) cached = createSubscriberFromEnv()
  return cached
}

/** Test seam: forget the cached subscriber so the next call re-reads the env. */
export function resetSubscriberForTests(): void {
  cached = undefined
}
