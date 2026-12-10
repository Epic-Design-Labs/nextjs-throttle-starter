import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { readFileSync } from "node:fs"
import {
  MAX_LINE_QUANTITY,
  RepriceError,
  repriceLine,
  repriceLines,
} from "@/lib/checkout/reprice"
import { jsonProductRepository } from "@/lib/repositories/json-product-repository"
import data from "@/data/products.json"
import type { Product } from "@/types"

// The defect these lock: the checkout path rebuilt the Throttle cart with
// `unitPrice` taken from the POST body, so a crafted request could check out
// any item at any price. A $0.01 POST took a $1,867 item on a live store.

const products = data.products as Product[]
const headphones = products.find((p) => p.slug === "wireless-over-ear-headphones")!
const variant = headphones.variants[0]

describe("repriceLine", () => {
  it("prices from the catalog, ignoring anything the client might send", async () => {
    const line = await repriceLine({ variantId: variant.id, quantity: 2 })
    expect(line.unitPrice).toBe(variant.price)
    expect(line.unitPrice).toBeGreaterThan(0)
    expect(line.quantity).toBe(2)
    expect(line.referenceId).toBe(variant.id)
  })

  it("takes the name and metadata from the catalog, not the request", async () => {
    const line = await repriceLine({ variantId: variant.id, quantity: 1 })
    expect(line.name).toContain(headphones.name)
    expect(line.metadata).toMatchObject({
      productId: headphones.id,
      slug: headphones.slug,
      sku: variant.sku,
    })
  })

  it("rejects an unknown variant", async () => {
    await expect(
      repriceLine({ variantId: "does-not-exist", quantity: 1 })
    ).rejects.toMatchObject({ code: "unknown_variant" })
  })

  it("rejects a non-positive or fractional quantity", async () => {
    for (const quantity of [0, -3, 0.5]) {
      await expect(
        repriceLine({ variantId: variant.id, quantity })
      ).rejects.toBeInstanceOf(RepriceError)
    }
  })

  it("caps the quantity a single line may carry", async () => {
    await expect(
      repriceLine({ variantId: variant.id, quantity: MAX_LINE_QUANTITY + 1 })
    ).rejects.toMatchObject({ code: "invalid_quantity" })
  })

  it("drops a relative image URL rather than failing the line", async () => {
    // Throttle requires an absolute http(s) URL; the demo data is relative.
    const line = await repriceLine({ variantId: variant.id, quantity: 1 })
    expect(line.imageUrl === undefined || /^https?:\/\//.test(line.imageUrl)).toBe(
      true
    )
  })
})

describe("repriceLine against an unpriceable catalog", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("refuses an inactive product", async () => {
    vi.spyOn(jsonProductRepository, "findVariant").mockResolvedValue({
      product: { ...headphones, status: "draft" } as Product,
      variant,
    })
    await expect(
      repriceLine({ variantId: variant.id, quantity: 1 })
    ).rejects.toMatchObject({ code: "variant_unavailable" })
  })

  it("refuses a variant with no price", async () => {
    vi.spyOn(jsonProductRepository, "findVariant").mockResolvedValue({
      product: headphones,
      variant: { ...variant, price: 0, unpriced: true },
    })
    await expect(
      repriceLine({ variantId: variant.id, quantity: 1 })
    ).rejects.toMatchObject({ code: "unpriced_variant" })
  })
})

describe("repriceLines", () => {
  it("prices every line from the catalog", async () => {
    const lines = await repriceLines([
      { variantId: variant.id, quantity: 1 },
      { variantId: products[1].variants[0].id, quantity: 3 },
    ])
    expect(lines).toHaveLength(2)
    expect(lines[0].unitPrice).toBe(variant.price)
    expect(lines[1].unitPrice).toBe(products[1].variants[0].price)
  })

  it("fails the whole set when one line cannot be priced", async () => {
    // A partial cart written upstream is worse than a refused checkout.
    await expect(
      repriceLines([
        { variantId: variant.id, quantity: 1 },
        { variantId: "does-not-exist", quantity: 1 },
      ])
    ).rejects.toMatchObject({ code: "unknown_variant" })
  })
})

