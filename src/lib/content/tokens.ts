import { siteConfig } from "@/lib/config"
import { formatPrice } from "@/lib/utils"
import { freeShippingOffered } from "@/lib/shipping-offer"

/**
 * Values a content file can reference with `{{token}}`.
 *
 * The shipping policy was a React component precisely because it needed the
 * configured free-shipping threshold, and a policy that contradicts the
 * banner at the top of every page is worse than no policy. Moving the prose
 * to markdown must not lose that, so the handful of values that have to stay
 * in step with configuration are substituted at render.
 *
 * Deliberately a small, closed set. This is not a template language: an
 * unknown token is left alone and reported, never evaluated.
 */
export function contentTokens(): Record<string, string> {
  return {
    freeShippingThreshold: freeShippingOffered()
      ? formatPrice(siteConfig.freeShippingThreshold)
      : "",
    storeName: siteConfig.name,
  }
}

/** Tokens that appear in a body but are not defined. */
export function unknownTokens(body: string, tokens = contentTokens()): string[] {
  const found = body.match(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g) ?? []
  return Array.from(
    new Set(
      found
        .map((raw) => raw.replace(/[{}\s]/g, ""))
        // hasOwn, not `in`: `in` walks the prototype chain, so
        // {{constructor}} and {{__proto__}} would look like known tokens and
        // render Object.prototype internals into the page.
        .filter((name) => !Object.hasOwn(tokens, name))
    )
  )
}

/**
 * Replace `{{token}}` with its value.
 *
 * An unknown token is left in the text rather than replaced with an empty
 * string. A policy that silently loses a sentence is the failure that is hard
 * to notice; a visible `{{typo}}` is the one someone fixes.
 */
export function renderTokens(body: string, tokens = contentTokens()): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (raw, name: string) =>
    Object.hasOwn(tokens, name) ? tokens[name] : raw
  )
}
