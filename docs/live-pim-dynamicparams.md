# Live-PIM catalogs: `dynamicParams` and the soft-404 trap

**TL;DR** — the starter ships `dynamicParams = true` with the safe recipe already
applied: existence is verified in `generateMetadata`, and there is no route-level
`loading.tsx`. Unknown URLs return a real **404**. If you add a `loading.tsx` back
to `src/app/(store)/[slug]/`, you undo it, and every typo'd URL becomes an
indexable **HTTP 200** with an empty product page.

> **This changed.** The starter used to ship `dynamicParams = false` and prerender
> every product. That does not scale - the catalog is the part that grows - so
> taxonomy is prerendered and products render on demand. The rest of this
> document is why the flip is dangerous and what makes it safe.

## Why the flip is needed

With `dynamicParams = false`, only the slugs returned by `generateStaticParams()`
exist; anything else 404s at request time. That is safe, and it means every
product must be prerendered - a build that walks the whole catalog, gets slower
every month, and fails outright when the backend has a bad minute. It also means
a product added after the last deploy 404s until the next build. So:

```ts
export const dynamicParams = true
```

…which lets an un-prerendered slug render on demand.

## The trap

`dynamicParams = true` plus a **route-level `loading.tsx`** produces soft-404s.
The sequence:

1. A request arrives for `/does-not-exist`.
2. Next matches the dynamic route and, because a `loading.tsx` exists, commits
   the response — **status 200, headers flushed** — and streams the skeleton.
3. Your resolver then fails to find the product and calls `notFound()`.
4. The 404 page content swaps in, but the status code is already 200.

Crawlers index the shell. Google reports soft-404s, and every typo'd URL becomes
an indexable empty page.

## The safe recipe

1. **Verify existence before streaming.** Resolve the slug in
   `generateMetadata()` (which runs before the response commits) and call
   `notFound()` there when the resolver returns null. Share one cached resolver
   between `generateMetadata` and the page — wrap it in React's `cache()` so the
   lookup happens once per request.

   ```ts
   const resolve = cache(async (slug: string) => productRepository.getBySlug(slug))

   export async function generateMetadata({ params }): Promise<Metadata> {
     const { slug } = await params
     const product = await resolve(slug)
     if (!product) notFound()          // real 404, before anything streams
     return { title: product.name }
   }
   ```

2. **No route-level `loading.tsx`.** `src/app/(store)/[slug]/loading.tsx` has
   been deleted, and must stay deleted. Per-branch `<Suspense>` boundaries
   inside the page still give valid pages a streaming skeleton — you lose
   nothing except the premature 200. The same applies to
   `[slug]/page/[n]`, which is covered by the parent segment's loading file.

3. **Keep the slow parts in Suspense.** Existence is cheap (one lookup);
   reviews, recommendations and inventory can stream behind their own
   boundaries.

## Verifying

```bash
curl -sI https://<preview-url>/definitely-not-a-real-slug | head -1
```

Must print `HTTP/2 404`. Do this on a **preview deploy**, not `next dev` — dev
and prod differ in when the response commits. Re-check after any change to
`loading.tsx`, `generateMetadata`, or the resolver.

## Trade-off

Verifying before streaming costs one blocking lookup on TTFB for every dynamic
page. That is the price of correct status codes; cache the resolver (React
`cache()` per request, plus a tagged Data Cache entry revalidated by PIM
webhooks) so it is a cache read in the common case.
