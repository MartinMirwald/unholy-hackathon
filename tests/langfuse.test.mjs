import { test } from 'node:test'
import assert from 'node:assert/strict'
import { redactValue, score, tracingEnabled, usageDetails } from '../langfuse.mjs'

test('tracing stays off and scores are dropped without keys', () => {
  assert.equal(tracingEnabled(), false)
  assert.doesNotThrow(() => score({ traceId: 'a'.repeat(32), name: 'x', value: 1 }))
})

test('usage maps OpenAI Responses tokens to Langfuse usage keys', () => {
  assert.deepEqual(usageDetails({ input_tokens: 100, output_tokens: 20, total_tokens: 120, input_tokens_details: { cached_tokens: 30 } }),
    { input: 70, output: 20, total: 120, input_cached_tokens: 30 })
  assert.equal(usageDetails(undefined), undefined)
})

test('redaction masks photos, transcripts, readings and user messages but keeps structure', () => {
  const masked = redactValue({
    photo: 'data:image/jpeg;base64,AAAA', transcript: 'Homeowner: hello', status: 'accepted',
    readings: { meterReading: { value: '48312.7', confidence: 1 }, fuseType: { value: 'Circuit breakers', confidence: .9 } },
    messages: [{ role: 'developer', content: 'Inspect one photo.' }, { role: 'user', content: [{ type: 'input_image', image_url: 'data:image/png;base64,BB' }] }],
  })
  assert.equal(masked.photo, '[photo redacted]')
  assert.equal(masked.transcript, '[redacted]')
  assert.equal(masked.status, 'accepted')
  assert.equal(masked.readings.meterReading, '[redacted]')
  assert.equal(masked.readings.fuseType.value, 'Circuit breakers')
  assert.equal(masked.messages[0].content, 'Inspect one photo.')
  assert.equal(masked.messages[1].content, '[redacted]')
})
