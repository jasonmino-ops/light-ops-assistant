import type { NextRequest } from 'next/server'

export async function boundedJSON(req: NextRequest) {
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json') return null
  const reader = req.body?.getReader()
  if (!reader) return null
  const buffers: Uint8Array[] = []
  let bytes = 0
  for (;;) {
    const part = await reader.read()
    if (part.done) break
    bytes += part.value.byteLength
    if (bytes > 1_050_000) {
      await reader.cancel()
      return null
    }
    buffers.push(part.value)
  }
  try { return JSON.parse(Buffer.concat(buffers).toString('utf8')) } catch { return null }
}
