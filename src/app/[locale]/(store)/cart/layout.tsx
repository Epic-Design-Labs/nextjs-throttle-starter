import type { Metadata } from "next"

// Utility pages: never indexed. A cart or wishlist is per-visitor and a search
// results page is thin, duplicate content Google asks you to keep out of the
// index. `follow` so the product links on them still pass crawl paths.
export const metadata: Metadata = {
  robots: { index: false, follow: true },
  title: "Cart",
  description: "Review your shopping cart.",
}

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return children
}
