import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { env } from "@/lib/env"
import { ThrottleApiError, addCartItem } from "@/lib/throttle"
import { requireUuid } from "@/lib/http/validate"
import { guardCartRequest } from "@/lib/orders/cart-guard"
import { RepriceError, repriceLine } from "@/lib/checkout/reprice"

// Price and display name come from the server-side catalog, NEVER from
// the client. Accepting `unitPrice` from the request body would let
// anyone POST `{ unitPrice: 1 }` and check out a $129.99 product for a
// penny. The client only chooses *which* variant + how many.
const BodySchema = z.object({
  variantId: z.string().min(1),
  quantity: z.number().int().positive().max(99),
})

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ cartId: string }> }
) {
  if (!env.THROTTLE_API_KEY || !env.THROTTLE_STORE_ID) {
    return NextResponse.json(
      { error: { code: "not_configured", message: "Throttle is not configured." } },
      { status: 503 }
    )
  }
  const { cartId: rawCartId } = await params
  // Validate before interpolating — @usethrottle/cart's SDK builds URLs
  // by string template without encoding, so a non-UUID segment could
  // redirect the upstream call into another endpoint.
  const cartId = requireUuid(rawCartId, "cartId")
  if (cartId instanceof NextResponse) return cartId
  // Before any backend call: ownership, then how often this cart may be
  // worked on. An unproven id must cost nothing and must not reveal
  // whether the cart is real.
  const refused = guardCartRequest(req, cartId)
  if (refused) return refused

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json(
      { error: { code: "invalid_json", message: "Body was not JSON." } },
      { status: 400 }
    )
  }

  const parsed = BodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "validation_error",
          message: "Invalid body.",
          details: parsed.error.flatten(),
        },
      },
      { status: 400 }
    )
  }

  // One implementation decides what a cart line is - see
  // src/lib/checkout/reprice.ts. The checkout path calls the same function, so
  // the two cannot drift apart on pricing again.
  let line
  try {
    line = await repriceLine({
      variantId: parsed.data.variantId,
      quantity: parsed.data.quantity,
    })
  } catch (error) {
    if (error instanceof RepriceError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: 400 }
      )
    }
    throw error
  }

  try {
    const item = await addCartItem(cartId, line)
    return NextResponse.json({ item }, { status: 201 })
  } catch (error) {
    if (error instanceof ThrottleApiError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      )
    }
    console.error("[throttle] add cart item failed:", error)
    return NextResponse.json(
      { error: { code: "add_failed", message: "Failed to add item." } },
      { status: 500 }
    )
  }
}
