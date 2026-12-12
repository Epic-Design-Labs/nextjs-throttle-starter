import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { env } from "@/lib/env"
import { ThrottleApiError, createCart } from "@/lib/throttle"
import { mintCartToken } from "@/lib/orders/cart-ownership"
import { checkRateLimit, clientKeyFromHeaders } from "@/lib/http/rate-limit"

const BodySchema = z
  .object({
    externalId: z.string().optional(),
    customerEmail: z.string().email().optional(),
  })
  .optional()

/**
 * Per minute, per IP. The one cart route with no cart to key on, so this is
 * the only one keyed on the caller - and the only one a caller can reach
 * without proving anything, which is why it is also the only one that
 * allocates a backend resource on demand.
 *
 * Keyed on the IP means a mobile carrier or an office NAT shares one budget,
 * so this is the number to raise first if a busy fork sees shoppers unable
 * to start a cart. 30 a minute is well above a person and low enough that a
 * script is not minting carts in the store's backend for free.
 */
const CREATE_LIMIT = 30
const CREATE_WINDOW_MS = 60 * 1000

// Server-side cart creation. Called by the Zustand store on the very
// first add-to-cart so the buyer's session has a durable Throttle
// cart from item #1.
export async function POST(req: NextRequest) {
  if (!env.THROTTLE_API_KEY || !env.THROTTLE_STORE_ID) {
    return NextResponse.json(
      { error: { code: "not_configured", message: "Throttle is not configured." } },
      { status: 503 }
    )
  }

  // Before the backend call, and before reading the body: creating a cart is
  // the one thing here that costs something without any proof at all.
  const rate = checkRateLimit(clientKeyFromHeaders(req.headers, "cart-create"), {
    limit: CREATE_LIMIT,
    windowMs: CREATE_WINDOW_MS,
  })
  if (!rate.ok) {
    return NextResponse.json(
      {
        error: {
          code: "rate_limited",
          message: "Too many requests. Please slow down and try again.",
        },
      },
      {
        status: 429,
        headers: {
          "cache-control": "no-store",
          "retry-after": String(
            Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))
          ),
        },
      }
    )
  }

  let body: unknown = undefined
  try {
    // Body is optional — empty POST is valid.
    const text = await req.text()
    body = text ? JSON.parse(text) : undefined
  } catch {
    return NextResponse.json(
      { error: { code: "invalid_json", message: "Body was not JSON." } },
      { status: 400 }
    )
  }

  const parsed = BodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "validation_error", message: "Invalid body." } },
      { status: 400 }
    )
  }

  try {
    const cart = await createCart(parsed.data ?? {})
    // The one moment the server knows whose cart this is. Without this the
    // cart id is just a name, and anyone who learns a stranger's can steer
    // that cart at checkout.
    return NextResponse.json(
      { cart, cartToken: mintCartToken(cart.id) },
      { status: 201, headers: { "cache-control": "no-store" } }
    )
  } catch (error) {
    if (error instanceof ThrottleApiError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      )
    }
    console.error("[throttle] create cart failed:", error)
    return NextResponse.json(
      { error: { code: "create_failed", message: "Failed to create cart." } },
      { status: 500 }
    )
  }
}
