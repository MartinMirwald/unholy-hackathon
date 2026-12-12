// End-to-end test of the model path without an API key or network.
// A local stand-in answers the OpenAI Responses calls. It also checks every request the server sends:
// the JSON schema must be valid for strict structured output, and the stand-in's answers must match it.
// The real server runs as a child process with OPENAI_BASE_URL pointed at the stand-in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'
import { flattenChecklist, review } from '../public/visit.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const data = new AdmZip(root + '2026_12_11_munich_csse_Hackathon/data_reonic_.zip')
const fields = flattenChecklist(JSON.parse(data.readAsText('data_reonic_big_hack/checklist.example.en.json')))
const idOf = title => fields.find(field => field.title === title).id

// Strict structured output: every object lists all its properties as required and forbids others.
function strictProblems(schema, path = 'schema') {
  if (schema.type === 'object') {
    const keys = Object.keys(schema.properties || {})
    return [
      ...(schema.additionalProperties === false ? [] : [path + ': additionalProperties must be false']),
      ...(JSON.stringify([...(schema.required || [])].sort()) === JSON.stringify([...keys].sort()) ? [] : [path + ': every property must be required']),
      ...keys.flatMap(key => strictProblems(schema.properties[key], path + '.' + key)),
    ]
  }
  if (schema.type === 'array') return schema.items ? strictProblems(schema.items, path + '[]') : [path + ': array without items']
  if (schema.enum) return schema.enum.length ? [] : [path + ': empty enum']
  // A nullable value is written as a union with "null".
  const types = [schema.type].flat().filter(type => type !== 'null')
  return types.length === 1 && ['string', 'number', 'integer', 'boolean'].includes(types[0]) ? [] : [path + ': unsupported type ' + schema.type]
}

function mismatch(value, schema, path = 'answer') {
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [path + ': not an object']
    return [
      ...Object.keys(value).filter(key => !(key in schema.properties)).map(key => path + '.' + key + ': not in the schema'),
      ...Object.keys(schema.properties).flatMap(key => key in value ? mismatch(value[key], schema.properties[key], path + '.' + key) : [path + '.' + key + ': missing']),
    ]
  }
  if (schema.type === 'array') return Array.isArray(value) ? value.flatMap((item, index) => mismatch(item, schema.items, path + '[' + index + ']')) : [path + ': not an array']
  if (schema.enum && !schema.enum.includes(value)) return [path + ': ' + JSON.stringify(value) + ' is not one of ' + schema.enum.join(', ')]
  if (value === null) return [schema.type].flat().includes('null') ? [] : [path + ': null is not allowed']
  const type = [schema.type].flat().find(item => item !== 'null')
  if (type === 'integer') return Number.isInteger(value) ? [] : [path + ': not an integer']
  return typeof value === type ? [] : [path + ': not a ' + type]
}

