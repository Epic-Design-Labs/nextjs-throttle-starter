import { fetchWithRetry, fetchRetryOptionsFromEnv } from "@/lib/http/fetch-with-retry"
import { MailSendError, type Mailer, type MailMessage } from "./types"

/**
 * A mailer for any provider whose send endpoint takes a JSON body and a
 * bearer token - Resend, Postmark and friends all fit without a dependency.
 *
 * It is a plain fetch on purpose. The alternative, a provider SDK, is a
 * dependency that pins a version, ships its own retry policy and has to be
 * swapped wholesale when the project changes provider.
 *
 * Retries come from fetchWithRetry, so a 429 or a 503 from the provider is
 * backed off rather than lost, and the request cannot hang forever.
 */
export interface HttpMailerConfig {
  endpoint: string
  apiKey: string
  /** The verified sender. The provider rejects anything it has not verified. */
  from: string
  /** Label used in logs. */
  name?: string
}

export function createHttpMailer(config: HttpMailerConfig): Mailer {
  return {
    name: config.name ?? "http",
    async send(message: MailMessage) {
      const response = await fetchWithRetry(config.endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from: config.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
          // Providers disagree on the casing; sending both is harmless and
          // saves a project discovering the difference in production.
          ...(message.replyTo
            ? { reply_to: message.replyTo, replyTo: message.replyTo }
            : {}),
        }),
        // A send is not idempotent: a retry can deliver the message twice.
        // That is the right trade for a contact form (a duplicate enquiry
        // beats a lost one) and the wrong one for, say, a password reset.
        // Flip it per caller if you need to.
        ...fetchRetryOptionsFromEnv("MAIL"),
      })

      if (!response.ok) {
        // The provider's error body is deliberately not read into the message:
        // these payloads echo the submission back, and this error reaches the
        // logs. The status is enough to tell a bad key from a rate limit.
        throw new MailSendError(
          `Mail provider rejected the message (${response.status}).`,
          { status: response.status }
        )
      }
    },
  }
}
