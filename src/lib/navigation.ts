export interface NavItem {
  /**
   * A translation key, not display text. These tables are rendered in every
   * locale, so holding English here puts English in the Spanish footer and
   * nothing marks it as a bug.
   */
  labelKey: string
  href: string
}

export interface NavSection {
  labelKey: string
  items: NavItem[]
}

// Single source of truth for all navigation across desktop header,
// mobile menu, and anywhere else. Edit this one file to update all menus.

export interface CategoryNavItem {
  /**
   * A category name as the catalog spells it. NOT translated: the live nav is
   * built from the category repository, which returns whatever the backend
   * holds, so translating the fallback would make the outage path disagree
   * with the normal one.
   */
  name: string
  href: string
}

/**
 * OUTAGE FALLBACK ONLY. The shop nav is built from the category repository
 * (see src/components/layout/header.tsx); this list is what renders when that
 * read comes back empty.
 *
 * It is NOT the nav. Hardcoded category slugs were the nav once, and the
 * moment a real catalog landed none of them existed, so the entire primary
 * navigation 404'd. Keep this short and keep it pointing at routes that exist
 * whatever the catalog is.
 */
export const fallbackShopLinks: CategoryNavItem[] = [
  { name: "Electronics", href: "/electronics" },
  { name: "Clothing", href: "/clothing" },
  { name: "Home & Kitchen", href: "/home-kitchen" },
  { name: "Accessories", href: "/accessories" },
  { name: "Food & Drink", href: "/food-drink" },
]

export const accountLinks: NavItem[] = [
  { labelKey: "account.title", href: "/account" },
  { labelKey: "nav.wishlist", href: "/wishlist" },
  // Orders, addresses, saved cards and subscriptions are tabs inside
  // /account now - the account dashboard owns its own routing.
  { labelKey: "common.orders", href: "/account#orders" },
]

export const infoLinks: NavItem[] = [
  { labelKey: "brands.title", href: "/brands" },
  { labelKey: "blog.title", href: "/blog" },
  { labelKey: "pages.title", href: "/pages" },
  { labelKey: "nav.about", href: "/about" },
  { labelKey: "nav.contact", href: "/contact" },
  { labelKey: "nav.faq", href: "/faq" },
]

/**
 * The sections below the shop one in the mobile menu. "Shop" is not here: it
 * is built from the live category list by the header, with
 * {@link fallbackShopLinks} behind it.
 */
export const staticMenuSections: NavSection[] = [
  { labelKey: "nav.account", items: accountLinks },
  { labelKey: "nav.info", items: infoLinks },
]
