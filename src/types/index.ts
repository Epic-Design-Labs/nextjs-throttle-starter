// ============================================================================
// Core Ecommerce Types — Backend-Agnostic Data Contract
// ============================================================================

// --- Brand ---

export interface Brand {
  id: string
  name: string
  slug: string
  description: string
}

// --- CMS-style Pages ---

export interface CmsPage {
  id: string
  title: string
  slug: string
  /** Short summary shown on the pages index */
  excerpt?: string
  /** Markdown content, rendered with <MarkdownContent /> (.blog-body prose) */
  body: string
  publishedAt: string
  updatedAt?: string
  /**
   * The locale this content is actually written in. When it differs from the
   * locale that was requested, the reader is seeing a fallback.
   */
  locale: string
  /**
   * Locales this slug has content for. Only these may be advertised as
   * hreflang alternates - claiming a translation that does not exist and
   * serving the default language instead is a duplicate content signal.
   */
  availableLocales: string[]
}

// --- Blog Posts ---

export interface BlogPost {
  id: string
  title: string
  slug: string
  excerpt: string
  body: string
  author: string
  tags: string[]
  coverImage?: ProductImage
  publishedAt: string
  updatedAt?: string
  /**
   * The locale this content is actually written in. When it differs from the
   * locale that was requested, the reader is seeing a fallback.
   */
  locale: string
  /**
   * Locales this slug has content for. Only these may be advertised as
   * hreflang alternates - claiming a translation that does not exist and
   * serving the default language instead is a duplicate content signal.
   */
  availableLocales: string[]
}

// --- Product ---

export type ProductStatus = "draft" | "active" | "archived"

export interface ProductImage {
  url: string
  alt: string
  width?: number
  height?: number
}

export interface ProductOption {
  name: string // e.g., "Color", "Size"
  value: string // e.g., "Black", "M"
}

export interface VariantInventory {
  quantity: number
  trackInventory: boolean
  allowBackorder: boolean
}

export interface ProductVariant {
  id: string
  productId: string
  sku: string
  /**
   * Variant label, e.g. "Large / Black". Use the sentinel "Default" for a
   * single-variant product: the cart lines suppress exactly that value, so a
   * source that fills this with the product title prints the name twice.
   */
  name: string
  price: number // in cents
  /**
   * True when the source says the item exists but has NO price (made to order,
   * awaiting costing, quote-only). `price` is then meaningless - do not render
   * it, do not publish it in OG tags or schema.org offers, and do not let the
   * item reach the cart. Check it through `isUnpriced()` in src/lib/pricing.ts
   * rather than comparing `price` to 0: zero is a price claim, absence is not.
   */
  unpriced?: boolean
  compareAtPrice?: number // original price for sale display
  currency: string
  inventory: VariantInventory
  options: ProductOption[]
  images: ProductImage[]
  weight?: number
  dimensions?: { length: number; width: number; height: number }
}

export interface Product {
  id: string
  name: string
  slug: string
  /** Short blurb shown in the product info column (1–2 sentences) */
  description: string
  /** Full HTML description shown below gallery/add-to-cart (.blog-body prose) */
  body?: string
  images: ProductImage[]
  status: ProductStatus
  brandId: string
  categoryIds: string[]
  tags: string[]
  variants: ProductVariant[]
  /**
   * Aggregate review score, ABSENT when nothing has reviewed this product.
   *
   * Optional on purpose. The starter has no review system, so an untouched
   * fork shows no stars at all rather than inventing them - and a backend
   * that returns no aggregate must leave this undefined, never `{rating: 0,
   * count: 0}`. Zero stars is a claim ("rated, badly"); absence is the truth
   * ("not rated"). It is also what keeps `aggregateRating` out of the
   * product's structured data, which Google treats as a policy matter.
   */
  reviews?: ReviewSummary
  featured: boolean
  /**
   * Merchandising order for search results: lower sorts first, absent sorts
   * last. It only ever BREAKS TIES between equally relevant matches - it never
   * lifts a weaker match above a stronger one. Map a backend's own sort-order
   * field onto it (BigCommerce sort order, a PIM's search weight).
   */
  searchWeight?: number
  createdAt: string
  updatedAt: string
}