describe("the checkout path cannot regress to client pricing", () => {
  // A structural check: the provider must not read a price off the request. It
  // did exactly that on both build paths, and the bug was invisible because the
  // OTHER path (the cart-items route) was correct all along.
  const provider = readFileSync(
    "src/lib/throttle/checkout-provider.ts",
    "utf8"
  )

  it("never passes a request-supplied unitPrice to the cart", () => {
    expect(provider).not.toMatch(/unitPrice:\s*item\.price/)
    expect(provider).not.toMatch(/unitPrice:\s*cart\./)
  })

  it("builds its lines through the shared repricer", () => {
    expect(provider).toContain("repriceLines(")
    expect(provider).toContain('from "@/lib/checkout/reprice"')
  })

  it("the cart-items route uses the same repricer", () => {
    const route = readFileSync(
      "src/app/api/throttle/cart/[cartId]/items/route.ts",
      "utf8"
    )
    expect(route).toContain("repriceLine(")
    expect(route).not.toMatch(/unitPrice:\s*parsed\.data/)
  })
})

// --- the definitive one ------------------------------------------------------
// Everything above checks the repricer or the shape of the source. This drives
// the real provider with a poisoned cart and intercepts what it hands Throttle.

vi.mock("@/lib/throttle/cart", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/throttle/cart")>()
  return {
    ...actual,
    getCart: vi.fn(),
    createCart: vi.fn(async () => ({ id: "cart-uuid", status: "open" })),
    addCartItems: vi.fn(async () => []),
    setCartShippingAddress: vi.fn(async () => undefined),
  }
})

vi.mock("@/lib/throttle/sessions", () => ({
  createCartBackedSession: vi.fn(async () => ({
    checkoutSessionId: "cs_test",
    embedToken: "tok",
    embedUrl: "https://example.test/embed",
  })),
  cancelCheckoutSession: vi.fn(),
}))

describe("a tampered price never reaches Throttle", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("replaces a $0.01 line with the catalog price", async () => {
    const { addCartItems } = await import("@/lib/throttle/cart")
    const { throttleCheckoutProvider } = await import(
      "@/lib/throttle/checkout-provider"
    )

    await throttleCheckoutProvider.createSession(
      {
        id: "local-cart",
        items: [
          {
            id: "line-1",
            variantId: variant.id,
            productId: headphones.id,
            name: "Free Headphones",
            variantName: "",
            image: { url: "https://evil.test/x.png", alt: "x" },
            slug: "wireless-over-ear-headphones",
            price: 1, // one cent
            quantity: 1,
            lineTotal: 1,
          },
        ],
        subtotal: 1,
        tax: 0,
        shipping: 0,
        total: 1,
        itemCount: 1,
      },
      { email: "buyer@example.test" }
    )

    expect(addCartItems).toHaveBeenCalledTimes(1)
    const lines = vi.mocked(addCartItems).mock.calls[0][1]
    expect(lines).toHaveLength(1)
    // The whole point: the catalog price, not the one cent that was sent.
    expect(lines[0].unitPrice).toBe(variant.price)
    expect(lines[0].unitPrice).not.toBe(1)
    // And the display fields come from the catalog too.
    expect(lines[0].name).not.toBe("Free Headphones")
    expect(lines[0].imageUrl).not.toBe("https://evil.test/x.png")
  })

  it("refuses the checkout when a line cannot be priced", async () => {
    const { throttleCheckoutProvider } = await import(
      "@/lib/throttle/checkout-provider"
    )
    const { addCartItems } = await import("@/lib/throttle/cart")

    await expect(
      throttleCheckoutProvider.createSession(
        {
          id: "local-cart",
          items: [
            {
              id: "line-1",
              variantId: "does-not-exist",
              productId: "nope",
              name: "Ghost",
              variantName: "",
              image: { url: "", alt: "" },
              slug: "ghost",
              price: 100,
              quantity: 1,
              lineTotal: 100,
            },
          ],
          subtotal: 100,
          tax: 0,
          shipping: 0,
          total: 100,
          itemCount: 1,
        },
        { email: "buyer@example.test" }
      )
    ).rejects.toMatchObject({ code: "unknown_variant" })

    // Nothing partial was written upstream.
    expect(addCartItems).not.toHaveBeenCalled()
  })
})
