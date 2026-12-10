import { describe, it, expect, vi, afterEach } from "vitest"
import { showDrafts, isDraft } from "@/lib/content/visibility"

afterEach(() => vi.unstubAllEnvs())

describe("showDrafts", () => {
  it("shows drafts in development, so writing one is not a guessing game", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("CONTENT_SHOW_DRAFTS", "")
    expect(showDrafts()).toBe(true)
  })

  it("hides drafts in a production build", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("CONTENT_SHOW_DRAFTS", "")
    expect(showDrafts()).toBe(false)
  })

  it.each(["1", "true"])(
    "CONTENT_SHOW_DRAFTS=%s previews drafts in production",
    (flag) => {
      vi.stubEnv("NODE_ENV", "production")
      vi.stubEnv("CONTENT_SHOW_DRAFTS", flag)
      expect(showDrafts()).toBe(true)
    }
  )

  it.each(["0", "false"])(
    "CONTENT_SHOW_DRAFTS=%s hides drafts in development, for a staging build",
    (flag) => {
      vi.stubEnv("NODE_ENV", "development")
      vi.stubEnv("CONTENT_SHOW_DRAFTS", flag)
      expect(showDrafts()).toBe(false)
    }
  )

  it("ignores a value it does not understand rather than guessing", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("CONTENT_SHOW_DRAFTS", "yes-please")
    expect(showDrafts()).toBe(false)
  })
})

describe("isDraft", () => {
  it("is true for a boolean true", () => {
    expect(isDraft({ draft: true })).toBe(true)
  })

  it("is true for a quoted true, which YAML makes easy to write by accident", () => {
    // Reading this as "published" would leak an unfinished page. The
    // ambiguous case has to fail towards hiding.
    expect(isDraft({ draft: "true" })).toBe(true)
  })

  it.each([
    ["missing", {}],
    ["false", { draft: false }],
    ["null", { draft: null }],
  ])("is false when draft is %s", (_label, data) => {
    expect(isDraft(data as Record<string, unknown>)).toBe(false)
  })
})
