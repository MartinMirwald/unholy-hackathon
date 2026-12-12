// The guided Talk step: questions from the checklist (missedItems), follow-ups from what was said (followUps),
// and the one gate before Photos and Finish (talkGate). Deterministic, offline, English and German.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import AdmZip from 'adm-zip'
import { exportChecklist, flattenChecklist, followUps, missedItems, review, talkGate } from '../public/visit.mjs'

const zip = new AdmZip(new URL('../2026_12_11_munich_csse_Hackathon/data_reonic_.zip', import.meta.url).pathname)
const read = name => JSON.parse(zip.readAsText(zip.getEntries().find(entry => entry.entryName.endsWith(name))))
const fields = flattenChecklist(read('checklist.example.en.json'))
const transcript = n => read('transcript-' + n + '.json').segments
const line = (text, speaker = 'Speaker 2') => ({ speaker, text, timeSeconds: null })
const run = segments => {
  const result = review(fields, { segments })
  return { result, follow: followUps(segments, { result }), byId: id => followUps(segments, { result }).find(item => item.id === id) }
}

test('transcript 1: the main fuse rating is a costly open follow-up; cabinet, access and hot water were settled', () => {
  const { follow, byId } = run(transcript(1))
  assert.equal(byId('main-fuse').tier, 1)
  assert.equal(byId('main-fuse').state, 'open')
  assert.match(byId('main-fuse').quote, /main fuse box/)
  assert.equal(byId('old-cabinet').state, 'answered', 'photographed open and "no room" was said')
  assert.equal(byId('access').state, 'answered', '"about eighty-five wide" settles the stairs')
  assert.ok(follow.filter(item => item.id.startsWith('confirm-number-')).length <= 3)
  // Costliest first.
  assert.deepEqual(follow.map(item => item.tier), [...follow.map(item => item.tier)].sort())
})

test('transcript 2: the guessed neighbour distance asks for a confirmed number; existing balcony kit and heritage are settled', () => {
  const { follow, byId } = run(transcript(2))
  assert.ok(follow.some(item => item.id.startsWith('confirm-number-') && /twelve, fifteen/.test(item.quote)))
  assert.equal(byId('existing-pv').state, 'answered')
  assert.equal(byId('heritage').state, 'answered')
  assert.equal(byId('wallbox').state, 'open')
  assert.equal(byId('battery').state, 'answered', '"The battery goes in the tank room"')
})

test('transcript 3: a roof pitch said with "I think" is a number to confirm; a recommended balcony kit is not an existing one', () => {
  const { follow, byId } = run(transcript(3))
  assert.ok(follow.some(item => item.id.startsWith('confirm-number-') && /forty degrees/.test(item.quote)))
  assert.equal(byId('existing-pv'), undefined)
  assert.equal(byId('main-fuse').state, 'open')
  assert.equal(byId('hot-water-tank').tier, 1)
})

test('every follow-up has a tier, a reason and the exact question in English and German', () => {
  for (const n of [1, 2, 3]) for (const item of run(transcript(n)).follow) {
    assert.ok([1, 2, 3].includes(item.tier), item.id)
    for (const text of [item.question, item.reason, item.title]) {
      assert.ok(text.en.length > 5 && text.de.length > 5, item.id)
      assert.ok(!text.en.includes('\u2014') && !text.de.includes('\u2014'), 'no em dash in ' + item.id)
    }
    assert.notEqual(item.question.en, item.question.de, item.id)
  }
})

test('German conversations trigger the same rules', () => {
  const segments = [
    line('Der Zählerschrank ist ziemlich alt, noch mit Schraubsicherungen.'),
    line('Das Dach ist mit alten Wellplatten aus Faserzement gedeckt.'),
    line('Wir möchten eine Wärmepumpe im Garten.'),
    line('Nächstes Jahr kommt ein Elektroauto.'),
    line('Ein Batteriespeicher wäre auch schön.'),
    line('Das Haus steht im Ensemble, Denkmalschutz ist ein Thema.'),
    line('Wir verbrauchen so ungefähr 4000 kWh im Jahr.'),
    line('Wir haben nur einen Durchlauferhitzer.'),
  ]
  const { follow } = run(segments)
  const ids = follow.map(item => item.id)
  for (const id of ['old-cabinet', 'roof-material', 'heat-pump-outdoor', 'wallbox', 'battery', 'heritage', 'hot-water-tank']) assert.ok(ids.includes(id), id)
  assert.ok(ids.some(id => id.startsWith('confirm-number-')))
  assert.equal(follow.find(item => item.id === 'roof-material').tier, 1, 'fibre cement is a possible asbestos roof')
  assert.match(follow.find(item => item.id === 'heat-pump-outdoor').question.de, /Außengerät/)
})

