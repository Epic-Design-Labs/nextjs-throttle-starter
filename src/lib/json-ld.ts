import type { ReviewSummary } from "@/types"
/**
 * Serialize JSON-LD for injection into a `<script type="application/ld+json">`.
 *
 * `JSON.stringify` escapes nothing that matters to an HTML parser. A product
 * name, a CMS body or a category description containing `</script>` closes the
 * tag early and everything after it is parsed as markup - which is script
 * injection via catalog data. With a live PIM, that data is edited by people
 * outside the codebase.
 *
 * `<`, `>` and `&` become their unicode escapes. They stay valid JSON and mean
 * exactly the same thing to a JSON-LD consumer, but no longer end the tag.
 * U+2028 and U+2029 are escaped too: both are literal newlines in a JavaScript
 * string and break parsing in older consumers.
 *
 * Use this for EVERY JSON-LD block. Never hand `JSON.stringify` straight to
 * `dangerouslySetInnerHTML`.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
}

/**
 * The `aggregateRating` for a product, or `undefined` to leave it out.
 *
 * A function rather than an inline conditional so the rule can be tested.
 * It is the same rule the Offer beside it has always followed: publish no
 * number you do not have. An AggregateRating of 0 is an invalid rich result,
 * and one carrying figures no review produced is a policy matter Google acts
 * on, not a cosmetic one.
 *
 * `undefined` is dropped by JSON.stringify, so the key simply does not
 * appear - which is what the storefront wants for a product nobody has
 * reviewed.
 */
export function aggregateRatingLd(summary?: ReviewSummary) {
  if (!summary || summary.count <= 0) return undefined
  return {
    "@type": "AggregateRating",
    ratingValue: summary.rating,
    reviewCount: summary.count,
  }
}
