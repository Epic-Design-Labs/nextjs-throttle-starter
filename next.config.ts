import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { redirects as redirectRules } from "./src/lib/redirects";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Pin Turbopack's project root. Do NOT use `__dirname` here.
  //
  // Next transpiles next.config.ts before evaluating it, and in that context
  // `__dirname` resolves to the project's PARENT. Turbopack then resolves every
  // bare specifier from there, so `tailwindcss` becomes unresolvable from
  // postcss.config.mjs — and Turbopack respawns a PostCSS worker per failed
  // transform, unbounded. On one client build that reached 764 node processes
  // (~42 GB) and hard-crashed the host twice. The symptom (hundreds of node
  // processes) points nowhere near the cause, which is why this comment exists.
  //
  // Leaving it unset is not safe either: Next infers the root by walking up for
  // a lockfile, so a stray package-lock.json anywhere above the project — even
  // at the drive root — silently wins, and `next build` only says it "inferred
  // your workspace root, but it may not be correct".
  //
  // `process.cwd()` is right because every Next CLI entry point runs from the
  // directory holding this config — that is how it was found at all. Docs:
  // node_modules/next/dist/docs/01-app/03-api-reference/05-config/
  // 01-next-config-js/turbopack.md#root-directory
  turbopack: {
    root: process.cwd(),
  },

  images: {
    // Add remote image domains here when using real product images
    // remotePatterns: [
    //   { protocol: "https", hostname: "cdn.example.com" },
    // ],
  },

  // Ceiling for a single static page's generation, in seconds (default 60).
  // A live catalog behind a PIM/API is slower than the local JSON demo data,
  // and a page that trips the default aborts the whole build.
  staticPageGenerationTimeout: 120,

  // SSG concurrency throttle. A mass `generateStaticParams` over a large
  // catalog can saturate the upstream PIM/API at build time — timeouts, failed
  // builds, and React #419/#441 on the pages that did render. Next's default is
  // 8 pages per worker; drop it (3 is a sane starting point) when you point the
  // repositories at a real API, and tune per project. Left commented because
  // the demo repositories read local files, where throttling only slows builds.
  // See node_modules/next/dist/docs/01-app/03-api-reference/05-config/
  // 01-next-config-js/staticGeneration.md — these options are experimental.
  //
  // Enabled rather than commented out: a commented-out config line is not a
  // shipped default, and every project so far has had to rediscover this one.
  // 3 is the conservative starting point for a live catalog; raise it toward
  // Next's default of 8 if your backend is comfortable, and lower it if builds
  // start timing out.
  experimental: {
    staticGenerationMaxConcurrency: 3,
    // Retry a page that failed to prerender rather than failing the build on
    // one bad response. The build is where waiting is cheap; see the budget
    // split in src/lib/http/fetch-with-retry.ts.
    staticGenerationRetryCount: 2,
  },

  // Redirects are defined in src/lib/redirects.ts — edit there.
  async redirects() {
    return redirectRules;
  },
};

export default withNextIntl(nextConfig);
