import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderTokens, unknownTokens } from "@/lib/content/tokens"
import { loadCollection } from "@/lib/content/markdown"

beforeEach(() => vi.resetModules())
afterEach(() => vi.unstubAllEnvs())

async function policyRepo() {
  const mod = await import("@/lib/repositories/markdown-policy-repository")
  return mod.markdownPolicyRepository
}

describe("the policies that ship with the starter", () => {
  it("are all drafts", async () => {
    // Their text has invented shipping rates and a privacy policy no lawyer
    // has read. A fork that launched untouched would publish all of it as
    // its own terms. Publishing has to be a deliberate act.
    const all = await (await policyRepo()).listIncludingDrafts()
    expect(all.length).toBeGreaterThan(0)
    for (const policy of all) {
      expect(policy.draft, `${policy.slug} must ship as a draft`).toBe(true)
    }
  })

  it("say plainly that they are placeholders", async () => {
    const all = await (await policyRepo()).listIncludingDrafts()
    for (const policy of all) {
      expect(policy.body.toLowerCase()).toContain("placeholder")
    }
  })

  it("cover the four the footer used to hardcode", async () => {
    const slugs = (await (await policyRepo()).listIncludingDrafts()).map(
      (p) => p.slug
    )
    expect(slugs.sort()).toEqual(["privacy", "returns", "shipping", "terms"])
  })

  it("use only tokens that exist", async () => {
    // A typo'd token renders literally rather than vanishing, but it should
    // not get as far as a reader.
    for (const doc of await loadCollection("policies")) {
      expect(unknownTokens(doc.body), `${doc.slug}`).toEqual([])
    }
  })
})

describe("draft visibility, end to end", () => {
  it("hides every policy in a production build", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("CONTENT_SHOW_DRAFTS", "")
    expect(await (await policyRepo()).list()).toEqual([])
  })

  it("404s a draft policy by slug in production", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("CONTENT_SHOW_DRAFTS", "")
    expect(await (await policyRepo()).getBySlug("privacy")).toBeNull()
  })

  it("shows them in development so they can be written", async () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("CONTENT_SHOW_DRAFTS", "")
    const visible = await (await policyRepo()).list()
    expect(visible.length).toBe(4)
    expect(visible.every((p) => p.draft)).toBe(true)
  })

  it("can be previewed in a production build with the flag", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("CONTENT_SHOW_DRAFTS", "1")
    expect((await (await policyRepo()).list()).length).toBe(4)
  })

  it("orders them by the frontmatter order field", async () => {
    vi.stubEnv("NODE_ENV", "development")
    const slugs = (await (await policyRepo()).list()).map((p) => p.slug)
    expect(slugs).toEqual(["shipping", "returns", "privacy", "terms"])
  })
})

describe("token substitution", () => {
  const tokens = { freeShippingThreshold: "$75.00", storeName: "Test Store" }

  it("replaces a known token", () => {
    expect(renderTokens("over {{freeShippingThreshold}} ships free", tokens)).toBe(
      "over $75.00 ships free"
    )
  })

  it("tolerates whitespace inside the braces", () => {
    expect(renderTokens("{{ storeName }}", tokens)).toBe("Test Store")
  })

  it("leaves an unknown token visible rather than deleting the text", () => {
    // Replacing it with "" would quietly drop a clause from a policy. A
    // visible {{typo}} is the failure someone actually fixes.
    expect(renderTokens("ships in {{nosuchtoken}} days", tokens)).toBe(
      "ships in {{nosuchtoken}} days"
    )
  })

  it("reports unknown tokens", () => {
    expect(unknownTokens("{{storeName}} and {{nope}} and {{alsoNope}}", tokens)).toEqual(
      ["nope", "alsoNope"]
    )
  })

  it("is not a template language", () => {
    const hostile = "{{constructor}} {{__proto__}} {{process.env.SECRET}}"
    const out = renderTokens(hostile, tokens)
    expect(out).toContain("{{constructor}}")
    expect(out).toContain("{{__proto__}}")
    expect(out).toContain("{{process.env.SECRET}}")
  })

  it("replaces every occurrence, not just the first", () => {
    expect(renderTokens("{{storeName}} x {{storeName}}", tokens)).toBe(
      "Test Store x Test Store"
    )
  })
})

describe("the About page is content, not code", () => {
  it("exists as markdown", async () => {
    const pages = await loadCollection("pages")
    const about = pages.find((p) => p.slug === "about")
    expect(about).toBeDefined()
    expect(about!.body).toContain("What's Included")
  })

  it("has no hardcoded studio URL left in the components", async () => {
    const { readFile } = await import("node:fs/promises")
    for (const file of [
      "src/app/[locale]/(store)/about/page.tsx",
      "src/app/[locale]/(store)/page.tsx",
      "src/components/layout/footer.tsx",
    ]) {
      const source = await readFile(file, "utf8")
      // Match a real link, not the comment that explains why it was removed.
      expect(source, file).not.toMatch(/href=["']https:\/\/epicdesignlabs/)
    }
  })
})
