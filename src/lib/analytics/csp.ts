import type { CspDirectives } from "@/lib/csp-types"
import { createProviderFromEnv } from "./index"

/**
 * CSP for the configured analytics provider, contributed only when one is
 * set.
 *
 * The provider's script is blocked without this, and the failure is quiet:
 * no tag, a console violation nobody reads, and a dashboard that stays empty
 * while everyone assumes the traffic is real.
 *
 * Unset contributes nothing, which is the connector contract - a module that
 * is switched off must not widen the policy. The origins come from the
 * provider itself, so adding a provider cannot forget to add its hosts.
 */
export function analyticsCsp(
  env?: Record<string, string | undefined>
): CspDirectives {
  const provider = env ? createProviderFromEnv(env) : createProviderFromEnv()
  if (!provider) return {}

  return {
    "script-src": provider.origins,
    "connect-src": provider.origins,
    "img-src": provider.origins,
  }
}