// --- Category ---

export interface Category {
  id: string
  name: string
  slug: string
  description: string
  image?: ProductImage
  parentId?: string
  order: number
}

// --- Cart ---

export interface CartItem {
  id: string
  variantId: string
  productId: string
  name: string
  variantName: string
  image: ProductImage
  slug: string
  price: number
  quantity: number
  lineTotal: number
}

export interface Cart {
  id: string
  items: CartItem[]
  subtotal: number
  tax: number
  shipping: number
  total: number
  itemCount: number
}

// --- Order ---

export type OrderStatus =
  | "pending"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded"

export type PaymentStatus =
  | "pending"
  | "authorized"
  | "captured"
  | "failed"
  | "refunded"

export interface OrderLineItem {
  id: string
  productId: string
  variantId: string
  name: string
  variantName: string
  sku: string
  image: ProductImage
  price: number
  quantity: number
  total: number
}

export interface Order {
  id: string
  orderNumber: string
  userId?: string
  items: OrderLineItem[]
  status: OrderStatus
  paymentStatus: PaymentStatus
  subtotal: number
  tax: number
  shipping: number
  total: number
  currency: string
  shippingAddress: Address
  billingAddress?: Address
  customerEmail: string
  customerName: string
  createdAt: string
  updatedAt: string
}

// --- User ---

export type UserRole = "customer" | "admin"

export interface User {
  id: string
  email: string
  firstName: string
  lastName: string
  role: UserRole
  addresses: Address[]
  createdAt: string
  updatedAt: string
}

// --- Address ---

export type AddressType = "shipping" | "billing"

export interface Address {
  id: string
  type: AddressType
  firstName: string
  lastName: string
  line1: string
  line2?: string
  city: string
  state: string
  postalCode: string
  country: string
  phone?: string
  isDefault: boolean
}

// --- Payment ---

export type PaymentMethod = "card" | "bank_transfer" | "wallet" | "other"

export interface Payment {
  id: string
  orderId: string
  method: PaymentMethod
  status: PaymentStatus
  amount: number
  currency: string
  transactionId?: string
  metadata?: Record<string, string>
}

// --- Reviews ---

/**
 * What a storefront needs to draw stars: a mean and the number it is drawn
 * from. Both or neither - a mean with no count is social proof nobody can
 * check, and a count with no mean says nothing.
 *
 * Individual reviews are NOT modelled here. The starter does not store
 * reviews; `src/lib/reviews/` is the seam for the third-party service that
 * does, and that service's own types describe its review objects.
 */
export interface ReviewSummary {
  /**
   * Mean score on a 1-5 scale, because that is what `<StarRating />` draws.
   * A provider that scores out of 10 or 100 is normalized in the adapter,
   * not here - the storefront should never have to ask what scale it got.
   */
  rating: number
  /** How many reviews the mean is drawn from. Never 0: absent instead. */
  count: number
}

// ============================================================================
// Infrastructure Types
// ============================================================================

// --- API Response ---

export type ApiResponse<T> =
  | { data: T; error?: never }
  | { data?: never; error: ApiError }

export interface ApiError {
  code: string
  message: string
  field?: string
  details?: Record<string, string[]>
}

// --- Pagination ---

export interface PaginationParams {
  page: number
  limit: number
}

export interface PaginationMeta {
  total: number
  page: number
  limit: number
  totalPages: number
  hasNext: boolean
  hasPrev: boolean
}

export interface PaginatedResult<T> {
  items: T[]
  pagination: PaginationMeta
  /**
   * Set when the original query found nothing and a typo-corrected retry did,
   * so the page can say "no matches for X - showing results for Y". Absent on
   * an ordinary search.
   */
  correctedQuery?: string
}

// --- Filtering & Sorting ---

export type SortOrder = "asc" | "desc"

export interface SortOption {
  field: string
  order: SortOrder
}