const calls = []
const problems = []
// What the stand-in "sees" in the photo: an old meter cabinet. And what it "reads" in the conversation.
// A second stand-in photo shows a front door: the model must say so, and the verdict must refuse it.
const doorUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAg=='
function answer(name, body) {
  const user = body.input.find(message => message.role === 'user').content
  if (name === 'preview_subject') return { found: true, x: .18, y: .23, width: .4, height: .5 }
  const door = Array.isArray(user) && user.some(part => part.image_url === doorUrl)
  if (name === 'photo_observation' && door) return { role: 'unknown', clarity: 'clear', markers: [], issues: [],
    readings: { tile: { value: null, confidence: 0 }, material: { value: null, confidence: 0 }, fuseType: { value: null, confidence: 0 }, board: { value: null, confidence: 0 }, meterReading: { value: null, confidence: 0 } } }
  if (name === 'photo_findings' && door) {
    const { requested_slot: requested } = JSON.parse(user.find(part => part.type === 'input_text').text)
    return { verdict: { subject: 'a front door', subject_de: 'eine Haustür', subjectMatchesSlot: requested ? false : null, quality: [], confidence: .9, action: 'wrong' },
      slot: 'none', caption: 'Front door', confidence: .9, visible_text: [], fuses: 'not_visible', meter_board: 'not_visible', meter: 'not_visible', register: 'not_visible', reading: '', serial: '', fuse_rating: '',
      roof_covering: 'not_visible', roof_features: [], building: 'not_visible', heating: 'not_visible', hot_water: 'not_visible', wallbox: false, issues: [] }
  }
  if (name === 'photo_observation') return { role: 'cabinet', clarity: 'clear', markers: ['cabinet_layout', 'installed_meter', 'breaker_or_fuse_layout'], issues: [],
    readings: { tile: { value: null, confidence: 0 }, material: { value: null, confidence: 0 }, fuseType: { value: 'Screw-in fuses', confidence: .9 }, board: { value: 'Wooden board', confidence: .8 }, meterReading: { value: null, confidence: 0 } } }
  if (name === 'photo_findings') {
    const { slots } = JSON.parse(user.find(part => part.type === 'input_text').text)
    return {
      verdict: { subject: 'a meter cabinet', subject_de: 'ein Zählerschrank', subjectMatchesSlot: null, quality: [], confidence: .85, action: 'accept' },
      slot: slots.find(slot => slot.title === 'Photos of the meter cabinet').code, caption: 'Old meter cabinet', confidence: .8, visible_text: [],
      fuses: 'screw_in', meter_board: 'wooden', meter: 'ferraris', register: 'not_visible', reading: '', serial: '', fuse_rating: '',
      roof_covering: 'not_visible', roof_features: [], building: 'not_visible', heating: 'not_visible', hot_water: 'not_visible', wallbox: false, issues: [],
    }
  }
  if (name === 'photo_assessment') return { topic: 'cabinet', observations: ['Wooden meter board visible'],
    concerns: [{ possibility: 'Cabinet adaptation may be needed', visibleBasis: 'The meter is on a wooden board.', recommendation: 'check_first',
      nextStep: 'Take a straight-on photo of the visible cabinet layout and its label.', whenToEscalate: 'Ask for a focused cabinet assessment if adding PV or a new circuit.' }] }
  if (name === 'visit_transcript') {
    const { checklist } = JSON.parse(user)
    const id = title => checklist.find(field => field.title === title).id
    return {
      speakers: [{ speaker: 'Speaker 1', role: 'consultant' }, { speaker: 'Speaker 2', role: 'homeowner' }],
      facts: [
        { id: id('Tile type'), values: ['Beaver tail'], segment: 0, confidence: .6, basis: 'estimate', revises: false, exclusive: false },
        { id: id('Tile type'), values: ['Frankfurt pan tile'], segment: 1, confidence: .9, basis: 'stated', revises: true, exclusive: false },
        { id: id('Meter number'), values: ['1ESY1161204973'], segment: 2, confidence: .9, basis: 'measured', revises: false, exclusive: false },
        { id: id('When should the project be carried out?'), values: ['As soon as possible'], segment: 3, confidence: .8, basis: 'stated', revises: false, exclusive: false },
        { id: id('When should the project be carried out?'), values: ['In 4-6 months'], segment: 4, confidence: .85, basis: 'stated', revises: true, exclusive: false },
        { id: 'dob', values: ['17 March 1966'], segment: 6, confidence: .9, basis: 'stated', revises: false, exclusive: false },
        { id: 'buildYear', values: ['1959'], segment: 0, confidence: .7, basis: 'estimate', revises: false, exclusive: false },
      ],
      promises: [], personCheck: 5,
      photoMentions: [{ field: id('Scaffolding area'), segment: 7 }],
      followUps: [{ topic: 'Main fuse', tier: 1, question: 'What is the main fuse rating?', question_de: 'Wie hoch ist die Hauptsicherung?', reason: 'A heat pump draws a lot of current.', reason_de: 'Eine Wärmepumpe zieht viel Strom.', segment: 2 }],
    }
  }
  throw new Error('Unexpected structured output: ' + name)
}

const standIn = createServer(async (request, response) => {
  let raw = ''
  for await (const chunk of request) raw += chunk
  const body = JSON.parse(raw)
  if (body.tools?.some(tool => tool.type === 'web_search')) {
    const query = body.input.find(message => message.role === 'user').content
    calls.push({ name: 'web_search', query })
    const guidance = 'The installer should assess the cabinet.'
    const supportedPrice = 'The guide lists an inspection at €120.'
    const inventedPrice = 'The guide lists replacement at €999.'
    const text = [guidance, supportedPrice, inventedPrice].join('\n')
    const url = 'https://www.vde.com/example'
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ status: 'completed', output: [
      { type: 'web_search_call', results: [{ type: 'text', url, snippet: 'An inspection costs €120.' }] },
      { content: [{ type: 'output_text', text, annotations: [guidance, supportedPrice, inventedPrice].map(paragraph => ({
        type: 'url_citation', start_index: text.indexOf(paragraph), end_index: text.indexOf(paragraph) + paragraph.length, url, title: 'Example guidance',
      })) }] },
    ] }))
    return
  }
  const { name, schema, strict } = body.text.format
  calls.push({ name, authorization: request.headers.authorization, model: body.model, reasoning: body.reasoning })
  problems.push(...strictProblems(schema, name), ...(strict === true ? [] : [name + ': strict must be true']))
  const output = answer(name, body)
  problems.push(...mismatch(output, schema, name + ' answer'))
  response.writeHead(200, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(output) }] }], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } }))
})

