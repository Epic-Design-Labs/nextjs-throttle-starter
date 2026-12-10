import "server-only"

import { callThrottle } from "./client"
import { getCartLineItems } from "./cart"
import { getCheckoutClient } from "./clients"
import type { ThrottleOrder } from "./types"

/**
 * Fetch a single order with line items + payments via the checkout SDK.
 */
export async function getOrder(orderId: string): Promise<ThrottleOrder> {
  const o = await callThrottle(() =>
    getCheckoutClient().getOrderWithPayments(orderId)
  )
  // checkout-sdk types CheckoutOrder with an open index signature; map it
  // onto our domain shape. The fields we read (id, orderNumber, status,
  // total, …) are part of the order contract.
  return o as unknown as ThrottleOrder
}

/**
 * Order for the post-checkout confirmation screen. Throttle keeps line items
 * on the cart and an order references them via `cartId` rather than always
 * embedding them, so hydrate `lineItems` from the cart when the order itself
 * carries none.
 */
export async function getOrderConfirmation(
  orderId: string
): Promise<ThrottleOrder> {
  const order = await getOrder(orderId)
  const hasItems = (order.lineItems?.length ?? 0) > 0
  const cartId = (order as { cartId?: string | null }).cartId
  if (!hasItems && cartId) {
    const lineItems = await getCartLineItems(cartId).catch(() => [])
    if (lineItems.length > 0) {
      return { ...order, lineItems }
    }
  }
  return order
}

// `listOrders` lived here, reading every order for a customer id the server
// was told. It is gone with the server-side session: a buyer's order list is
// read browser-direct by `useOrders()` from @usethrottle/auth, scoped by the
// buyer's own token rather than by an id a request could claim.
