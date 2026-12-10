"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { ThrottleProvider } from "@usethrottle/auth/components"
import { useAuth } from "@usethrottle/auth/react"
import { useCartStore } from "@/store/cart"
import { isAuthConfigured, throttlePublishableKey } from "@/lib/auth"

/**
 * Mounts Throttle storefront auth for the whole site.
 *
 * With no publishable key nothing mounts: the storefront runs signed-out, and
 * every buyer-plane hook goes through the guarded stubs in
 * `src/hooks/use-throttle-account.ts` rather than throwing.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  if (!isAuthConfigured) return <>{children}</>

  return (
    <ThrottleProvider
      publishableKey={throttlePublishableKey}
      // A guest cart filled before signing in is handed to Throttle, which
      // binds it to the customer. That is how the eventual order gets its
      // customer, since our checkout route cannot identify the buyer. A stale
      // or already-converted cart id is refused by Throttle and sign-in still
      // succeeds.
      claimCartOnSignIn={() => useCartStore.getState().throttleCartId}
    >
      <ClaimNewCarts />
      {children}
    </ThrottleProvider>
  )
}

/**
 * `claimCartOnSignIn` only covers the cart that exists at the moment of
 * sign-in. A buyer whose session is restored on a later visit, or who empties
 * the cart and starts a new one, gets a fresh guest cart that would check out
 * with no customer attached. Claim each new cart id while signed in.
 */
function ClaimNewCarts() {
  const { isAuthenticated, account } = useAuth()
  const cartId = useCartStore((s) => s.throttleCartId)
  const claimed = useRef<string | null>(null)

  useEffect(() => {
    if (!isAuthenticated || !cartId || claimed.current === cartId) return
    claimed.current = cartId
    // An already-claimed or converted cart is refused; both are harmless, so
    // a failure is logged rather than surfaced.
    account.claimCart(cartId).catch((err: unknown) => {
      console.warn("[auth] cart claim skipped:", err)
    })
  }, [isAuthenticated, cartId, account])

  return null
}
