// Throttle REST API response shapes — only the fields the starter touches.
// See https://docs.usethrottle.dev/developers/api-reference for the full
// surface. Field names match Throttle's wire format (camelCase).

export interface ThrottleEnvelope<T> {
  data: T
  meta?: {
    request_id?: string
    pagination?: { cursor: string | null; hasMore: boolean }
  }
}

export interface ThrottleErrorEnvelope {
  error: {
    code: string
    message: string
    details?: Array<{ path: string; message: string }>
  }
  meta?: { request_id?: string }
}

export interface ThrottleAddress {
  firstName?: string
  lastName?: string
  line1?: string
  line2?: string
  city?: string
  state?: string
  postalCode?: string
  country?: string
  phone?: string
  email?: string
}

export type ThrottleCartStatus =
  | "open"
  | "checkout"
  | "converted"
  | "abandoned"

export interface ThrottleCart {
  id: string
  status: ThrottleCartStatus
  currency: string
  subtotal: number
  taxTotal: number
  discountTotal: number
  shippingTotal: number
  total: number
  shippingAddress: ThrottleAddress | null
  billingAddress: ThrottleAddress | null
  createdAt: string
  updatedAt: string
}

export type ThrottleLineItemType =
  | "product"
  | "subscription"
  | "service"
  | "ticket"
  | "donation"
  | "custom"

export interface ThrottleLineItem {
  id: string
  cartId: string | null
  orderId: string | null
  type: ThrottleLineItemType
  referenceId: string | null
  name: string
  description: string | null
  unitPrice: number
  quantity: number
  subtotal: number
  taxAmount: number
  discountAmount: number
  total: number
  imageUrl: string | null
  position: number
  metadata: Record<string, unknown>
}

/**
 * Order lifecycle, as of checkout-sdk 2.4. Throttle moved to
 * ecommerce-standard names: `pending`, `processing` and `closed` are retired.
 * The API still ACCEPTS the retired names as input for a deprecation window
 * but never returns them, so treat this list as what you will actually read.
 */
export type ThrottleOrderStatus =
  | "draft"
  | "awaiting_payment"
  | "awaiting_fulfillment"
  | "awaiting_shipment"
  | "partially_shipped"
  | "shipped"
  | "completed"
  | "cancelled"

export type ThrottlePaymentStatus =
  | "pending"
  | "authorized"
  | "captured"
  | "failed"
  | "refunded"
  | "partially_refunded"
  | "voided"

export type ThrottleFulfillmentStatus =
  | "unfulfilled"
  | "partially_fulfilled"
  | "fulfilled"
  | "shipped"
  | "delivered"
  | "returned"

export interface ThrottleOrder {
  id: string
  cartId: string | null
  customerId: string | null
  orderNumber: string
  status: ThrottleOrderStatus
  /**
   * `status`, unless the order is on hold, refunded, partially refunded or
   * disputed - in which case it reports that instead. This is the field to
   * show a buyer; `status` alone would call a refunded order "completed".
   * Added in checkout-sdk 2.4; optional here because older orders predate it.
   */
  effectiveStatus?: string
  paymentStatus: ThrottlePaymentStatus
  fulfillmentStatus: ThrottleFulfillmentStatus
  currency: string
  subtotal: number
  taxTotal: number
  discountTotal: number
  shippingTotal: number
  total: number
  shippingAddress: ThrottleAddress | null
  billingAddress: ThrottleAddress | null
  lineItems?: ThrottleLineItem[]
  metadata: Record<string, unknown>
  createdAt: string
  updatedAt: string
  completedAt: string | null
  cancelledAt: string | null
}

export interface ThrottleEmbedSession {
  checkoutSessionId: string
  embedToken?: string
  hostedUrl?: string
  embedUrl?: string
  expiresAt?: string
}

export type ThrottleWebhookEvent = {
  id: string
  type: string
  createdAt: string
  data: Record<string, unknown>
}
