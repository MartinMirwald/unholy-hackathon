// Optional Langfuse tracing for every model call. Active only when LANGFUSE_PUBLIC_KEY and
// LANGFUSE_SECRET_KEY are set; uses the public ingestion API, so no extra dependency.
// Failures are logged and never break the request.
import { randomUUID } from 'node:crypto'

const publicKey = process.env.LANGFUSE_PUBLIC_KEY
const secretKey = process.env.LANGFUSE_SECRET_KEY
const host = (process.env.LANGFUSE_HOST || 'https://cloud.langfuse.com').replace(/\/$/, '')
export const tracing = Boolean(publicKey && secretKey)

// Keep photos visible in the trace (that is the point for the blurry-photo story) but cap the size.
const MAX_IMAGE_CHARS = 1_500_000
function slim(value) {
  if (typeof value === 'string') return value.startsWith('data:image/') && value.length > MAX_IMAGE_CHARS ? '[image omitted: too large]' : value
  if (Array.isArray(value)) return value.map(slim)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, slim(v)]))
  return value
}

/**
 * Record one model call as a trace with a single generation.
 * name: e.g. 'visit_photo'; metadata: anything that helps filter (expected slot, case id).
 */
export async function traceGeneration({ name, model, input, output, error, startTime, endTime = new Date(), usage, metadata }) {
  if (!tracing) return
  const traceId = randomUUID()
  const now = new Date().toISOString()
  const batch = [
    // One Langfuse session per site visit, so the photo and transcript steps of a visit read as one story.
    { id: randomUUID(), type: 'trace-create', timestamp: now, body: { id: traceId, name, metadata, sessionId: metadata?.visit, tags: ['site-visit-copilot', 'step:' + name] } },
    { id: randomUUID(), type: 'generation-create', timestamp: now, body: {
      id: randomUUID(), traceId, name, model,
      input: slim(input), output: output ?? null, metadata,
      startTime: startTime.toISOString(), endTime: endTime.toISOString(),
      level: error ? 'ERROR' : 'DEFAULT', statusMessage: error ? String(error.message || error) : undefined,
      usage: usage ? { input: usage.input_tokens, output: usage.output_tokens, total: usage.total_tokens, unit: 'TOKENS' } : undefined,
    } },
  ]
  try {
    const response = await fetch(host + '/api/public/ingestion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(publicKey + ':' + secretKey).toString('base64') },
      body: JSON.stringify({ batch }),
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok && response.status !== 207) console.warn('Langfuse rejected the trace: HTTP ' + response.status)
  } catch (failure) {
    console.warn('Langfuse trace not sent: ' + failure.message)
  }
}