let app, base
test.before(async () => {
  await new Promise(resolve => standIn.listen(0, '127.0.0.1', resolve))
  const port = 4300 + Math.floor(Math.random() * 400)
  base = 'http://127.0.0.1:' + port
  app = spawn(process.execPath, ['server.mjs'], {
    cwd: root, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port), BIND_HOST: '127.0.0.1', OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: 'http://127.0.0.1:' + standIn.address().port + '/v1',
      OPENAI_MODEL: '', REONIC_VISION_API_KEY: '', REONIC_REALTIME_API_KEY: '', REONIC_WHISPER_PYTHON: '', LANGFUSE_PUBLIC_KEY: '', LANGFUSE_SECRET_KEY: '' },
  })
  await new Promise((resolve, reject) => {
    app.stdout.on('data', chunk => { if (String(chunk).includes('Site Visit Copilot')) resolve() })
    app.on('exit', code => reject(new Error('server exited with ' + code)))
  })
})
test.after(() => { app?.kill(); standIn.close() })

const post = async (path, body) => {
  const response = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal(response.status, 200, await response.clone().text())
  return response.json()
}
const segments = [
  { timeSeconds: 10, speaker: 'Speaker 2', text: 'The tiles are beaver tails, I think. The house is from fifty-nine.' },
  { timeSeconds: 14, speaker: 'Speaker 1', text: 'No, those are Frankfurt pan tiles.' },
  { timeSeconds: 30, speaker: 'Speaker 1', text: 'One E S Y, one one six one, two zero four nine three seven.' },
  { timeSeconds: 40, speaker: 'Speaker 2', text: 'Honestly, as soon as possible.' },
  { timeSeconds: 900, speaker: 'Speaker 2', text: 'Realistically, four, five, six months from now. Not before.' },
  { timeSeconds: 950, speaker: 'Speaker 3', text: 'The electricity contract is in my name.' },
  { timeSeconds: 955, speaker: 'Speaker 3', text: 'Seventeenth of March, sixty-six.' },
  { timeSeconds: 960, speaker: 'Speaker 1', text: 'I will photograph the scaffolding side for the scaffolders.' },
]
const photoUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='

test('photo step: two strict checks attach the photo, the reading step reports what it shows', async () => {
  const result = await post('/api/analyze-photo', { image: photoUrl, expected: null, visit: 'visit-1' })
  assert.equal(result.status, 'accepted')
  assert.deepEqual(result.slots, [idOf('Photos of the meter cabinet')])
  assert.deepEqual(result.findings.facts, { fuseType: 'Screw-in fuses', board: 'Wooden board', meterType: 'Ferraris (rotating disc)' })
  assert.deepEqual(result.findings.suggested, [idOf('Photos of the meter cabinet')])
  // The strict check's own readings (two passes agree) are suggestions a person confirms in the photo dialog.
  assert.equal(result.readings.fuseType.value, 'Screw-in fuses')
  assert.equal(result.readings.fuseType.confirmed, false)
  assert.deepEqual(calls.map(call => call.name).sort(), ['photo_findings', 'photo_observation', 'photo_observation'])
  assert.ok(calls.every(call => call.authorization === 'Bearer test-key'))
  // The verdict in plain words, from the same rules as offline.
  assert.equal(result.verdict.action, 'accept')
  assert.equal(result.verdict.slot, 'Photos of the meter cabinet')
  assert.match(result.verdict.message.en, /^Meter cabinet, accepted\. Read: /)
  assert.deepEqual(result.observation.subject, { en: 'a meter cabinet', de: 'ein Zählerschrank' })
})

test('photo step: a front door for the meter slot is named and refused, not filed', async () => {
  const result = await post('/api/analyze-photo', { image: doorUrl, expected: 'meter', visit: 'visit-1' })
  assert.equal(result.verdict.action, 'wrong')
  assert.equal(result.verdict.subjectMatchesSlot, false)
  assert.equal(result.verdict.message.en, 'This looks like a front door, not the electricity meter (confidence 90 %). Please take a photo of the electricity meter.')
  // German names the subject from the model's German words, never from its English ones.
  assert.equal(result.verdict.message.de, 'Das ist vermutlich eine Haustür, nicht der Stromzähler (Sicherheit 90 %). Bitte fotografieren Sie den Stromzähler.')
  assert.equal(result.verdict.modelAction, 'wrong')
  assert.deepEqual(result.slots, [])
})

