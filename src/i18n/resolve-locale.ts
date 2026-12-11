import { routing } from "./routing"

/**
 * Picks the locale for a request from the `[locale]` route segment.
 *
 * Separate from `request.ts` so it can be tested: `getRequestConfig` refuses
 * to run outside a React Server Component, so a test that imports the config
 * module gets "`getRequestConfig` is not supported in Client Components"
 * rather than an answer.
 *
 * `request.ts` used to ignore its argument and return the default locale
 * unconditionally - which is why 199 translated strings were unreachable by
 * route, cookie or header.
 */
export function resolveLocale(requested: string | undefined): string {
  // The membership check is also what stops an arbitrary path segment being
  // interpolated into a filename below.
  return requested && (routing.locales as readonly string[]).includes(requested)
    ? requested
    : routing.defaultLocale
}
