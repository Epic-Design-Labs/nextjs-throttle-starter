import { describe, it, expect } from "vitest"
import { GET } from "@/app/api/products/by-ids/route"
import { NextRequest } from "next/server"
import data from "@/data/products.json"
import type { Product } from "@/types"

const products = data.products as Product[]
const idOf = (slug: string) => products.find((p) => p.slug === slug)!.id

const DRAFT = idOf("unreleased-studio-monitor")
const ARCHIVED = idOf("discontinued-desk-mat")
const ACTIVE = idOf("organic-cotton-tshirt")
const UNPRICED = idOf("made-to-order-shelving")

async function get(ids: string) {
  const res = await GET(
    new NextRequest(`http://localhost/api/products/by-ids?ids=${ids}`)
  )
  return { status: res.status, body: await res.json() }
}

describe("GET /api/products/by-ids", () => {
  it("returns an active product", async () => {
    const { status, body } = await get(ACTIVE)
    expect(status).toBe(200)
    expect(body.items.map((p: Product) => p.id)).toEqual([ACTIVE])
  })

  it("omits a draft product", async () => {
    const { body } = await get(DRAFT)
    expect(body.items).toEqual([])
  })

  it("omits an archived product", async () => {
    const { body } = await get(ARCHIVED)
    expect(body.items).toEqual([])
  })

  it("returns only the visible ones from a mixed request", async () => {
    // The shape that matters: someone wishlisted a product, it was then
    // unpublished, and the page asks for all of them together.
    const { body } = await get([ACTIVE, DRAFT, ARCHIVED, UNPRICED].join(","))
    const ids = body.items.map((p: Product) => p.id)
    expect(ids).toContain(ACTIVE)
    expect(ids).toContain(UNPRICED)
    expect(ids).not.toContain(DRAFT)
    expect(ids).not.toContain(ARCHIVED)
  })

  it("returns an empty list for no ids", async () => {
    const { status, body } = await get("")
    expect(status).toBe(200)
    expect(body.items).toEqual([])
  })

  it("ignores ids that do not exist", async () => {
    const { body } = await get("prod-does-not-exist")
    expect(body.items).toEqual([])
  })

  it("refuses more ids than the cap, so it is not an enumeration tool", async () => {
    const tooMany = Array.from({ length: 101 }, (_, i) => `prod-${i}`).join(",")
    const { status } = await get(tooMany)
    expect(status).toBe(400)
  })

  it("accepts exactly the cap", async () => {
    const atCap = Array.from({ length: 100 }, (_, i) => `prod-${i}`).join(",")
    const { status } = await get(atCap)
    expect(status).toBe(200)
  })

  it("does not let the response be cached", async () => {
    const res = await GET(
      new NextRequest(`http://localhost/api/products/by-ids?ids=${ACTIVE}`)
    )
    expect(res.headers.get("cache-control")).toContain("no-store")
  })
})

/** An actual import of the catalog JSON, not a mention of it in a comment. */
const CATALOG_IMPORT = /^\s*import\s[^\n]*["'][^"'\n]*data\/products\.json["']/m

describe("the wishlist page does not import the catalog", () => {
  it("has no products.json import", async () => {
    const { readFile } = await import("node:fs/promises")
    const source = await readFile("src/app/[locale]/(store)/wishlist/page.tsx", "utf8")

    // The whole catalog, draft rows included, used to ship to the browser
    // because of this one import in a client component. Match an import
    // statement, not the string anywhere - the file names the old path in a
    // comment explaining why it must not come back.
    expect(source).toContain('"use client"')
    expect(source).not.toMatch(CATALOG_IMPORT)
  })

  it("is the only client component that could have done it", async () => {
    const { readdir, readFile } = await import("node:fs/promises")

    async function walk(dir: string): Promise<string[]> {
      const entries = await readdir(dir, { withFileTypes: true })
      const files = await Promise.all(
        entries.map(async (e) => {
          const full = `${dir}/${e.name}`
          if (e.isDirectory()) return walk(full)
          return full.endsWith(".tsx") || full.endsWith(".ts") ? [full] : []
        })
      )
      return files.flat()
    }

    const offenders: string[] = []
    for (const file of await walk("src")) {
      const source = await readFile(file, "utf8")
      if (
        CATALOG_IMPORT.test(source) &&
        source.trimStart().startsWith('"use client"')
      ) {
        offenders.push(file)
      }
    }

    expect(offenders).toEqual([])
  })
})