test('a negated mention proposes nothing; an answer heard later settles the follow-up', () => {
  assert.equal(run([line('We don\'t have an electric car.')]).byId('wallbox'), undefined)
  assert.equal(run([line('Wallbox, no?', 'Speaker 1'), line('No.')]).byId('wallbox'), undefined)
  assert.equal(run([line('No balcony module either?', 'Speaker 1')]).byId('existing-pv'), undefined)
  const settled = run([line('The meter cabinet is really old.'), line('It is from 1975 and there is no free space.'), line('I will take a photo of it open.', 'Speaker 1')])
  assert.equal(settled.byId('old-cabinet').state, 'answered')
  assert.equal(run([line('The meter cabinet is really old.')]).byId('old-cabinet').state, 'open')
})

test('typed answers, marks and model suggestions', () => {
  const segments = [line('We want a heat pump and a wallbox.')]
  const result = review(fields, { segments })
  const typed = followUps(segments, { result, answers: { wallbox: 'Garage, 12 m from the cabinet' } }).find(item => item.id === 'wallbox')
  assert.equal(typed.state, 'answered')
  assert.equal(typed.answer, 'Garage, 12 m from the cabinet')
  assert.equal(followUps(segments, { result, marks: { 'fu:wallbox': 'na' } }).find(item => item.id === 'wallbox').state, 'na')
  const model = [{ topic: 'Garden shed', tier: 3, question: 'Does the shed need power?', question_de: 'Braucht der Schuppen Strom?', reason: 'Cable run.', reason_de: 'Kabelweg.', segment: 0 }]
  const merged = followUps(segments, { result, model })
  assert.equal(merged.find(item => item.source === 'model').question.de, 'Braucht der Schuppen Strom?')
  assert.equal(merged.at(-1).source, 'model', 'tier 3 sorts last')
})

test('checklist questions: one per title, tiered, heat pump fields only costly when a heat pump is part of the visit', () => {
  const pvOnly = [line('We only want solar panels on the roof.')]
  const items = missedItems(review(fields, { segments: pvOnly }), { segments: pvOnly })
  assert.equal(new Set(items.map(item => item.title)).size, items.length)
  assert.ok(!items.some(item => item.type === 'Image'), 'talk asks no photos')
  const tier = title => items.find(item => item.title === title).tier
  assert.equal(tier('Meter cabinet replacement'), 1)
  assert.equal(tier('Is the building listed (heritage protection)?'), 1)
  assert.equal(tier("How far is the heat pump's location from neighbouring buildings?"), 3)
  const withHeatPump = [line('We want solar and a heat pump.')]
  assert.equal(missedItems(review(fields, { segments: withHeatPump }), { segments: withHeatPump }).find(item => item.title === "How far is the heat pump's location from neighbouring buildings?").tier, 1)
  const cabinet = items.find(item => item.title === 'Meter cabinet replacement')
  assert.match(cabinet.question.en, /meter cabinet/i)
  assert.match(cabinet.question.de, /Zählerschrank/)
  assert.ok(cabinet.why.en && cabinet.why.de)
})

test('the gate: no transcript, then tier 1 open, then marked or answered; Finish adds the tier 1 photos', () => {
  assert.deepEqual(talkGate(review(fields, {}), {}).ok, false)
  assert.equal(talkGate(review(fields, {}), {}).transcript, false)
  const segments = [line('We only want solar panels on the roof.')]
  const result = review(fields, { segments })
  const gate = talkGate(result, { segments })
  assert.equal(gate.transcript, true)
  assert.ok(gate.open.length >= 3)
  assert.ok(gate.open.every(item => item.tier === 1 && item.type !== 'Image'))
  const marks = Object.fromEntries(gate.open.map(item => [item.key, 'na']))
  assert.equal(talkGate(result, { segments, marks }).ok, true)
  // An answer typed by the consultant (a correction) settles it like a marked one.
  const [first, ...rest] = gate.open
  const edits = Object.fromEntries(first.ids.map(id => [id, [first.field.parts?.[0]?.text || 'Yes']]))
  const answered = review(fields, { segments, edits })
  assert.equal(talkGate(answered, { segments, marks: Object.fromEntries(rest.map(item => [item.key, 'customer'])) }).ok, true)
  const finish = talkGate(result, { segments, marks, phase: 'finish' })
  assert.equal(finish.ok, false)
  assert.deepEqual(finish.open.map(item => item.title).sort(), ['Photo of meter 1.8.0 (readable meter number and reading)', 'Photo of the service connection box', 'Photos of the meter cabinet'])
})

test('the export lists the follow-ups and what the consultant marked', () => {
  const segments = transcript(1)
  const result = review(fields, { segments })
  const output = exportChecklist(result, { name: 'Test', segments, marks: { 'Is the building listed (heritage protection)?': 'customer' } })
  assert.equal(output.marked[0].mark, 'customer will send')
  assert.ok(output.follow_ups.some(item => item.id === 'main-fuse' && item.tier === 1 && item.state === 'open'))
})
