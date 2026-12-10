import { consoleMailer } from "./console-mailer"
import { createHttpMailer } from "./http-mailer"
import type { Mailer } from "./types"

export type { Mailer, MailMessage } from "./types"
export { MailNotConfiguredError, MailSendError } from "./types"
export { consoleMailer } from "./console-mailer"
export { createHttpMailer } from "./http-mailer"

/**
 * Picks a mailer from the environment.
 *
 *   MAIL_API_KEY    the provider's key. Its presence is what "configured" means.
 *   MAIL_FROM       the verified sender address.
 *   MAIL_ENDPOINT   provider send endpoint; defaults to Resend's.
 *
 * With no key the store has no mailer. In development that is the console
 * mailer, so a fresh clone works. In production it is `null`, and callers are
 * expected to say so rather than pretend - a console mailer on a live site
 * looks exactly like a working one until someone notices the enquiries
 * stopped.
 */
export function createMailerFromEnv(): Mailer | null {
  const apiKey = process.env.MAIL_API_KEY
  const from = process.env.MAIL_FROM

  if (apiKey && from) {
    return createHttpMailer({
      apiKey,
      from,
      endpoint: process.env.MAIL_ENDPOINT ?? "https://api.resend.com/emails",
      name: "http",
    })
  }

  if (process.env.NODE_ENV === "production") return null
  return consoleMailer
}

let cached: Mailer | null | undefined

/** The process-wide mailer. `null` means none is configured. */
export function getMailer(): Mailer | null {
  if (cached === undefined) cached = createMailerFromEnv()
  return cached
}

/** Test seam: forget the cached mailer so the next call re-reads the env. */
export function resetMailerForTests(): void {
  cached = undefined
}
