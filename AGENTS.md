<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Working in this repo

- **The block above is managed by Next.js.** On Next 16.3+, `next dev` upserts
  `AGENTS.md` and `CLAUDE.md` in place when it detects an AI coding agent
  (`node_modules/next/dist/docs/01-app/02-guides/ai-agents.md`). Content outside
  the markers is preserved. If `git status` shows one of these files dirty after
  a dev run, commit or revert it deliberately — don't sweep it into an unrelated
  commit.
- **Node 22+ is required** (`.nvmrc`, `engines`). Vitest fails on Node 20 with a
  `ERR_REQUIRE_ESM` startup error from `vite/dist/node/index.js`, which looks
  like a broken test suite rather than a wrong runtime. Check `node -v` first.
- **`npm run dev` is wrapped** by a watchdog - `scripts/dev.mjs` dispatches to
  `dev-watchdog.sh` (POSIX) or `dev-watchdog.ps1` (Windows). It guards a Next 16
  hazard that has crashed hosts. `npm run dev:unguarded` is the bare `next dev`.
  Before raising a limit or bypassing it, read
  `docs/dev-server-memory-leak.md`: runaway `node` processes have two different
  causes there, and only one of them is a memory problem.
- **Never cache an outage.** No repository read on a page-render path may
  turn a backend error into "not found" or an empty list. ISR caches whatever
  a render returns, so a swallowed error is served as truth until the next
  revalidation, and nothing logs it. Let it throw. `.catch(() => [])` on a
  page is the shape to look for; it reads like graceful degradation and is the
  opposite. (Guards that are genuinely optional - a best-effort write after
  the response, say - are fine.)
- **Enumeration is not pagination.** Use `listAllSlugs()` for "every product".
  Asking `list()` for a huge `limit` works against the demo JSON and silently
  truncates against a real API, which caps the page size and returns page 1
  with a 200.
- **Taxonomy is prerendered; products render on demand.** `[slug]` ships
  `dynamicParams = true`, so do NOT add a `loading.tsx` to
  `src/app/(store)/[slug]/` - it commits a 200 before the resolver can call
  `notFound()`, turning every unknown URL into a soft-404. Existence is checked
  in `generateMetadata`, which runs before the response commits. See
  `docs/live-pim-dynamicparams.md`.
- **The adapter template is where visibility bugs live.** The demo repository
  filters on status; a real API does not. Every visibility bug this repo has
  shipped sat in that gap and could not fail a test against the demo data. So
  `tests/unit/adapter-visibility.test.ts` drives the template against a stub
  backend that returns drafts, archived rows and unpriced items. Test a change
  to catalog visibility there, not only against the demo JSON - and note the
  stub's shape is the API's (`priceFinal`, `status`), not the storefront's.
- **Security headers and CSP live in `src/proxy.ts`** — Next 16's replacement
  for `middleware.ts`. The CSP is composed: a base policy, a preview-only
  fragment, and a `connectorCsp` array that optional modules register into.
- **The starter backlog is kept outside this repo.** Findings distilled from
  client builds live in the team's internal notes, not in `docs/` - this
  repository is public, so nothing here may name a client, their domain, their
  tax or shipping configuration, their vendors, or an incident on their site.
  Ask for the current backlog before designing something new.
