/**
 * One CSP fragment: directive name to the sources it adds.
 *
 * Shared so an optional module can export its own fragment without importing
 * the proxy - the connector contract in `src/proxy.ts` asks modules to do
 * exactly that, and this type used to live inside the proxy, which made the
 * contract impossible to honour.
 */
export type CspDirectives = Record<string, string[]>
