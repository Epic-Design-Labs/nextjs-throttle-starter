import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { checkoutProvider } from "@/lib/checkout"
import { ThrottleApiError } from "@/lib/throttle"
import { RepriceError } from "@/lib/checkout/reprice"
import type { Cart, CartItem } from "@/types"
import { mintConfirmationToken } from "@/lib/orders/confirmation-token"
import { verifyCartToken } from "@/lib/orders/cart-ownership"

// `price` and `lineTotal` are accepted for the response's display subtotal
// only. They are NOT trusted for charging: every line is re-priced from the
// catalog in src/lib/checkout/reprice.ts before anything reaches Throttle.
const ItemSchema = z.object({
  id: z.string(),
  variantId: z.string(),
  productId: z.string(),
  name: z.string(),
  variantName: z.string(),
  image: z.object({
    url: z.string(),
    alt: z.string(),
    width: z.number().optional(),
    height: z.number().optional(),
  }),
  slug: z.string(),
  price: z.number().int().nonnegative(),
  quantity: z.number().int().positive(),
  lineTotal: z.number().int().nonnegative(),
})

const AddressSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  line1: z.string().min(1),
  line2: z.string().optional(),
  city: z.string().min(1),
  state: z.string().min(1),
  postalCode: z.string().min(1),
  country: z.string().min(2),
  phone: z.string().optional(),
})

const BodySchema = z.object({
  cartId: z.string().optional(),
  /** Throttle cart UUID built up incrementally by useCartStore. */
  throttleCartId: z.string().uuid().optional(),
  throttleCartToken: z.string().max(2000).optional(),
  items: z.array(ItemSchema).min(1),
  customer: z.object({
    email: z.string().email(),
    shippingAddress: AddressSchema,
  }),
})

export async function POST(req: NextRequest) {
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
          message: "Invalid request body.",
          details: parsed.error.flatten(),
        },
      },
      { status: 400 }
    )
  }

  const items = parsed.data.items as CartItem[]
  const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0)
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0)

  const cart: Cart = {
    id: parsed.data.cartId ?? crypto.randomUUID(),
    items,
    subtotal,
    tax: 0,
    shipping: 0,
    total: subtotal,
    itemCount,
  }

  const cartOwnershipProven =
    Boolean(parsed.data.throttleCartId) &&
    verifyCartToken(parsed.data.throttleCartToken, parsed.data.throttleCartId!)

  try {
    const origin = req.nextUrl.origin
    const session = await checkoutProvider.createSession(cart, {
      email: parsed.data.customer.email,
      shippingAddress: {
        id: "shipping",
        type: "shipping",
        ...parsed.data.customer.shippingAddress,
        isDefault: true,
      },
      // Only pass the cart id through when the request can PROVE the cart
      // is its own. Unproven, it is dropped and the provider builds a fresh
      // cart - so naming a stranger's cart id gets you your own new cart,
      // not their cart. Before this, it reused theirs and wrote this
      // request's shipping address onto it.
      throttleCartId: cartOwnershipProven
        ? parsed.data.throttleCartId
        : undefined,
      returnUrl: `${origin}/checkout/success`,
      cancelUrl: `${origin}/checkout`,
    })

    // The buyer's address is NOT saved to their customer record here.
    //
    // That used to run after the response, reading the customer id from the
    // server session. Under Throttle storefront auth there is no server
    // session, and taking a customer id from the request body instead would
    // let a guest write to someone else's customer. A signed-in buyer saves
    // addresses themselves from the account area, which writes browser-direct
    // under their own token.

    // Mint the guest's confirmation token here, where the cart this session
    // belongs to is known and trusted because we just created the session for
    // it. The order id does not exist yet - it arrives in the browser later,
    // from the payment embed - which is why the token binds the cart instead.
    //
    // `null` when the store has no signing key: the guest then sees the
    // confirmation without the itemisation, exactly as before, rather than
    // being handed a token that proves nothing.
    // Safe to sign now: the cart id below is either one the provider just
    // created inside this request, or one whose ownership was proven above.
    // A client-supplied id never reaches here unproven.
    const cartId = session.metadata?.throttleCartId
    const confirmationToken = cartId ? mintConfirmationToken(cartId) : null

    return NextResponse.json(
      { ...session, confirmationToken },
      { status: 201 }
    )
  } catch (error) {
    // A line that cannot be priced from the catalog is the buyer's problem to
    // see, not a 500: the variant is gone, inactive, or quote-only.
    if (error instanceof RepriceError) {
      return NextResponse.json(
        {
          error: {
            code: error.code,
            message: error.message,
            ...(error.variantId ? { variantId: error.variantId } : {}),
          },
        },
        { status: 400 }
      )
    }
    if (error instanceof ThrottleApiError) {
      return NextResponse.json(
        {
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
          },
        },
        { status: error.status }
      )
    }
    const message =
      error instanceof Error ? error.message : "Unknown checkout error."
    console.error("[throttle] checkout session failed:", error)
    return NextResponse.json(
      { error: { code: "checkout_failed", message } },
      { status: 500 }
    )
  }
}
