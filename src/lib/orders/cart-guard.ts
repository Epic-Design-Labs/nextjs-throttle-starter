import "server-only"

import { NextResponse } from "next/server"
import { verifyCartToken } from "./cart-ownership"
import { CART_TOKEN_HEADER } from "./cart-token-header"

/**
 * The one place a cart route decides whether the caller may touch this cart.
 *
 * A Throttle cart id is a bearer name, and these routes take it from the URL
 * path. Before this, knowing a stranger's cart id was enough to add items to
 * it, change quantities, delete lines, apply or strip a discount code, and
 * drive its shipping quote. Nothing in the request said who the asker was.
 *
 * The rule lives in this function rather than at the six call sites for the
 * same reason the consent check lives inside `track()`: a handler added later
 * that forgets the line is the bug, and six copies of a check drift.
 *
 * Call it BEFORE anything reaches the backend. Not only because an
 * unauthorised request should cost nothing - a check that runs after the
 * lookup leaks which cart ids exist, since a real cart would answer 200 or
 * 409 and an invented one 404. Checked first, every unproven id gets the
 * identical 403 whether or not the cart is real.
 *
 * There is no "unconfigured" branch here. These routes already answer 503
 * without `THROTTLE_API_KEY`, and `deriveSigningKey` falls back to that same
 * key, so a store whose cart routes are reachable can always sign. The
 * feature cannot silently degrade into waving everything through.
 */
export function requireCartOwnership(
  req: Request,
  cartId: string
): NextResponse | null {
  if (verifyCartToken(req.headers.get(CART_TOKEN_HEADER), cartId)) return null

  return NextResponse.json(
    {
      error: {
        code: "cart_not_owned",
        // One sentence for every refusal - no token, wrong cart, expired,
        // forged, or a cart that was never real. "That cart exists but is
        // not yours" is the sentence an enumeration attempt is looking for.
        message: "This cart is not available to you.",
      },
    },
    { status: 403 }
  )
}
