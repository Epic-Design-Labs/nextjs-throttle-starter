import { createNavigation } from "next-intl/navigation"
import { routing } from "./routing"

/**
 * Locale-aware navigation primitives.
 *
 * Use these instead of `next/link` and `next/navigation` for internal links:
 * they keep the active locale in the URL. A plain `<Link href="/shop">` on a
 * Spanish page sends the reader to the English page, and the only sign is
 * that the language quietly changes.
 */
export const { Link, redirect, usePathname, useRouter, getPathname } =
  createNavigation(routing)
