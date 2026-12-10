/**
 * The mailer seam.
 *
 * Every project so far has hand-rolled this, usually late and usually wired
 * straight into one provider's SDK. The shape below is deliberately the
 * smallest thing a storefront needs - a transactional message to one
 * recipient - so that swapping providers is a file, not a refactor.
 */

export interface MailMessage {
  /** Recipient. One address; this is a transactional seam, not a campaign one. */
  to: string
  subject: string
  /** Plain text body. Always required - it is the accessible fallback. */
  text: string
  /** Optional HTML body. */
  html?: string
  /**
   * Who a human reply should go to. For a contact form this is the buyer,
   * while `to` stays the store's own inbox - never put a submitted address in
   * `from`, which is how a storefront ends up spoofing its own domain and
   * failing DMARC.
   */
  replyTo?: string
}

export interface Mailer {
  /** For logs and for the health check. */
  readonly name: string
  send(message: MailMessage): Promise<void>
}

/**
 * Thrown when a send is attempted with no mailer configured.
 *
 * It exists so that a caller can tell "the store has no mailer" apart from
 * "the mailer tried and failed", and say something true to the buyer either
 * way. The thing never to do is swallow this and show a success toast - the
 * contact form in this starter used to do exactly that.
 */
export class MailNotConfiguredError extends Error {
  constructor(message = "No mailer is configured.") {
    super(message)
    this.name = "MailNotConfiguredError"
  }
}

export class MailSendError extends Error {
  readonly status?: number
  constructor(message: string, options?: { status?: number; cause?: unknown }) {
    super(message, { cause: options?.cause })
    this.name = "MailSendError"
    this.status = options?.status
  }
}
