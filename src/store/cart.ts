"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import type { CartItem, ProductImage } from "@/types"
import { track } from "@/lib/analytics"
import { siteConfig } from "@/lib/config"
import { cartTokenHeaders } from "@/lib/orders/cart-token-header"

export interface AppliedDiscountState {
  code: string
  amount: number
  currency: string
  type: "percentage" | "fixed_amount"
  freeShipping: boolean
}

interface CartState {
  /** Local-only id used to seed Throttle's externalId on cart creation. */
  externalId: string
  /** Throttle cart UUID. Created on the first add-to-cart. */
  throttleCartId: string | null
  /** Proof this browser owns `throttleCartId`, minted server-side when the
   *  cart was created. Sent at checkout; without it the server ignores the
   *  cart id and builds a fresh cart rather than reusing someone's. */
  throttleCartToken: string | null
  items: CartItem[]
  /** Local variantId → Throttle line-item id. Populated when adds settle. */
  throttleItemIds: Record<string, string>
  appliedDiscount: AppliedDiscountState | null
  isOpen: boolean
  /** Surface-level sync state, useful for "saving…" UI. */
  syncing: boolean
  syncError: string | null

  addItem: (item: {
    variantId: string
    productId: string
    name: string
    variantName: string
    image: ProductImage
    slug: string
    price: number
    /** True when the catalog has no price for this variant. Such an item is
     *  refused here as well as by the server cart route. */
    unpriced?: boolean
    quantity?: number
  }) => void
  removeItem: (variantId: string) => void
  updateQuantity: (variantId: string, quantity: number) => void
  clearCart: () => void
  /**
   * Rebuild the server-side Throttle cart from the current local items.
   * Used to recover when the persisted cart is no longer modifiable
   * (e.g. it was converted to an order by a prior checkout). Returns the
   * new Throttle cart id.
   */
  recreateCart: () => Promise<string>
  toggleCart: () => void
  openCart: () => void
  closeCart: () => void

  applyDiscountCode: (code: string) => Promise<void>
  removeDiscountCode: () => Promise<void>

  getSubtotal: () => number
  getItemCount: () => number
  getDiscountTotal: () => number
}

// Per-tab sync queue — guarantees a quantity PATCH can't race ahead of the
// original POST that yields the throttleItemId. Lives outside Zustand so it
// isn't persisted/serialized.
let syncQueue: Promise<unknown> = Promise.resolve()
function enqueueSync<T>(task: () => Promise<T>): Promise<T> {
  const next = syncQueue.then(task, task)
  // Keep the queue alive even if a task throws.
  syncQueue = next.catch(() => undefined)
  return next
}

/**
 * A persisted throttleCartId can become unusable in three ways:
 *   • 409 `cart_not_open` — the cart was converted to an order (e.g. a prior
 *     checkout that converted it but never ran clearCart()).
 *   • 404 — the cart no longer exists for the active store (e.g. after the
 *     Throttle API key was switched to a different environment, orphaning a
 *     cart that lived in the old one).
 *   • 403 `cart_not_owned` — we cannot prove this cart is ours: a cart
 *     persisted before ownership tokens existed, or one whose token has
 *     aged out. The server will not touch it on our say-so.
 * All three are recovered the same way: rebuild a fresh cart from local
 * items. That is what keeps the ownership rule from stranding a shopper —
 * naming a cart we cannot prove gets us a new one of our own, never a dead
 * cart and an error toast.
 *
 * Exported because the checkout page needs the same rule; two copies of it
 * drift, and the copy that forgets a case is the one that strands someone
 * mid-checkout.
 */
export function isCartUnusableError(
  status: number,
  payload: { error?: { code?: string } } | null
): boolean {
  return (
    status === 403 ||
    status === 404 ||
    status === 409 ||
    payload?.error?.code === "cart_not_open" ||
    payload?.error?.code === "cart_not_owned"
  )
}

