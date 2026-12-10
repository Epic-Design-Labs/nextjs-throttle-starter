"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAuthStore } from "@/store/auth"
import { toast } from "sonner"
import { loginSchema } from "@/lib/validators"

export function LegacyLoginForm() {
  const router = useRouter()
  const login = useAuthStore((s) => s.login)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const result = loginSchema.safeParse({ email, password })
    if (!result.success) {
      toast.error(result.error.issues[0].message)
      return
    }
    setLoading(true)
    const success = login(email, password)
    if (success) {
      toast.success("Welcome back!")
      router.push("/account")
    } else {
      toast.error("Invalid email or password")
    }
    setLoading(false)
  }

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link href="/auth/forgot-password" className="text-xs text-muted-foreground hover:text-foreground">
              Forgot password?
            </Link>
          </div>
          <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? "Signing in..." : "Sign In"}
        </Button>
      </form>
      {/* This form is the fallback when no auth provider is configured, which
          is the default state of a fresh deploy - so it ships to production
          unless something removes it. It used to print two working email and
          password pairs here. Say what this is instead; the demo credentials
          are in the README for local work. */}
      <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3">
        <p className="text-xs text-amber-900">
          <strong>No auth provider is configured.</strong> Sign-in is running
          against an offline mock, and accounts created here are not real.
          Configure Clerk (or another provider) before launch.
        </p>
      </div>
    </>
  )
}
