import "server-only"

import { isUnpriced } from "@/lib/pricing"
import { productRepository } from "@/lib/repositories"
import type { AddCartItemInput } from "@/lib/throttle/cart"

/**
 * Build cart lines from the catalog, never from the request.
 *
 * The client chooses WHICH variant and HOW MANY. Everything that decides what
 * the buyer is charged - the unit price - and everything that appears on the
 * order - the name, the image, the product reference - is read here from the
 * server-side catalog.
 *
 * This exists because the checkout path used to do the opposite. It rebuilt the
 * Throttle cart with `unitPrice: item.price` taken straight from the POST body,
 * on both the first-time and the rebuild path, so a crafted request could check
 * out any item at any price. The cart-items route had always priced correctly;
 * checkout simply bypassed it. Both now call this.
 *
 * Keep it the only place that turns a variant id into a cart line. Two
 * implementations is how the paths drifted apart the first time.
 */

/** A quantity no shopper reaches by accident; also bounds a crafted request. */
export const MAX_LINE_QUANTITY = 99

export type RepriceErrorCode =
  | "unknown_variant"
  | "variant_unavailable"
  | "unpriced_variant"
  | "invalid_quantity"

export class RepriceError extends Error {
  constructor(
    readonly code: RepriceErrorCode,
    message: string,
    readonly variantId?: string
  ) {
    super(message)
    this.name = "RepriceError"
  }
}

export interface RequestedLine {
  variantId: string
  quantity: number
}

/**
 * Resolve one requested line against the catalog.
 *
 * Throws {@link RepriceError} rather than silently dropping a line: a cart that
 * quietly loses an item is worse than one that explains why.
 */
export async function repriceLine(
  requested: RequestedLine
): Promise<AddCartItemInput> {
  const quantity = Math.floor(requested.quantity)
  if (!Number.isFinite(quantity) || quantity < 1) {
    throw new RepriceError(
      "invalid_quantity",
      "Quantity must be a positive whole number.",
      requested.variantId
    )
  }
  if (quantity > MAX_LINE_QUANTITY) {
    throw new RepriceError(
      "invalid_quantity",
      `Quantity is limited to ${MAX_LINE_QUANTITY} per line.`,
      requested.variantId
    )
  }

  const resolved = await productRepository.findVariant(requested.variantId)
  if (!resolved) {
    throw new RepriceError(
      "unknown_variant",
      `No variant with id "${requested.variantId}".`,
      requested.variantId
    )
  }

  const { product, variant } = resolved

  if (product.status !== "active") {
    throw new RepriceError(
      "variant_unavailable",
      "Product is not available for purchase.",
      requested.variantId
    )
  }

  // An item with no price cannot be charged for. The storefront blocks this in
  // the PDP handler too, but the client is not the authority.
  if (isUnpriced(variant)) {
    throw new RepriceError(
      "unpriced_variant",
      "This item has no price yet and cannot be checked out. Contact us for a quote.",
      requested.variantId
    )
  }

  const variantLabel = variant.options
    .map((o) => o.value)
    .filter(Boolean)
    .join(" / ")
  const displayName = variantLabel
    ? `${product.name} — ${variantLabel}`
    : product.name

  // Throttle validates imageUrl as an absolute http(s) URL. The starter's seed
  // data uses relative /images/* paths, so those are dropped rather than
  // failing the whole cart sync. Absolute CDN URLs flow through.
  const rawImageUrl = variant.images[0]?.url ?? product.images[0]?.url
  const imageUrl =
    rawImageUrl && /^https?:\/\//i.test(rawImageUrl) ? rawImageUrl : undefined

  return {
    name: displayName,
    unitPrice: variant.price,
    quantity,
    referenceId: variant.id,
    imageUrl,
    metadata: {
      productId: product.id,
      slug: product.slug,
      sku: variant.sku,
    },
  }
}

/**
 * Resolve every requested line. Lines are resolved together so one bad line
 * fails the checkout before a partial cart is written upstream.
 */
export async function repriceLines(
  requested: RequestedLine[]
): Promise<AddCartItemInput[]> {
  return Promise.all(requested.map(repriceLine))
}
