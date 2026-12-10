export interface NavItem {
  name: string
  href: string
}

export interface NavSection {
  label: string
  items: NavItem[]
}

// Single source of truth for all navigation across desktop header,
// mobile menu, and anywhere else. Edit this one file to update all menus.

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
export const fallbackShopLinks: NavItem[] = [
  { name: "Electronics", href: "/electronics" },
  { name: "Clothing", href: "/clothing" },
  { name: "Home & Kitchen", href: "/home-kitchen" },
  { name: "Accessories", href: "/accessories" },
  { name: "Food & Drink", href: "/food-drink" },
]

export const accountLinks: NavItem[] = [
  { name: "My Account", href: "/account" },
  { name: "Wishlist", href: "/wishlist" },
  // Orders, addresses, saved cards and subscriptions are tabs inside
  // /account now - the account dashboard owns its own routing.
  { name: "Orders", href: "/account#orders" },
]

export const infoLinks: NavItem[] = [
  { name: "All Brands", href: "/brands" },
  { name: "Blog", href: "/blog" },
  { name: "Pages", href: "/pages" },
  { name: "About", href: "/about" },
  { name: "Contact", href: "/contact" },
  { name: "FAQ", href: "/faq" },
]

/**
 * The sections below the shop one in the mobile menu. "Shop" is not here: it
 * is built from the live category list by the header, with
 * {@link fallbackShopLinks} behind it.
 */
export const staticMenuSections: NavSection[] = [
  { label: "Account", items: accountLinks },
  { label: "Info", items: infoLinks },
]
