import { NextResponse, type NextRequest } from "next/server"
import { productRepository } from "@/lib/repositories"
import { hasUsableQuery } from "@/lib/search"

/**
 * Quick search for the header modal.
 *
 * It exists so the modal ranks results the same way `/search` and `/shop?q=`
 * do. The previous modal imported `src/data/products.json` and filtered it in
 * the browser, which meant two different search implementations and a modal
 * that would keep searching the demo catalog after a store swapped in a real
 * one - the same bug that got the modal deleted outright on one project.
 */

/** Rows the dropdown can show without scrolling. */
const LIMIT = 6

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const query = url.searchParams.get("q") ?? ""

  // An unusable query (empty, punctuation only, stop words only) returns
  // nothing. It must never fall through to "no filter" and list the catalog.
  if (!hasUsableQuery(query)) {
    return NextResponse.json({ items: [], correctedQuery: null })
  }

  try {
    const result = await productRepository.search(query, {
      page: 1,
      limit: LIMIT,
    })
    return NextResponse.json({
      items: result.items.map((product) => ({
        id: product.id,
        name: product.name,
        slug: product.slug,
        image: product.images[0] ?? null,
        // Undefined when unreviewed, and JSON.stringify drops it: the
        // client renders no stars rather than zero ones.
        reviews: product.reviews,
        variant: product.variants[0]
          ? {
              price: product.variants[0].price,
              currency: product.variants[0].currency,
              unpriced: product.variants[0].unpriced ?? false,
            }
          : null,
      })),
      correctedQuery: result.correctedQuery ?? null,
    })
  } catch (error) {
    console.error("[search] quick search failed:", error)
    return NextResponse.json(
      { error: { code: "search_failed", message: "Search is unavailable." } },
      { status: 500 }
    )
  }
}
