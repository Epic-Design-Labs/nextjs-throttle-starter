import { z } from "zod"

// Validate environment variables at build/startup time.
// Throttle keys are *optional* here so the starter still boots without
// them — the Throttle library throws a clear runtime error if a server
// request is attempted without a key.

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  NEXT_PUBLIC_BASE_URL: z.string().url().optional(),

  // Throttle — usethrottle.dev
  THROTTLE_API_KEY: z.string().startsWith("sk_").optional(),
  THROTTLE_STORE_ID: z.string().uuid().optional(),
  THROTTLE_WEBHOOK_SECRET: z.string().optional(),

  // Signs the guest order-confirmation token. Optional: derived from
  // THROTTLE_API_KEY with HKDF when unset, and the feature is simply absent
  // when there is neither.
  GUEST_ORDER_TOKEN_SECRET: z.string().min(32).optional(),
  GUEST_ORDER_TOKEN_TTL_SECONDS: z.string().optional(),
  THROTTLE_API_BASE_URL: z
    .string()
    .url()
    .default("https://api.usethrottle.dev"),
  NEXT_PUBLIC_THROTTLE_CHECKOUT_URL: z
    .string()
    .url()
    .default("https://checkout.usethrottle.dev"),
  NEXT_PUBLIC_THROTTLE_PARENT_ORIGIN: z.string().url().optional(),

  // Buyer accounts — Throttle storefront auth. The publishable key is the
  // only thing it needs, and it is public by design: every buyer-scoped call
  // is made by the browser and scoped by the buyer's own token. Absent, the
  // storefront runs permanently signed-out and guest checkout is unaffected.
  NEXT_PUBLIC_THROTTLE_PUBLISHABLE_KEY: z
    .string()
    .startsWith("pk_")
    .optional(),

  // Mail. Both the key and the verified sender are needed before anything is
  // sent; with either missing the store has no mailer and the contact form
  // says so rather than pretending. See src/lib/mail/index.ts.
  MAIL_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().email().optional(),
  MAIL_ENDPOINT: z.string().url().optional(),
  /** Where contact-form messages are delivered. */
  CONTACT_INBOX: z.string().email().optional(),

  // Newsletter. Both the key and the endpoint are needed; with either missing
  // the store has no provider and the signup route answers 503 rather than
  // thanking someone for subscribing to nothing. See src/lib/newsletter.
  NEWSLETTER_API_KEY: z.string().optional(),
  NEWSLETTER_ENDPOINT: z.string().url().optional(),
  NEWSLETTER_LIST_ID: z.string().optional(),

  // How many proxies of your own sit in front of the app. Rate limiting reads
  // x-forwarded-for from the right, since forged hops land on the left; this
  // says how much further left to look. 0 (the default) is right for Vercel
  // and for a single nginx. See src/lib/http/rate-limit.ts.
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).optional(),
})

export type Env = z.infer<typeof envSchema>

function validateEnv() {
  const result = envSchema.safeParse(process.env)

  if (!result.success) {
    console.error(
      "❌ Invalid environment variables:",
      result.error.flatten().fieldErrors
    )
    throw new Error("Invalid environment variables")
  }

  return result.data
}

export const env = validateEnv()
