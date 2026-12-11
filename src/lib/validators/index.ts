import { z } from "zod"

// --- Address ---

export const addressSchema = z.object({
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  line1: z.string().min(1, "Address is required"),
  line2: z.string().optional(),
  city: z.string().min(1, "City is required"),
  state: z.string().min(1, "State is required"),
  postalCode: z.string().min(1, "Postal code is required"),
  country: z.string().min(1, "Country is required"),
  phone: z.string().optional(),
})

// --- Auth ---

export const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
})

export const registerSchema = z
  .object({
    firstName: z.string().min(1, "First name is required"),
    lastName: z.string().min(1, "Last name is required"),
    email: z.string().email("Invalid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  })

export const forgotPasswordSchema = z.object({
  email: z.string().email("Invalid email address"),
})

// --- Checkout ---

export const checkoutFormSchema = z.object({
  email: z.string().email("Invalid email address"),
  shippingAddress: addressSchema,
  billingAddress: addressSchema.optional(),
  sameAsShipping: z.boolean().default(true),
})

// --- Contact ---

/**
 * No CR or LF. `name` and `subject` are composed into an outbound email, and
 * `subject` becomes a mail header: a newline in a header value is how an
 * injected `Bcc:` gets added. The mailer here is deliberately
 * provider-agnostic, so nothing downstream can be relied on to strip it.
 */
const singleLine = (max: number, label: string) =>
  z
    .string()
    .min(1, `${label} is required`)
    .max(max, `${label} must be ${max} characters or fewer`)
    .regex(/^[^\r\n]*$/, `${label} cannot contain line breaks`)

export const contactFormSchema = z.object({
  name: singleLine(100, "Name"),
  // The address is also composed into a header, so it is held to the same rule.
  email: z
    .string()
    .email("Invalid email address")
    .max(254, "Email address is too long")
    .regex(/^[^\r\n]*$/, "Email address cannot contain line breaks"),
  subject: singleLine(200, "Subject"),
  // Line breaks are fine in a body; an unbounded one is not.
  message: z
    .string()
    .min(10, "Message must be at least 10 characters")
    .max(5000, "Message must be 5000 characters or fewer"),
})

// --- Newsletter ---

export const newsletterSchema = z.object({
  // Same bounds as the contact form's address. An unbounded string reaches a
  // provider's API, and the CRLF guard matters anywhere a value might be
  // composed into a header downstream.
  email: z
    .string()
    .email("Invalid email address")
    .max(254, "Email address is too long")
    .regex(/^[^\r\n]*$/, "Email address cannot contain line breaks"),
})

// --- Type exports ---

export type AddressFormData = z.infer<typeof addressSchema>
export type LoginFormData = z.infer<typeof loginSchema>
export type RegisterFormData = z.infer<typeof registerSchema>
export type ForgotPasswordFormData = z.infer<typeof forgotPasswordSchema>
export type CheckoutFormData = z.infer<typeof checkoutFormSchema>
export type ContactFormData = z.infer<typeof contactFormSchema>
export type NewsletterFormData = z.infer<typeof newsletterSchema>
