import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assertSurvey, confirmEvidence, departureIssues, deviceState, newSurvey, newId, photoState } from '../public/survey-model.mjs'
import { localSurveyStore, supabaseSurveyStore } from '../survey-store.mjs'
import { surveyAI } from '../survey-ai.mjs'
import { surveyRoutes } from '../survey-routes.mjs'
import { attachmentHash, mapAttachments } from '../public/survey-assets.mjs'
import { packAttachments, unpackAttachments } from '../public/customer-sync.mjs'

const picture = 'data:image/jpeg;base64,AA=='
function fixture() {
  const survey = newSurvey('Test home')
  const room = { id: newId(), name: 'Utility', x: 0, y: 0, width: 50, depth: 50, walk: 'visited' }
  survey.floors.push({ id: newId(), name: 'Basement', rooms: [room] })
  survey.layoutConfirmed = true
  const device = { id: newId(), name: 'Meter 1', roomId: room.id, x: .5, y: .5, positionConfirmed: true, photos: {} }
  for (const kind of ['cabinet','meter']) device.photos[kind] = { id: newId(), name: kind, url: picture, review: { status: 'accepted', reason: 'Readable', serial: '001-AB', reading: '12.5' }, confirmedAt: null }
  survey.devices.push(device)
  return { survey, device, room }
}

test('AI success alone never completes evidence; literal serial and zero reading survive confirmation', () => {
  const { survey, device } = fixture()
  assert.equal(photoState(device.photos.meter), 'confirm')
  assert.equal(departureIssues(survey).length, 2)
  confirmEvidence(device, 'cabinet')
  confirmEvidence(device, 'meter', { serial: '001-AB', reading: '0' })
  assert.equal(device.photos.meter.values.serial, '001-AB')
  assert.equal(departureIssues(survey).length, 0)
  assert.equal(deviceState(device), 'complete')
  survey.completedAt = new Date().toISOString()
  assertSurvey(survey)
})

test('unanalysed, disputed or replaced photo cannot be confirmed or complete a visit', () => {
  const { survey, device } = fixture()
  for (const review of [null, { status: 'confirm', reason: 'Unclear' }, { status: 'retake', reason: 'Cropped' }]) {
    device.photos.meter.review = review
    assert.throws(() => confirmEvidence(device, 'meter', { serial: 'ABC', reading: '12' }))
  }
  device.photos.meter = { id: newId(), name: 'Replacement', url: picture, review: null, confirmedAt: null }
  survey.completedAt = new Date().toISOString()
  assert.throws(() => assertSurvey(survey))
})

test('rooms, positions and every meter are independent completion requirements', () => {
  const { survey, device, room } = fixture()
  confirmEvidence(device, 'cabinet'); confirmEvidence(device, 'meter', { serial: '001', reading: '3' })
  room.walk = 'skipped'
  assert.equal(departureIssues(survey)[0].type, 'walk')
  room.walk = 'visited'
  survey.devices.push({ ...structuredClone(device), id: newId(), name: 'Meter 2', positionConfirmed: false, photos: {} })
  assert.equal(departureIssues(survey).length, 3)
  survey.devices[1].roomId = 'missing-room'
  assert.throws(() => assertSurvey(survey))
})

test('duplicate meter serials block completion even when both photo sets were confirmed', () => {
  const { survey, device } = fixture()
  confirmEvidence(device, 'cabinet')
  confirmEvidence(device, 'meter', { serial: '001', reading: '3' })
  survey.devices.push({ ...structuredClone(device), id: newId(), name: 'Meter 2' })
  assert.equal(departureIssues(survey)[0].type, 'duplicate')
  survey.completedAt = new Date().toISOString()
  assert.throws(() => assertSurvey(survey))
})

test('layout boundary validation rejects out-of-bounds rooms, duplicate ids and non-image data', () => {
  const { survey, room, device } = fixture()
  room.width = 101; assert.throws(() => assertSurvey(survey)); room.width = 50
  device.id = room.id; assert.throws(() => assertSurvey(survey)); device.id = newId()
  device.photos.meter.url = 'javascript:alert(1)'; assert.throws(() => assertSurvey(survey))
})

test('imported conversation audio cannot fetch arbitrary URLs and must belong to the same visit', () => {
  const { survey } = fixture()
  survey.conversation = { id: survey.id, segments: [], photos: [], recordings: [{ id: newId(), audioData: 'https://example.test/track' }] }
  assert.throws(() => assertSurvey(survey))
  survey.conversation.recordings[0].audioData = 'data:audio/webm;codecs=opus;base64,AAAA'
  assertSurvey(survey)
  survey.conversation.id = newId()
  assert.throws(() => assertSurvey(survey))
})

