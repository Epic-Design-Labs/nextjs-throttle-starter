/** A subscription request. */
export interface Subscription {
  email: string
  /** Where on the site it came from, for the provider's own reporting. */
  source?: string
}

export interface Subscriber {
  /** Label used in logs. */
  name: string
  /**
   * Add an address to the list.
   *
   * Resolving means the provider accepted it. An address already on the list
   * is NOT an error: every provider treats a repeat signup as a no-op, and so
   * does the caller.
   */
  subscribe(subscription: Subscription): Promise<void>
}

/** No provider is configured. The caller must say so, not pretend. */
export class NewsletterNotConfiguredError extends Error {
  constructor() {
    super("No newsletter provider is configured")
    this.name = "NewsletterNotConfiguredError"
  }
}

/** The provider rejected the request or could not be reached. */
export class SubscribeError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message)
    this.name = "SubscribeError"
  }
}
