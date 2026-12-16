"use client"

import { Link } from "@/i18n/navigation"
import { Search, ShoppingBag, User, Menu, Heart, ChevronDown } from "lucide-react"
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet"
import { SearchModal } from "@/components/search/search-modal"
import { cn } from "@/lib/utils"
import { fallbackShopLinks, staticMenuSections } from "@/lib/navigation"
import { siteConfig } from "@/lib/config"
import { useTranslations } from "next-intl"
import { useState, useEffect, useRef } from "react"
import type { Category } from "@/types"
import { useCartStore } from "@/store/cart"
import { UserButton } from "@usethrottle/auth/components"
import { isAuthConfigured } from "@/lib/auth"
import { useAuth } from "@/hooks/use-throttle-account"

interface HeaderProps {
  /** All categories (top-level + subcategories) from the repository layer */
  categories?: Category[]
}

export function Header({ categories = [] }: HeaderProps) {
  const allCategories = categories

  // The shop nav comes from the catalog, not from a hardcoded list. Hardcoded
  // slugs stop existing the moment a real catalog lands, and the whole primary
  // nav 404s. The static list is the outage fallback, used only when the
  // category read comes back empty.
  const topLevelCategories = allCategories
    .filter((c) => !c.parentId)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))

  const shopNav =
    topLevelCategories.length > 0
      ? topLevelCategories.map((c) => ({ name: c.name, href: `/${c.slug}` }))
      : fallbackShopLinks

  const t = useTranslations("nav")
  const tCommon = useTranslations("common")
  const tAll = useTranslations()

  /**
   * One shape for the menu, whatever the item came from.
   *
   * Category names come from the catalog and are shown as the backend spells
   * them; the static sections carry translation keys. Resolving both to
   * `label` here is what keeps "All Brands" out of the Spanish menu without
   * translating a category name that has no translation.
   */
  const menuSections = [
    { label: t("shop"), items: shopNav.map((i) => ({ label: i.name, href: i.href })) },
    ...staticMenuSections.map((section) => ({
      label: tAll(section.labelKey),
      items: section.items.map((i) => ({ label: tAll(i.labelKey), href: i.href })),
    })),
  ]
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null)
  const openCart = useCartStore((s) => s.openCart)
  // Select the COUNT, not `getItemCount`. A selector that returns a store
  // function returns the same reference on every change, so this component
  // never re-rendered when the cart did and the header badge stayed at
  // whatever it read on load. Calling it inside the selector returns a
  // number, which zustand compares by value.
  const cartItemCount = useCartStore((s) => s.getItemCount())
  const { isAuthenticated } = useAuth()

  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const itemCount = mounted ? cartItemCount : 0

  // The badge is only in the DOM above zero, so when it carried the live
  // region the first item added to an empty cart changed nothing a screen
  // reader was watching. This region is always present instead, and stays
  // empty until the count changes while the page is open - populated on
  // mount it would read the cart out on every navigation.
  const [cartAnnouncement, setCartAnnouncement] = useState("")
  const lastCount = useRef<number | null>(null)
  useEffect(() => {
    if (!mounted) return
    if (lastCount.current === null) {
      lastCount.current = cartItemCount
      return
    }
    if (lastCount.current === cartItemCount) return
    lastCount.current = cartItemCount
    setCartAnnouncement(t("cartItemCount", { count: cartItemCount }))
  }, [mounted, cartItemCount, t])

  // Cmd+K / Ctrl+K to open search
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault()
        setSearchOpen(true)
      }
    }
    document.addEventListener("keydown", handleKeyDown)
    return () => document.removeEventListener("keydown", handleKeyDown)
  }, [])

  return (
    <>
    <header className="sticky top-0 z-50 w-full border-b bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/60">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Mobile menu */}
        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <SheetTrigger
            className="inline-flex items-center justify-center rounded-md p-2 text-foreground/60 hover:bg-accent hover:text-foreground lg:hidden"
            aria-label={t("openMenu")}
            aria-expanded={mobileMenuOpen}
          >
            <Menu className="h-5 w-5" />
          </SheetTrigger>
          <SheetContent side="left" className="!w-full !gap-0 sm:!w-80" showCloseButton={false}>
            <div className="shrink-0 px-6 pt-5 pb-2">
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="text-sm text-muted-foreground hover:text-foreground"
              >
                &larr; {tCommon("close")}
              </button>
            </div>

            <nav className="flex flex-1 flex-col overflow-y-auto px-6 pb-8">
              {menuSections.map((section, sectionIdx) => (
                <div key={section.label}>
                  {sectionIdx > 0 && <div className="my-4 border-t" />}
                  <p className="mb-2 mt-4 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                    {section.label}
                  </p>
                  <div className="ml-3">
                  {section.items.map((item) => {
                    const slug = item.href.replace("/", "")
                    const parentCat = allCategories.find((c) => c.slug === slug)
                    const subcats = parentCat
                      ? allCategories.filter((c) => c.parentId === parentCat.id)
                      : []
                    const hasSubcats = subcats.length > 0
                    const isExpanded = expandedCategory === item.label

                    return (
                      <div key={item.label}>
                        <div className="flex items-center">
                          <Link
                            href={item.href}
                            className="flex-1 py-2.5 text-sm font-medium text-foreground transition-colors hover:text-foreground/70"
                            onClick={() => setMobileMenuOpen(false)}
                          >
                            {item.label}
                          </Link>
                          {hasSubcats && (
                            <button
                              onClick={() => setExpandedCategory(isExpanded ? null : item.label)}
                              className="p-2 text-muted-foreground hover:text-foreground"
                              aria-label={`${isExpanded ? tCommon("collapse") : tCommon("expand")} ${item.label}`}
                              aria-expanded={isExpanded}
                            >
                              <ChevronDown className={cn("h-4 w-4 transition-transform", isExpanded && "rotate-180")} />
                            </button>
                          )}
                        </div>
                        {hasSubcats && isExpanded && (
                          <div className="mb-2 ml-4 flex flex-col border-l pl-4">
                            {subcats.map((sub) => (
                              <Link
                                key={sub.id}
                                href={`/${sub.slug}`}
                                className="py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
                                onClick={() => setMobileMenuOpen(false)}
                              >
                                {sub.name}
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                  </div>
                </div>
              ))}
            </nav>
          </SheetContent>
        </Sheet>

        {/* Logo */}
        <Link href="/" className="text-xl font-semibold tracking-tight">
          {siteConfig.name}
        </Link>

        {/* Desktop nav */}
        <nav className="hidden lg:flex lg:gap-6">
          {shopNav.map((item) => (
            <Link
              key={item.name}
              href={item.href}
              className="text-sm font-medium text-foreground transition-colors hover:text-foreground/70"
            >
              {item.name}
            </Link>
          ))}
        </nav>

        {/* Actions */}
        <div className="flex items-center">
          <button
            onClick={() => setSearchOpen(true)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-accent"
            aria-label={t("searchProducts")}
          >
            <Search className="h-5 w-5" />
          </button>

          <Link
            href="/wishlist"
            className="hidden h-10 w-10 items-center justify-center rounded-md hover:bg-accent lg:inline-flex"
            aria-label={t("wishlist")}
          >
            <Heart className="h-5 w-5" />
          </Link>

          {/* Account — desktop only.
              Signed in, UserButton is the SDK's own identity dropdown (manage
              account, sign out), so there is no local copy of a profile menu
              to drift from the panels behind it. Signed out, or with no auth
              provider configured, it is a plain link. */}
          {mounted && isAuthConfigured && isAuthenticated ? (
            <div className="hidden h-10 items-center lg:inline-flex">
              <UserButton mode="navigate" accountUrl="/account" />
            </div>
          ) : (
            <Link
              href="/auth"
              className="hidden h-10 w-10 items-center justify-center rounded-md hover:bg-accent lg:inline-flex"
              aria-label={tCommon("signIn")}
            >
              <User className="h-5 w-5" />
            </Link>
          )}

          {/* Cart */}
          <button
            onClick={openCart}
            className="relative inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-accent"
            aria-label={
              itemCount > 0
                ? t("openCartWithCount", { count: itemCount })
                : t("openCart")
            }
          >
            <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            {itemCount > 0 && (
              <span
                className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-foreground text-[10px] font-medium text-background"
                aria-hidden="true"
              >
                {itemCount > 9 ? "9+" : itemCount}
              </span>
            )}
          </button>
          <span className="sr-only" aria-live="polite" aria-atomic="true">
            {cartAnnouncement}
          </span>
        </div>
      </div>
    </header>

      <SearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  )
}
