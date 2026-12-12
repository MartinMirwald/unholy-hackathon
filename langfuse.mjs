// Optional Langfuse observability, built on the official SDK (@langfuse/tracing, @langfuse/otel,
// @langfuse/client) and OpenTelemetry. Nothing is initialised unless LANGFUSE_PUBLIC_KEY and
// LANGFUSE_SECRET_KEY are set: without them the tracing helpers run their callbacks on no-op spans,
// scores are dropped, and the app, tests and `npm run evaluate` behave exactly as before.
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import { LangfuseSpanProcessor } from '@langfuse/otel'
import { LangfuseClient } from '@langfuse/client'
import { getActiveTraceId, propagateAttributes, startActiveObservation } from '@langfuse/tracing'

let provider = null
let processor = null
let client = null

let redact = false

export const tracingEnabled = () => Boolean(client)
/** True when LANGFUSE_REDACT=1: photos, transcript text and meter readings stay out of Langfuse. */
export const redacting = () => redact

// Keys whose values carry customer content. Their values are replaced when redaction is on.
const sensitiveKeys = new Set(['text', 'transcript', 'lastLine', 'meterReading', 'segments', 'instructions'])
export function redactValue(value, key) {
  if (typeof value === 'string') {
    if (value.startsWith('data:')) return '[photo redacted]'
    return sensitiveKeys.has(key) ? '[redacted]' : value
  }
  if (sensitiveKeys.has(key) && value != null) return '[redacted]'
  if (Array.isArray(value)) return value.map(item => redactValue(item, key))
  if (value && typeof value === 'object') {
    // Chat messages: the user turn holds the transcript or photo; the developer prompt is ours.
    if (value.role === 'user' && 'content' in value) return { ...value, content: '[redacted]' }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactValue(v, k)]))
  }
  return value
}
export const langfuse = () => client

/** Call once, after .env is loaded. Returns true when traces will be exported. */
export function initTracing() {
  if (client) return true
  const { LANGFUSE_PUBLIC_KEY: publicKey, LANGFUSE_SECRET_KEY: secretKey } = process.env
  if (!publicKey || !secretKey) return false
  // LANGFUSE_HOST was the variable name before the SDK switch; keep it working.
  process.env.LANGFUSE_BASE_URL ||= process.env.LANGFUSE_HOST || 'https://cloud.langfuse.com'
  process.env.LANGFUSE_TRACING_ENVIRONMENT ||= process.env.NODE_ENV === 'production' ? 'production' : 'development'
  redact = process.env.LANGFUSE_REDACT === '1'
  processor = new LangfuseSpanProcessor(redact ? { mask: ({ data }) => redactValue(data) } : {})
  provider = new NodeTracerProvider({ spanProcessors: [processor] })
  provider.register()
  client = new LangfuseClient()
  return true
}

export async function flushTracing() {
  if (!client) return
  await Promise.allSettled([processor.forceFlush(), client.flush()])
}

export async function shutdownTracing() {
  if (!client) return
  await Promise.allSettled([provider.shutdown(), client.shutdown()])
}

// Session ids come from the browser (the visit id). Accept only short, plain identifiers.
export const validSessionId = value => typeof value === 'string' && /^[\w-]{1,128}$/.test(value) ? value : undefined

/** Run fn with session, tags and metadata attached to every observation it creates. */
export function withTraceAttributes({ sessionId, tags, metadata, traceName }, fn) {
  return propagateAttributes({
    sessionId: validSessionId(sessionId),
    tags: tags?.length ? tags : undefined,
    metadata, traceName,
  }, fn)
}

/**
 * Run fn inside a new observation. When no observation is active it becomes the root of a new
 * trace, whose input and output are shown in the Langfuse trace table.
 * fn receives the observation; call observation.update({ output }) before returning.
 */
export function observe(name, { asType = 'span', ...attributes } = {}, fn) {
  return startActiveObservation(name, async observation => {
    observation.update(attributes)
    try {
      return await fn(observation)
    } catch (error) {
      observation.update({ level: 'ERROR', statusMessage: Number.isInteger(error?.status) ? 'HTTP ' + error.status : 'Operation failed' })
      throw error
    }
  }, { asType })
}

export const activeTraceId = () => (client ? getActiveTraceId() : undefined)

/** OpenAI Responses or Realtime usage → Langfuse usage details (keys Langfuse prices by). */
export function usageDetails(usage) {
  if (!usage) return undefined
  const input = usage.input_tokens ?? usage.prompt_tokens
  const output = usage.output_tokens ?? usage.completion_tokens
  if (typeof input !== 'number' && typeof output !== 'number') return undefined
  const cached = usage.input_tokens_details?.cached_tokens ?? 0
  const details = { input: (input ?? 0) - cached, output: output ?? 0, total: usage.total_tokens ?? (input ?? 0) + (output ?? 0) }
  if (cached) details.input_cached_tokens = cached
  const audioIn = usage.input_token_details?.audio_tokens ?? usage.input_tokens_details?.audio_tokens
  const audioOut = usage.output_token_details?.audio_tokens ?? usage.output_tokens_details?.audio_tokens
  if (audioIn) details.input_audio_tokens = audioIn
  if (audioOut) details.output_audio_tokens = audioOut
  return details
}

/**
 * Attach a score to a trace (and optionally one observation). Fire-and-forget: scores are batched
 * by the client and never break a request. Score names are stable, low-cardinality identifiers.
 */
export function score({ traceId, observationId, sessionId, name, value, dataType, comment, metadata, id }) {
  if (!client || (!traceId && !sessionId) || value === undefined || value === null) return
  try {
    client.score.create({ id, traceId, observationId, sessionId, name, value, dataType, comment: redact ? undefined : comment, metadata })
  } catch (error) {
    console.warn('Langfuse score not recorded: ' + error.message)
  }
}
