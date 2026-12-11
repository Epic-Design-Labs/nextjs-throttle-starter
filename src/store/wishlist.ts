"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import type { ProductImage } from "@/types"
import { track } from "@/lib/analytics"

export interface WishlistItem {
  productId: string
  name: string
  slug: string
  price: number
  /** Snapshot of ProductVariant.unpriced - this list renders from the store
   *  long after the variant is out of scope, and must not print "$0.00". */
  unpriced?: boolean
  image: ProductImage
}

interface WishlistState {
  items: WishlistItem[]

  addItem: (item: WishlistItem) => void
  removeItem: (productId: string) => void
  hasItem: (productId: string) => boolean
  clearAll: () => void
}

export const useWishlistStore = create<WishlistState>()(
  persist(
    (set, get) => ({
      items: [],

      addItem: (item) => {
        // Only when it is genuinely new: re-adding something already saved
        // is not a second act of interest, and counting it as one quietly
        // inflates the number.
        const alreadySaved = get().items.some(
          (i) => i.productId === item.productId
        )
        set((state) => {
          if (state.items.some((i) => i.productId === item.productId)) {
            return state
          }
          return { items: [...state.items, item] }
        })
        if (!alreadySaved) {
          track({ name: "add_to_wishlist", productId: item.productId })
        }
      },

      removeItem: (productId) => {
        set((state) => ({
          items: state.items.filter((i) => i.productId !== productId),
        }))
      },

      hasItem: (productId) =>
        get().items.some((i) => i.productId === productId),

      clearAll: () => set({ items: [] }),
    }),
    {
      name: "wishlist-storage",
      partialize: (state) => ({ items: state.items }),
    }
  )
)
