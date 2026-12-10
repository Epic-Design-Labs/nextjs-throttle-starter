"use client"

import {
  useAddresses as useThrottleAddresses,
  useAuth as useThrottleAuth,
  useCustomer as useThrottleCustomer,
  useOrder as useThrottleOrder,
} from "@usethrottle/auth/react"
import { isAuthConfigured } from "@/lib/auth"

/**
 * Guarded re-exports of the Throttle buyer-plane hooks. **Import these, not
 * the SDK's.**
 *
 * Every hook in `@usethrottle/auth/react` throws when no provider is mounted
 * ("useAuth must be used inside a ThrottleAuthProvider"), and `AuthProvider`
 * only mounts when a publishable key is set. Calling the SDK's hooks directly
 * would white-screen `/checkout` for every guest the moment the key is
 * missing - which is the default state of a fresh deploy.
 *
 * The implementation is chosen once at module load (`NEXT_PUBLIC_*` is inlined
 * at build time), so React only ever sees one function per name and the rules
 * of hooks hold. The stubs answer "signed out, nothing saved", which is the
 * truth without a key.
 */

function emptyResource<T>(data: T) {
  return { data, isLoading: false, error: null, refetch: async () => {} }
}

type AuthResult = ReturnType<typeof useThrottleAuth>

/** Signed-out stand-in. The clients throw if anything actually calls them -
 *  that would be a real bug, and resolving silently would hide it. */
function unavailable(): never {
  throw new Error(
    "Throttle storefront auth is not configured (NEXT_PUBLIC_THROTTLE_PUBLISHABLE_KEY is unset)."
  )
}

const unavailableClient = new Proxy({} as never, { get: unavailable })

const signedOutAuth = {
  isAuthenticated: false,
  isLoading: false,
  status: "signed-out",
  customer: null,
  auth: unavailableClient,
  account: unavailableClient,
} as unknown as AuthResult

export const useAuth: typeof useThrottleAuth = isAuthConfigured
  ? useThrottleAuth
  : () => signedOutAuth

export const useCustomer: typeof useThrottleCustomer = isAuthConfigured
  ? useThrottleCustomer
  : (() =>
      emptyResource(null)) as unknown as typeof useThrottleCustomer

export const useAddresses: typeof useThrottleAddresses = isAuthConfigured
  ? useThrottleAddresses
  : (() =>
      emptyResource([])) as unknown as typeof useThrottleAddresses

export const useOrder: typeof useThrottleOrder = isAuthConfigured
  ? useThrottleOrder
  : (() => emptyResource(null)) as unknown as typeof useThrottleOrder
