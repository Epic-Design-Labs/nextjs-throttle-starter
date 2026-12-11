import { fetchWithRetry, fetchRetryOptionsFromEnv } from "@/lib/http/fetch-with-retry"
import { SubscribeError, type Subscriber, type Subscription } from "./types"

/**
 * A subscriber for any provider whose signup endpoint takes a JSON body and a
 * bearer token - Mailchimp, Klaviyo, Buttondown and ConvertKit all fit without
 * a dependency. Same reasoning as the http mailer: an SDK pins a version,
 * ships its own retry policy, and has to be swapped wholesale when the
 * project changes provider.
 */
export interface HttpSubscriberConfig {
  endpoint: string
  apiKey: string
  /** Provider's list identifier, when it needs one in the body. */
  listId?: string
  name?: string
}

/**
 * Statuses that mean "this address is already on the list".
 *
 * Providers disagree: Mailchimp answers 400 with a member-exists body,
 * Buttondown 409. Both mean the subscriber got what they asked for, so
 * neither is an error here.
 */
const ALREADY_SUBSCRIBED = new Set([409])

export function createHttpSubscriber(config: HttpSubscriberConfig): Subscriber {
  return {
    name: config.name ?? "http",
    async subscribe({ email, source }: Subscription) {
      const response = await fetchWithRetry(config.endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          email,
          // Providers disagree on the field name; sending both is harmless
          // and saves a project discovering the difference in production.
          email_address: email,
          ...(config.listId ? { list_id: config.listId } : {}),
          ...(source ? { source } : {}),
        }),
        ...fetchRetryOptionsFromEnv("NEWSLETTER"),
      })

      if (ALREADY_SUBSCRIBED.has(response.status)) return
      if (response.ok) return

      // The provider's error body is deliberately not read into the message.
      // These payloads echo the submitted address back, and this string ends
      // up in logs.
      throw new SubscribeError(
        `Newsletter provider rejected the signup (${response.status})`,
        response.status
      )
    },
  }
}
