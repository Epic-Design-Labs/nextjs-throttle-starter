import type { Subscriber } from "./types"

/**
 * Development default: prints the address instead of sending it anywhere.
 *
 * Deliberately not used in production - see createSubscriberFromEnv. A
 * console subscriber on a live site looks exactly like a working one, and the
 * signups are gone.
 */
export const consoleSubscriber: Subscriber = {
  name: "console",
  async subscribe({ email, source }) {
    console.info(
      `[newsletter] would subscribe ${email}${source ? ` (from ${source})` : ""}`
    )
  },
}
