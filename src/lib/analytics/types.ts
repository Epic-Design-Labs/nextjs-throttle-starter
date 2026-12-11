/**
 * The events this storefront knows how to report.
 *
 * A closed set, not an open string. The old module took
 * `trackEvent(name: string, properties?: Record<string, unknown>)`, which
 * meant any call site could invent an event name and put anything at all in
 * the payload - including, as it did, the raw search query. A union is what
 * makes "no PII leaves this storefront" a thing the compiler checks rather
 * than a thing a reviewer has to notice.
 */
export type AnalyticsEvent =
  | { name: "page_view"; path: string }
  | {
      name: "view_product"
      productId: string
      /** Minor units, as the catalog stores it. */
      price: number
      currency: string
    }
  | {
      name: "add_to_cart"
      productId: string
      variantId: string
      quantity: number
      price: number
      currency: string
    }
  | { name: "remove_from_cart"; productId: string; variantId: string }
  | { name: "add_to_wishlist"; productId: string }
  | { name: "begin_checkout"; itemCount: number; value: number; currency: string }
  | { name: "purchase"; orderId: string; value: number; currency: string }
  /**
   * The result count ONLY, never the query.
   *
   * Shoppers type names, email addresses and order numbers into a search
   * box. Forwarding that to a third party puts personal data in somebody
   * else's logs, from a field nobody thinks of as a form. "Searches that
   * found nothing" is the merchandising signal worth having, and it does not
   * need the words.
   */
  | { name: "search"; resultCount: number }
  | { name: "sign_up" }
  | { name: "login" }

export interface AnalyticsProvider {
  /** Label used in logs. */
  name: string
  /**
   * Third-party script to load, if the provider needs one.
   *
   * Loaded ONLY after consent is granted - a tag that loads on page load and
   * waits to be told about consent has usually already set a cookie and
   * phoned home. Absent means the provider needs no script.
   */
  scriptSrc?: string
  /** Attributes the script tag needs, e.g. Plausible's data-domain. */
  scriptAttributes?: Record<string, string>
  /** Report one event. Called only when consent is granted. */
  track(event: AnalyticsEvent): void
  /** The origins this provider talks to, for the CSP fragment. */
  origins: string[]
  /**
   * Tell the vendor where consent currently stands.
   *
   * A loaded script cannot be un-loaded, and most analytics scripts keep
   * collecting on their own - page views on history changes, cookies,
   * heartbeats - regardless of whether we call them again. Refusing to
   * report OUR events stops our events and nothing else, so consent has to
   * be expressed in each vendor's own terms.
   *
   * Symmetric on purpose. A one-way `disable()` either leaves the vendor
   * running when consent lapses back to undecided, or latches off forever
   * once it has fired. Anything that is not an explicit yes is `false`.
   */
  setConsent(granted: boolean): void
}