test('local persistence survives reopening; concurrent stale updates conflict and retries are idempotent', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'survey-store-'))
  try {
    const store = localSurveyStore(directory), { survey } = fixture(), saveId = newId()
    assert.deepEqual(await store.save(survey.id, survey, 0, saveId), { version: 1 })
    assert.deepEqual(await store.save(survey.id, survey, 0, saveId), { version: 1 })
    assert.deepEqual(await store.save(survey.id, { ...survey, name: 'Different payload, reused id' }, 0, saveId), { conflict: true, version: 1 })
    const results = await Promise.all([store.save(survey.id, survey, 1, newId()), store.save(survey.id, survey, 1, newId())])
    assert.equal(results.filter(item => item.conflict).length, 1)
    const reopened = localSurveyStore(directory)
    assert.equal((await reopened.read(survey.id)).version, 2)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('attachment references round-trip photo and audio bytes separately from versioned metadata', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'survey-assets-'))
  try {
    const store = localSurveyStore(directory)
    const original = { photo: picture, recordings: [{ audioData: 'data:audio/webm;codecs=opus;base64,AAAA' }], transcript: 'Ordinary text' }
    const packed = await mapAttachments(original, async data => {
      const hash = await attachmentHash(data)
      await store.saveAsset(hash, data)
      return 'asset:' + hash
    })
    assert.match(packed.photo, /^asset:[a-f0-9]{64}$/)
    assert.equal(JSON.stringify(packed).includes('base64'), false)
    const restored = await mapAttachments(packed, async ref => (await store.readAsset(ref.slice(6))).data)
    assert.deepEqual(restored, original)
    assert.equal(await store.readAsset('0'.repeat(64)), null)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('cloud adapter writes a private snapshot before publishing its version pointer', async () => {
  const calls = [], { survey } = fixture()
  const store = supabaseSurveyStore({ url: 'https://example.test', key: 'server-key', fetcher: async (url, options) => {
    calls.push({ url, options })
    return new Response(JSON.stringify(url.includes('/rpc/') ? { version: 1 } : {}), { status: 200 })
  } })
  assert.deepEqual(await store.save(survey.id, survey, 0, newId()), { version: 1 })
  assert.match(calls[0].url, /storage\/v1\/object\/survey-snapshots/)
  assert.match(calls[1].url, /rest\/v1\/rpc\/save_survey/)
  assert.equal(calls[1].options.headers.Authorization, 'Bearer server-key')
})

test('modern Supabase secret keys use apikey without pretending to be bearer JWTs', async () => {
  let headers
  const store = supabaseSurveyStore({ url: 'https://example.test', key: 'sb_secret_fixture', fetcher: async (_, options) => {
    headers = options.headers
    return new Response('[]', { status: 200 })
  } })
  await store.list()
  assert.equal(headers.apikey, 'sb_secret_fixture')
  assert.equal(headers.Authorization, undefined)
})

test('photo checks refuse a missing serial and hold two individually readable but disagreeing serials', async () => {
  const full = { role: 'meter', clarity: 'clear', markers: ['electricity_meter','consumption_180_and_value','separately_readable_meter_serial'], issues: [], serial: '001ABC', reading: '123.4' }
  let calls = 0
  const missing = surveyAI(async () => { calls++; return { ...full, markers: full.markers.slice(0, 2), serial: null } }, 'key')
  assert.equal((await missing.inspect(picture, 'meter')).status, 'retake')
  assert.equal(calls, 1)
  calls = 0
  const disagree = surveyAI(async () => ({ ...full, serial: calls++ ? '001A8C' : '001ABC' }), 'key')
  const result = await disagree.inspect(picture, 'meter')
  assert.equal(result.status, 'confirm'); assert.equal(result.serial, null)
})

test('matching photo observations produce suggestions, not human confirmation', async () => {
  const full = { role: 'meter', clarity: 'clear', markers: ['electricity_meter','consumption_180_and_value','separately_readable_meter_serial'], issues: [], serial: '001ABC', reading: '123.4' }
  const result = await surveyAI(async () => full, 'key').inspect(picture, 'meter')
  assert.equal(result.status, 'accepted'); assert.equal(result.serial, '001ABC'); assert.equal(result.confirmedAt, undefined)
})

test('production survey routes work without credentials and do not sync to ephemeral disk', async () => {
  const responses = []
  const ai = { inspect: async () => ({ status: 'accepted' }) }
  const routes = surveyRoutes({ store: { mode: 'local' }, ai, visionAvailable: true, production: true,
    readBody: async request => Buffer.from(JSON.stringify(request.data)), send: (_, data) => responses.push(data) })
  const request = { method: 'GET', headers: {} }
  const response = { setHeader() {} }
  await routes.handle(request, response, '/api/survey/config')
  assert.deepEqual(responses.shift(), { visionAvailable: true, storage: 'local', configured: false })
  request.method = 'POST'
  request.data = { image: picture, kind: 'meter' }
  await routes.handle(request, response, '/api/survey/inspect')
  assert.deepEqual(responses.shift(), { status: 'accepted' })
  request.method = 'PUT'
  await assert.rejects(routes.handle(request, response, '/api/survey/visits/123'), { status: 503 })
  await assert.rejects(routes.handle(request, response, '/api/survey/customers/' + newId()), { status: 503 })
  request.method = 'GET'
  await assert.rejects(routes.handle(request, response, '/api/survey/customers'), { status: 503 })
})

test('layout recognition drops invalid rectangles and never creates equipment', async () => {
  const ai = surveyAI(async () => ({ floorName: 'Basement', rooms: [
    { name: 'Utility', x: 5, y: 5, width: 40, depth: 40 },
    { name: 'Outside bounds', x: 90, y: 0, width: 40, depth: 40 },
  ] }), 'key')
  const proposal = await ai.plan(picture)
  assert.equal(proposal.rooms.length, 1)
  assert.equal(proposal.rooms[0].name, 'Utility')
  assert.equal(proposal.devices, undefined)
})

test('customer snapshots sync independently from spatial surveys and reject stale edits', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'customer-store-'))
  try {
    const store = localSurveyStore(directory)
    const { survey } = fixture()
    await store.save(survey.id, survey, 0, newId())
    const id = newId()
    const name = 'Fictional customer'
    const document = { id, name, mode: 'consultant', state: { id, name, named: true } }
    const routes = surveyRoutes({
      store,
      readBody: async request => Buffer.from(JSON.stringify(request.data)),
      send: (response, data, _, status = 200) => Object.assign(response, { data, status }),
    })
    async function request(method, path, data) {
      const response = { setHeader() {} }
      assert.equal(await routes.handle({ method, data }, response, '/api/survey/' + path), true)
      return response
    }
    const body = { document, expectedVersion: 0, saveId: newId() }
    assert.equal((await request('PUT', 'customers/' + id, body)).data.version, 1)
    assert.equal((await request('PUT', 'customers/' + id, body)).data.version, 1)
    assert.equal((await request('PUT', 'customers/' + id, { ...body, saveId: newId() })).status, 409)
    assert.deepEqual((await request('GET', 'customers/' + id)).data.document, document)
    assert.deepEqual((await request('GET', 'customers')).data.records.map(row => row.id), [id])
    assert.deepEqual((await request('GET', 'visits')).data.visits.map(row => row.id), [survey.id])
    assert.equal(await routes.handle({ method: 'GET' }, { setHeader() {} }, '/api/survey/visits/customer-' + id), false)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('Supabase customer listing keeps the survey index separate and reads the saved record summary', async () => {
  const calls = []
  const store = supabaseSurveyStore({ url: 'https://example.test', key: 'server-key', fetcher: async url => {
    const request = new URL(url)
    calls.push(request)
    if (request.pathname.startsWith('/storage/')) return Response.json({ mode: 'customer', done: true, filled: 3, total: 3 })
    if (request.searchParams.get('id') === 'like.customer-*') {
      return Response.json([{ id: 'customer-fixture', name: 'Fictional customer', version: 1, object_path: 'customer-fixture/save.json' }])
    }
    return Response.json([{ id: 'spatial-fixture', name: 'Floor plan', version: 1 }])
  } })
  assert.equal((await store.list())[0].id, 'spatial-fixture')
  const [customer] = await store.list(true)
  assert.equal(customer.mode, 'customer')
  assert.equal(customer.done, true)
  assert.equal(customer.filled, 3)
  assert.equal(customer.object_path, undefined)
  assert.equal(calls[0].searchParams.get('id'), 'not.like.customer-*')
  assert.match(calls[2].pathname, /survey-snapshots\/customer-fixture\/save\.json$/)
})

test('Space-delimited and quoted browser codec parameters survive attachment upload', async () => {
  const snapshots = new Map()
  const send = (response, data) => { response.data = data }
  const store = {
    mode: 'supabase',
    async saveAsset(hash, data) { snapshots.set(hash, { data }) },
    async readAsset(hash) { return snapshots.get(hash) },
  }
  const routes = surveyRoutes({ store, readBody: async request => Buffer.from(request.body), send })
  const fetcher = globalThis.fetch
  globalThis.fetch = async (path, options = {}) => {
    const response = { setHeader() {} }
    try {
      assert.equal(await routes.handle({ method: options.method || 'GET', body: options.body }, response, path), true)
      return Response.json(response.data)
    } catch (error) {
      return Response.json({ error: error.message }, { status: error.status || 500 })
    }
  }
  try {
    const gecko = 'data:audio/ogg; codecs=opus;base64,T2dnUw=='
    const multiCodec = 'data:audio/webm; codecs="opus,vorbis";base64,' + 'AAAA'.repeat(500_001)
    const document = { recordings: [{ audioData: gecko }, { audioData: multiCodec }] }
    const packed = await packAttachments(document)
    assert.match(packed.recordings[0].audioData, /^asset:/)
    assert.match(packed.recordings[1].audioData, /^asset-parts:/)
    assert.deepEqual(await unpackAttachments(packed), document)
  } finally { globalThis.fetch = fetcher }
})
