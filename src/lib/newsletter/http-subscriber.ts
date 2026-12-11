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

/** The unambiguous one: a conflict is a duplicate. Buttondown, Klaviyo. */
const ALREADY_SUBSCRIBED_STATUS = new Set([409])

/**
 * Phrases providers use to say "already on the list" while answering 4xx.
 *
 * Mailchimp returns 400 with `{"title":"Member Exists"}`, ConvertKit and
 * others phrase it differently. Status alone cannot tell these apart from a
 * genuine rejection, so the body has to be read.
 */
const ALREADY_SUBSCRIBED_PHRASES = [
  "member exists",
  "already subscribed",
  "already a member",
  "already a subscriber",
  "already exists",
  "duplicate",
]

/**
 * Whether a non-ok response means the address was already on the list.
 *
 * This matters for two reasons, and the second is the one that bites.
 *
 * A repeat signup is not a failure - the person asked to be on the list and
 * they are on the list - so showing them an error is wrong.
 *
 * And if "already subscribed" fails while a new address succeeds, the form
 * becomes an enumeration oracle: anyone can submit addresses and read the
 * status code to learn who shops here. Closing that is the point of
 * resolving here rather than throwing.
 *
 * The body is matched but never returned or logged. These payloads echo the
 * submitted address back - Mailchimp's detail is literally
 * "<address> is already a list member."
 */
async function isAlreadySubscribed(response: Response): Promise<boolean> {
  if (ALREADY_SUBSCRIBED_STATUS.has(response.status)) return true
  // Only 4xx: a 5xx is the provider failing, whatever it says in the body.
  if (response.status < 400 || response.status >= 500) return false

  try {
    const body = (await response.text()).toLowerCase()
    return ALREADY_SUBSCRIBED_PHRASES.some((phrase) => body.includes(phrase))
  } catch {
    // Unreadable body: treat it as a real failure rather than guessing
    // success, which would silently drop the signup.
    return false
  }
}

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

      if (response.ok) return
      if (await isAlreadySubscribed(response)) return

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
