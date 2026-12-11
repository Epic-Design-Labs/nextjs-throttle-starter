import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"

/**
 * Source with comments stripped.
 *
 * Both files explain in prose what they used to do wrong, and those comments
 * name the very strings these tests forbid. Asserting on raw source makes the
 * explanation itself the failure.
 */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
}

const footer = code("src/components/layout/footer.tsx")
const newsletter = code("src/components/layout/newsletter-form.tsx")

describe("the footer does not ship dead links", () => {
  it('has no href="#" anywhere', () => {
    // Five of these shipped on every page: present, clickable, going nowhere,
    // while siteConfig.social sat there already holding the right shape.
    expect(footer).not.toContain('href="#"')
  })

  it("builds its social links from siteConfig.social", () => {
    expect(footer).toContain("siteConfig.social")
    expect(footer).toContain("SOCIAL_ACCOUNTS")
  })

  it("drops an account with no URL configured", () => {
    expect(footer).toContain('siteConfig.social[key].trim() !== ""')
  })

  it("omits the whole row when nothing is configured", () => {
    expect(footer).toContain("socialLinks.length > 0")
  })

  it("opens external profiles safely", () => {
    expect(footer).toContain('rel="noopener noreferrer"')
  })
})

describe("the newsletter form reports what actually happened", () => {
  it("posts to the API instead of faking a delay", () => {
    expect(newsletter).toContain('fetch("/api/newsletter"')
    expect(newsletter).not.toContain("setTimeout")
  })

  it("only celebrates on a successful response", () => {
    // The old version called toast.success unconditionally after 500ms.
    const successIndex = newsletter.indexOf("toast.success")
    const okIndex = newsletter.indexOf("if (response.ok)")
    expect(okIndex).toBeGreaterThan(-1)
    expect(successIndex).toBeGreaterThan(okIndex)
  })

  it("surfaces an error toast", () => {
    expect(newsletter).toContain("toast.error")
  })

  it("carries a honeypot the server checks", () => {
    expect(newsletter).toContain('name="company"')
    expect(newsletter).toContain("tabIndex={-1}")
    const route = code("src/app/api/newsletter/route.ts")
    expect(route).toContain("company")
  })
})
