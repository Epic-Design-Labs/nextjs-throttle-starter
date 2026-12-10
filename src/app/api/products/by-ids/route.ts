import { NextResponse, type NextRequest } from "next/server"
import { productRepository } from "@/lib/repositories"

/**
 * Resolve wishlist product ids to products, server-side.
 *
 * The wishlist page used to `import data from "@/data/products.json"` in a
 * client component and filter it in the browser. That shipped the entire
 * catalog - every product, including `draft` and `archived` rows, with their
 * descriptions, prices and SKUs - into a public JS chunk, readable by anyone
 * who opened devtools. On a real store that is unreleased product data. It
 * also meant the page kept rendering the demo catalog after a project swapped
 * in a real backend, the same bug that `/api/search` exists to avoid.
 *
 * `getById` is allowed to return any status, because internal lookups need
 * that, so visibility is enforced here: this is a public endpoint.
 */

/** Enough for a long wishlist, small enough not to be an enumeration tool. */
const MAX_IDS = 100

export async function GET(req: NextRequest) {
  const raw = new URL(req.url).searchParams.get("ids") ?? ""
  const ids = Array.from(
    new Set(
      raw
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
    )
  )

  if (ids.length === 0) {
    return NextResponse.json({ items: [] })
  }

  if (ids.length > MAX_IDS) {
    return NextResponse.json(
      { error: `Too many ids. The limit is ${MAX_IDS}.` },
      { status: 400 }
    )
  }

  // Deliberately not caught. A backend outage must not look like "these
  // products no longer exist", which would empty someone's wishlist page.
  const found = await Promise.all(ids.map((id) => productRepository.getById(id)))

  const items = found.filter(
    (product) => product !== null && product.status === "active"
  )

  // No cache: a product can be unpublished at any time, and this response is
  // specific to one person's wishlist anyway.
  return NextResponse.json(
    { items },
    { headers: { "Cache-Control": "no-store" } }
  )
}
