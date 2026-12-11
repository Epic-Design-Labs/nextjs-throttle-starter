"use client"

import { useRouter } from "@/i18n/navigation"
import { AuthFlow } from "@usethrottle/auth/components"
import { track } from "@/lib/analytics"

/** Old path -> the view AuthFlow should open on. */
const VIEW_BY_SEGMENT: Record<string, "signIn" | "signUp" | "forgotPassword" | "resetPassword" | "verifyEmail"> = {
  login: "signIn",
  "sign-in": "signIn",
  register: "signUp",
  "sign-up": "signUp",
  "forgot-password": "forgotPassword",
  "reset-password": "resetPassword",
  "verify-email": "verifyEmail",
}

export function AuthFlowView({ segment }: { segment?: string }) {
  const router = useRouter()
  const initialView = (segment && VIEW_BY_SEGMENT[segment]) || "signIn"

  return (
    <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
      <AuthFlow
        initialView={initialView}
        // Hash routing keeps the view in the URL without a server round trip,
        // so a buyer who switches to "create account" can share or reload it.
        routing="hash"
        afterSignIn={() => {
          track({ name: "login" })
          router.push("/account")
        }}
        afterSignUp={() => {
          track({ name: "sign_up" })
          router.push("/account")
        }}
      />
    </div>
  )
}