async function ensureCartId(get: () => CartState, set: SetState): Promise<string> {
  const existing = get().throttleCartId
  if (existing) return existing
  set({ syncing: true, syncError: null })
  const res = await fetch("/api/throttle/cart", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ externalId: get().externalId }),
  })
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null
    throw new Error(
      payload?.error?.message ?? "Failed to create Throttle cart."
    )
  }
  const { cart, cartToken } = (await res.json()) as {
    cart: { id: string }
    cartToken?: string | null
  }
  set({ throttleCartId: cart.id, throttleCartToken: cartToken ?? null })
  return cart.id
}

type SetState = (
  partial:
    | Partial<CartState>
    | ((state: CartState) => Partial<CartState>)
) => void

async function syncAdd(
  variantId: string,
  quantity: number,
  get: () => CartState,
  set: SetState
): Promise<void> {
  const cartId = await ensureCartId(get, set)
  // Body is intentionally minimal — variantId + quantity only. The
  // server route looks up the canonical price/name/image from the
  // product catalog so the client can't tamper with pricing.
  const res = await fetch(`/api/throttle/cart/${cartId}/items`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...cartTokenHeaders(get().throttleCartToken),
    },
    body: JSON.stringify({ variantId, quantity }),
  })
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => null)) as
      | { error?: { code?: string; message?: string } }
      | null
    // Adding to a converted/closed cart: rebuild a fresh cart from the
    // local items (which already include this one) and stop — the rebuild
    // re-adds everything itself (it doesn't call syncAdd, so no recursion).
    if (isCartUnusableError(res.status, errPayload)) {
      await get().recreateCart()
      return
    }
    throw new Error(errPayload?.error?.message ?? "Failed to add item.")
  }
  const { item } = (await res.json()) as { item: { id: string } }
  set((state) => ({
    throttleItemIds: { ...state.throttleItemIds, [variantId]: item.id },
  }))
}

async function syncUpdate(
  variantId: string,
  quantity: number,
  get: () => CartState
): Promise<void> {
  const cartId = get().throttleCartId
  const itemId = get().throttleItemIds[variantId]
  if (!cartId || !itemId) return
  const res = await fetch(`/api/throttle/cart/${cartId}/items/${itemId}`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      ...cartTokenHeaders(get().throttleCartToken),
    },
    body: JSON.stringify({ quantity }),
  })
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as
      | { error?: { code?: string; message?: string } }
      | null
    // The local items already carry the new quantity, so a rebuild lands on
    // exactly the state the buyer just asked for.
    if (isCartUnusableError(res.status, payload)) {
      await get().recreateCart()
      return
    }
    throw new Error(payload?.error?.message ?? "Failed to update quantity.")
  }
}

async function syncRemove(
  variantId: string,
  get: () => CartState,
  set: SetState
): Promise<void> {
  const cartId = get().throttleCartId
  const itemId = get().throttleItemIds[variantId]
  if (!cartId || !itemId) return
  const res = await fetch(`/api/throttle/cart/${cartId}/items/${itemId}`, {
    method: "DELETE",
    headers: cartTokenHeaders(get().throttleCartToken),
  })
  // A 404 here is the line item already being gone, which is the outcome we
  // wanted - not an unusable cart, so it is handled before that check.
  if (!res.ok && res.status !== 404) {
    const payload = (await res.json().catch(() => null)) as
      | { error?: { code?: string; message?: string } }
      | null
    if (isCartUnusableError(res.status, payload)) {
      // The item is already out of local items, so the rebuilt cart omits it.
      await get().recreateCart()
      return
    }
    throw new Error(payload?.error?.message ?? "Failed to remove item.")
  }
  set((state) => {
    const next = { ...state.throttleItemIds }
    delete next[variantId]
    return { throttleItemIds: next }
  })
}

function makeExternalId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID()
  }
  return `cart_${Math.random().toString(36).slice(2)}_${Date.now()}`
}

