/**
 * Read a request body with a hard byte ceiling.
 *
 * `await request.text()` cannot do this: it materialises the whole body first
 * and only then can you measure it, so a caller sending 100 MB - or sending
 * it chunked, with no content-length to inspect - has already cost you the
 * memory by the time the check runs. This streams and stops at the limit.
 *
 * Bytes, not characters. `string.length` counts UTF-16 code units, so a body
 * of multi-byte characters measures smaller as a string than it is on the
 * wire.
 */
export const BODY_TOO_LARGE = Symbol("body-too-large")

export async function readBodyWithLimit(
  request: Request,
  maxBytes: number
): Promise<string | typeof BODY_TOO_LARGE> {
  // A declared length over the cap is a free early exit. A missing or
  // malformed one proves nothing, so it is ignored rather than trusted - the
  // streaming count below is what actually enforces the limit.
  const declared = Number(request.headers.get("content-length"))
  if (Number.isFinite(declared) && declared > maxBytes) return BODY_TOO_LARGE

  const body = request.body
  if (!body) return ""

  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        return BODY_TOO_LARGE
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const joined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    joined.set(chunk, offset)
    offset += chunk.byteLength
  }

  return new TextDecoder().decode(joined)
}
