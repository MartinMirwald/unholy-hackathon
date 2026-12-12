import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hangUpRealtimeCall } from '../realtime-hangup.mjs'

test('upstream hangup retries a transport failure and an overloaded service', async () => {
  let attempts = 0
  const closed = await hangUpRealtimeCall({ callId: 'fictional', key: 'test', delayMs: 0, fetcher: async () => {
    attempts++
    if (attempts === 1) throw new Error('Network interrupted')
    return new Response(null, { status: attempts === 2 ? 503 : 204 })
  } })
  assert.equal(closed, true)
  assert.equal(attempts, 3)
})

test('exhausted hangup does not claim success; an already ended call is successful', async () => {
  assert.equal(await hangUpRealtimeCall({ callId: 'fictional', key: 'test', delayMs: 0, fetcher: async () => new Response(null, { status: 503 }) }), false)
  assert.equal(await hangUpRealtimeCall({ callId: 'fictional', key: 'test', delayMs: 0, fetcher: async () => new Response(null, { status: 404 }) }), true)
})
