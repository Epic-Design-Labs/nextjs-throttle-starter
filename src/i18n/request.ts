import { getRequestConfig } from "next-intl/server"
import { resolveLocale } from "./resolve-locale"

/**
 * Resolves the locale for a request from the `[locale]` route segment.
 *
 * The rule itself lives in `resolve-locale.ts` so it can be tested; this file
 * is only the framework wrapper.
 */
export default getRequestConfig(async ({ requestLocale }) => {
  const locale = resolveLocale(await requestLocale)

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  }
})