function runSync(
  label: string,
  set: SetState,
  task: () => Promise<unknown>
) {
  set({ syncing: true, syncError: null })
  enqueueSync(task)
    .catch((err: Error) => {
      console.error(`[cart sync] ${label} failed:`, err)
      set({ syncError: err.message })
    })
    .finally(() => {
      // Settle the spinner once the *latest* mutation completes; pending
      // queued tasks keep `syncing` true via their own runSync calls.
      if (syncQueue === Promise.resolve()) set({ syncing: false })
      else syncQueue.finally(() => set({ syncing: false }))
    })
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      externalId: makeExternalId(),
      throttleCartId: null,
      throttleCartToken: null,
      items: [],
      throttleItemIds: {},
      appliedDiscount: null,
      isOpen: false,
      syncing: false,
      syncError: null,

      addItem: (item) => {
        // Backstop for the PDP's own check. An unpriced line would sync to the
        // server cart at 0 and make the order total wrong; the server route
        // refuses it, so accepting it locally only produces a cart that cannot
        // check out.
        if (item.unpriced === true) {
          console.warn(
            `[cart] refusing unpriced variant ${item.variantId} - no catalog price`
          )
          return
        }

        const quantity = item.quantity ?? 1
        const existing = get().items.find((i) => i.variantId === item.variantId)

        if (existing) {
          const nextQty = existing.quantity + quantity
          set((state) => ({
            items: state.items.map((i) =>
              i.variantId === item.variantId
                ? { ...i, quantity: nextQty, lineTotal: i.price * nextQty }
                : i
            ),
          }))
          runSync("update", set, () => syncUpdate(item.variantId, nextQty, get))
          return
        }

        const newItem: CartItem = {
          id: item.variantId,
          variantId: item.variantId,
          productId: item.productId,
          name: item.name,
          variantName: item.variantName,
          image: item.image,
          slug: item.slug,
          price: item.price,
          quantity,
          lineTotal: item.price * quantity,
        }
        set((state) => ({ items: [...state.items, newItem] }))

        track({
          name: "add_to_cart",
          productId: item.productId,
          variantId: item.variantId,
          quantity,
          price: item.price,
          currency: siteConfig.currency,
        })

        runSync("add", set, () => syncAdd(item.variantId, quantity, get, set))
      },

      removeItem: (variantId) => {
        const removed = get().items.find((i) => i.variantId === variantId)
        set((state) => ({
          items: state.items.filter((i) => i.variantId !== variantId),
        }))
        if (removed) {
          track({
            name: "remove_from_cart",
            productId: removed.productId,
            variantId,
          })
        }
        runSync("remove", set, () => syncRemove(variantId, get, set))
      },

      updateQuantity: (variantId, quantity) => {
        if (quantity <= 0) {
          get().removeItem(variantId)
          return
        }
        set((state) => ({
          items: state.items.map((i) =>
            i.variantId === variantId
              ? { ...i, quantity, lineTotal: i.price * quantity }
              : i
          ),
        }))
        runSync("update", set, () => syncUpdate(variantId, quantity, get))
      },

      clearCart: () => {
        // Abandon the Throttle cart server-side and start fresh on the next
        // add. Cheaper than a fan-out of DELETEs, and Throttle's cart
        // lifecycle handles expiry/abandonment cleanly.
        set({
          items: [],
          throttleCartId: null,
          // Dropped with the cart it proves. A token left behind would be
          // offered for whatever cart id came next.
          throttleCartToken: null,
          throttleItemIds: {},
          appliedDiscount: null,
          externalId: makeExternalId(),
          syncError: null,
        })
      },

      recreateCart: async () => {
        // Build the replacement cart FULLY (create + re-add every item)
        // before swapping it into the store. Exposing the new throttleCartId
        // while the cart is still empty would let the checkout effect fire a
        // shipping calc against an empty cart and get back no methods. Mint a
        // fresh externalId too — reusing the old one risks Throttle handing
        // back the same converted cart.
        const items = get().items
        const externalId = makeExternalId()
        const createRes = await fetch("/api/throttle/cart", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ externalId }),
        })
        if (!createRes.ok) throw new Error("Failed to recreate cart.")
        const { cart, cartToken } = (await createRes.json()) as {
          cart: { id: string }
          cartToken?: string | null
        }
        const throttleItemIds: Record<string, string> = {}
        for (const item of items) {
          const r = await fetch(`/api/throttle/cart/${cart.id}/items`, {
            method: "POST",
            // The token just minted for THIS cart, not get().throttleCartToken
            // - the store still holds the old cart's token until the swap at
            // the end of this function, and sending it would fail ownership
            // on every line of the rebuild.
            headers: {
              "content-type": "application/json",
              ...cartTokenHeaders(cartToken),
            },
            body: JSON.stringify({
              variantId: item.variantId,
              quantity: item.quantity,
            }),
          })
          if (r.ok) {
            const { item: li } = (await r.json()) as { item: { id: string } }
            throttleItemIds[item.variantId] = li.id
          }
        }
        // One atomic swap: the checkout effect re-runs exactly once, now
        // against a fully populated cart.
        set({
          throttleCartId: cart.id,
          throttleCartToken: cartToken ?? null,
          throttleItemIds,
          externalId,
          appliedDiscount: null,
          syncError: null,
        })
        return cart.id
      },

      applyDiscountCode: async (code) => {
        const post = (cartId: string) =>
          fetch(`/api/throttle/cart/${cartId}/discount`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              // Read at call time: the retry below runs against a cart
              // recreateCart() has only just made.
              ...cartTokenHeaders(get().throttleCartToken),
            },
            body: JSON.stringify({ code }),
          })

        let res = await post(await ensureCartId(get, set))
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as
            | { error?: { code?: string; message?: string } }
            | null
          // Same rule as the item syncs: a cart we cannot prove, or one that
          // is gone, is rebuilt rather than surfaced as a toast the buyer
          // cannot act on. Retried once, so a genuinely bad code still
          // reports as a bad code.
          if (isCartUnusableError(res.status, payload)) {
            res = await post(await get().recreateCart())
          }
          if (!res.ok) {
            const retryPayload = (await res.json().catch(() => null)) as
              | { error?: { message?: string } }
              | null
            throw new Error(
              retryPayload?.error?.message ??
                payload?.error?.message ??
                "Could not apply discount."
            )
          }
        }
        const { discount } = (await res.json()) as {
          discount: AppliedDiscountState | null
        }
        set({ appliedDiscount: discount })
      },

      removeDiscountCode: async () => {
        const cartId = get().throttleCartId
        if (!cartId) {
          set({ appliedDiscount: null })
          return
        }
        const res = await fetch(`/api/throttle/cart/${cartId}/discount`, {
          method: "DELETE",
          headers: cartTokenHeaders(get().throttleCartToken),
        })
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as
            | { error?: { code?: string; message?: string } }
            | null
          // A cart we cannot use has no discount on it to strip, and the
          // rebuild starts clean, so the buyer's intent is already met.
          if (!isCartUnusableError(res.status, payload)) {
            throw new Error(
              payload?.error?.message ?? "Could not remove discount."
            )
          }
          await get().recreateCart()
        }
        set({ appliedDiscount: null })
      },

      toggleCart: () => set((state) => ({ isOpen: !state.isOpen })),
      openCart: () => set({ isOpen: true }),
      closeCart: () => set({ isOpen: false }),

      getSubtotal: () =>
        get().items.reduce((sum, item) => sum + item.lineTotal, 0),
      getItemCount: () =>
        get().items.reduce((sum, item) => sum + item.quantity, 0),
      getDiscountTotal: () => {
        const d = get().appliedDiscount
        if (!d) return 0
        if (d.type === "fixed_amount") return d.amount
        // percentage — `amount` is the percent in basis-points-style
        // (e.g. 1000 = 10%). Apply against subtotal.
        const subtotal = get().items.reduce((s, i) => s + i.lineTotal, 0)
        return Math.round((subtotal * d.amount) / 10000)
      },
    }),
    {
      name: "cart-storage",
      partialize: (state) => ({
        externalId: state.externalId,
        throttleCartId: state.throttleCartId,
        throttleCartToken: state.throttleCartToken,
        items: state.items,
        throttleItemIds: state.throttleItemIds,
        appliedDiscount: state.appliedDiscount,
      }),
    }
  )
)