export interface PriceRange {
  min?: number
  max?: number
}

export interface ProductFilters {
  category?: string
  /** Brand slug. Filtering here lets the backend do it; see getByBrand. */
  brand?: string
  priceRange?: PriceRange
  inStock?: boolean
  search?: string
  tags?: string[]
}

// --- Checkout Provider ---

export interface CheckoutSession {
  id: string
  url: string
  status: "open" | "complete" | "expired"
  orderId?: string
  metadata?: Record<string, string>
}

export interface WebhookResult {
  success: boolean
  orderId?: string
  error?: string
}

export interface CheckoutProvider {
  createSession(
    cart: Cart,
    customer?: {
      email: string
      shippingAddress?: Address
      /** Optional engine-specific cart id (e.g. Throttle cart UUID) to reuse. */
      throttleCartId?: string
      /** Storefront URLs the checkout session returns to (engine may require). */
      returnUrl?: string
      cancelUrl?: string
    }
  ): Promise<CheckoutSession>
  /**
   * Cancel/release an open checkout session when the buyer abandons payment,
   * so the attempt is cleaned up engine-side. Idempotent; a no-op for engines
   * with no server-side session.
   */
  cancelSession(sessionId: string): Promise<void>
  handleWebhook(
    payload: unknown,
    signature: string
  ): Promise<WebhookResult>
}

// --- Data Repository Interfaces ---

export interface ProductRepository {
  list(
    filters?: ProductFilters,
    sort?: SortOption,
    pagination?: PaginationParams
  ): Promise<PaginatedResult<Product>>
  /**
   * A product by slug, or null.
   *
   * MUST return only publicly visible products - `status === "active"`. A
   * draft or archived product has to read as "no such product" here, because
   * this is what the storefront's product page resolves through and pages
   * render on demand: anything this returns is a public URL.
   */
  getBySlug(slug: string): Promise<Product | null>
  /** By id. Used for internal lookups, so this one may return any status. */
  getById(id: string): Promise<Product | null>
  getFeatured(limit?: number): Promise<Product[]>
  getByCategory(
    categorySlug: string,
    pagination?: PaginationParams
  ): Promise<PaginatedResult<Product>>
  /**
   * One page of a brand's products.
   *
   * The brand listing used to fetch the whole catalog with a huge `limit` and
   * filter in the page, which meant every brand page view pulled the entire
   * product set - and silently truncated against a real API, which caps the
   * page size. Filtering belongs in the repository, where the backend can do
   * it.
   */
  getByBrand(
    brandSlug: string,
    pagination?: PaginationParams
  ): Promise<PaginatedResult<Product>>
  search(
    query: string,
    pagination?: PaginationParams
  ): Promise<PaginatedResult<Product>>
  /**
   * Every active product slug, for the sitemap and for `generateStaticParams`.
   *
   * **Enumeration is not pagination.** Asking `list()` for a huge `limit` is
   * what this replaces: a file-backed repository honours it, while a real API
   * caps the page size and returns page 1 with a `200`, so the sitemap quietly
   * holds a fraction of the catalog and nothing errors. An implementation must
   * walk every page (or use the backend's feed/cursor endpoint) rather than
   * assuming one request is enough.
   */
  listAllSlugs(): Promise<string[]>
  /**
   * Resolve a variant + its parent product by variant id. Used by the
   * server-side cart routes to price items authoritatively — never trust
   * the client for unitPrice.
   */
  findVariant(
    variantId: string
  ): Promise<{ product: Product; variant: ProductVariant } | null>
}

export interface CategoryRepository {
  list(): Promise<Category[]>
  getBySlug(slug: string): Promise<Category | null>
  getById(id: string): Promise<Category | null>
}

export interface OrderRepository {
  list(
    userId?: string,
    pagination?: PaginationParams
  ): Promise<PaginatedResult<Order>>
  getById(id: string): Promise<Order | null>
  create(order: Omit<Order, "id" | "createdAt" | "updatedAt">): Promise<Order>
  updateStatus(id: string, status: OrderStatus): Promise<Order>
}
