import type { Mailer, MailMessage } from "./types"

/**
 * Prints the message instead of sending it. The default in development, so a
 * fresh clone has a working contact form without an API key.
 *
 * It is NOT the default in production - see index.ts. A console mailer on a
 * live site is indistinguishable from a working one until someone notices the
 * store has had no enquiries for a month.
 */
export const consoleMailer: Mailer = {
  name: "console",
  async send(message: MailMessage) {
    console.info(
      [
        "",
        "─── mail (not sent: no provider configured) ───",
        `to:       ${message.to}`,
        message.replyTo ? `reply-to: ${message.replyTo}` : null,
        `subject:  ${message.subject}`,
        "",
        message.text,
        "───────────────────────────────────────────────",
        "",
      ]
        .filter((line) => line !== null)
        .join("\n")
    )
  },
}