test('a requested camera preview locates a subject without running the photo evidence workflow', async () => {
  const start = calls.length
  const result = await post('/api/photo-frame', { image: photoUrl, expected: 'meter' })
  assert.deepEqual(result, { found: true, x: .18, y: .23, width: .4, height: .5 })
  assert.deepEqual(calls.slice(start).map(call => call.name), ['preview_subject'])
})

test('photo research sends a generic topic and excludes unsupported price text', async () => {
  const result = await post('/api/investigate-photo', { image: photoUrl, language: 'en' })
  assert.equal(result.searchStatus, 'sourced')
  assert.equal(result.concerns.length, 1)
  assert.equal(result.concerns[0].recommendation, 'check_first')
  assert.equal(result.language, 'en')
  assert.deepEqual(result.research, ['The installer should assess the cabinet.', 'The guide lists an inspection at €120.'].map((text, index) =>
    ({ text, kind: index ? 'price' : 'guidance', sources: [{ url: 'https://www.vde.com/example', title: 'Example guidance' }] })))
  assert.equal(calls.find(call => call.name === 'web_search').query, 'existing meter cabinet adaptation for a German PV installation')
})

test('the whole pipeline: model facts and photo reading are cross-checked into a filled checklist', async () => {
  const photoReview = await post('/api/analyze-photo', { image: photoUrl, expected: null })
  const extracted = await post('/api/analyze-transcript', { segments, visit: 'visit-1' })
  const photo = { id: 'p1', name: photoReview.findings.caption, url: '/photo/19', role: photoReview.role, review: photoReview }
  const result = review(fields, { segments, photos: [photo], extracted })
  const item = title => result.items.find(entry => entry.title === title)
  const flags = result.actions.map(action => action.id)

  // Photo: sorted into its slot, and the old cabinet is spotted from the photo alone.
  assert.equal(item('Photos of the meter cabinet').status, 'filled')
  assert.deepEqual(item('Meter cabinet replacement').values, ['Yes'])
  assert.match(item('Meter cabinet replacement').evidence[0].label, /AI photo reading · rule: screw-in fuses, meters on a wooden board/)
  assert.ok(flags.includes('cabinet'))
  assert.deepEqual(item('Meter change needed?').values, ['Yes'])

  // Transcript: the guess is superseded by the correction, the timeline by its revision.
  assert.equal(item('Tile type').status, 'filled')
  assert.deepEqual(item('Tile type').values, ['Frankfurt pan tile'])
  assert.ok(item('Tile type').evidence.some(source => source.superseded))
  assert.match(item('Tile type').evidence[0].label, /Speaker 1 \(consultant\)/)
  assert.deepEqual(item('When should the project be carried out?').values, ['In 4-6 months'])

  // The model swapped two digits of the meter number. The parser of spelled-out digits catches it.
  assert.equal(item('Meter number').status, 'needs human')
  assert.match(item('Meter number').note, /1ESY1161204937/)

  // People check: the date of birth is prefilled, never final, and names the account holder.
  assert.equal(item("Customer's date of birth").status, 'needs human')
  assert.deepEqual(item("Customer's date of birth").values, ['17 March 1966'])
  assert.ok(flags.includes('person'))

  // A photo the consultant mentions but did not upload.
  assert.ok(item('Scaffolding area').mentioned)
  assert.ok(flags.includes('missing-upload'))
})

test('a visit can bring its own checklist: the server extracts for that checklist', async () => {
  const custom = { blocks: [{ name: 'Mini', segments: [{ name: 'Roof', items: [
    { id: 'mini-tile', type: 'Radio', title: 'Tile type', parts: [{ id: 'a', text: 'Beaver tail' }, { id: 'b', text: 'Frankfurt pan tile' }] },
    { id: 'mini-when', type: 'Radio', title: 'When should the project be carried out?', parts: [{ id: 'c', text: 'As soon as possible' }, { id: 'd', text: 'In 4-6 months' }] },
    { id: 'mini-meter', type: 'Freetext', title: 'Meter number' }, { id: 'mini-scaffold', type: 'Image', title: 'Scaffolding area', parts: [] },
  ] }] }] }
  const extracted = await post('/api/analyze-transcript', { segments, checklist: custom })
  assert.ok(extracted.facts.some(fact => fact.id === 'mini-tile'))
  const result = review(flattenChecklist(custom), { segments, extracted })
  assert.deepEqual(result.items.find(item => item.id === 'mini-tile').values, ['Frankfurt pan tile'])
})

test('production extraction uses Luna at low reasoning effort and preserves strict output', () => {
  assert.deepEqual(problems, [])
  assert.ok(calls.length >= 8)
  for (const { model, reasoning } of calls.filter(call => call.name !== 'web_search')) {
    assert.equal(model, 'gpt-6-luna')
    assert.deepEqual(reasoning, { effort: 'low' })
  }
})
