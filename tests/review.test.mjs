import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'
import { caseVisit, demo, labelledPhoto, reonicCases, review, runSuite } from '../public/visit.mjs'

const data = new AdmZip(fileURLToPath(new URL('../2026_12_11_munich_csse_Hackathon/data_reonic_.zip', import.meta.url)))
const archive = name => JSON.parse(data.readAsText('data_reonic_big_hack/' + name))
const checklist = archive('checklist.example.en.json')
const fields = checklist.blocks.flatMap(block => block.segments.flatMap(segment => segment.items.map(item => ({ ...item, section: segment.name, block: block.name }))))
const item = (result, title) => result.items.find(entry => entry.title === title && entry.values.length) || result.items.find(entry => entry.title === title)
const ids = result => result.actions.map(action => action.id)
const t1 = caseVisit(reonicCases[0], archive('transcript-1.json').segments)

test('old cabinet photo: rule answers Yes and cites the photo', () => {
  const result = review(fields, { photos: [labelledPhoto(19)] })
  const cabinet = item(result, 'Meter cabinet replacement')
  assert.deepEqual(cabinet.values, ['Yes'])
  assert.match(cabinet.evidence[0].label, /rule: screw-in fuses, meters on a wooden board/)
  assert.ok(ids(result).includes('cabinet'))
  assert.deepEqual(item(result, 'Meter change needed?').values, ['Yes'])
})

test('modern cabinet photo: rule answers No and raises no cabinet flag', () => {
  const result = review(fields, { photos: [labelledPhoto(34)] })
  assert.deepEqual(item(result, 'Meter cabinet replacement').values, ['No'])
  assert.ok(!ids(result).includes('cabinet'))
})

test('blurry meter photo fills nothing and asks for a retake', () => {
  const result = review(fields, { photos: [labelledPhoto(35)] })
  assert.equal(item(result, 'Photo of meter 1.8.0 (readable meter number and reading)').status, 'missing')
  assert.ok(ids(result).includes('photo-meter'))
})

test('transcript 1: spoken 1.8.0 reading differs from the photographed one', () => {
  const result = review(fields, t1)
  const flag = result.actions.find(action => action.id === 'meter-mismatch')
  assert.ok(flag)
  assert.match(flag.description.en, /48,312\.7 kWh, but 37,906 was read aloud/)
  assert.equal(flag.also.index, 153)
})

test('transcript 1: tank downstairs and attic heater are both ticked, no tank flag', () => {
  const result = review(fields, t1)
  const hotWater = item(result, 'How is hot water supplied?')
  assert.equal(hotWater.status, 'filled')
  assert.deepEqual([...hotWater.values].sort(), ['Hot water storage tank', 'Instantaneous water heater'])
  assert.ok(!ids(result).includes('hot-water-tank'))
})

test('transcript 1: the consultant corrects the homeowner\'s tile guess, and the guess stays visible as superseded', () => {
  const tile = item(review(fields, t1), 'Tile type')
  assert.equal(tile.values[0], 'Frankfurt pan tile')
  assert.equal(tile.status, 'filled')
  assert.equal(tile.evidence[0].kind, 'photo')
  assert.ok(tile.evidence.some(source => source.superseded && /beaver tails/.test(source.quote)))
  assert.match(tile.note, /superseded/)
})

test('"no hot water tank" plus a tank photo is a conflict, not a merge', () => {
  const segments = [{ timeSeconds: 5, speaker: 'Homeowner', text: 'There is no hot water tank. We have an instantaneous water heater.' }]
  const result = review(fields, { segments, photos: [labelledPhoto(39)] })
  assert.equal(item(result, 'How is hot water supplied?').status, 'conflict')
})

test('heat pump with only an instantaneous heater needs a tank', () => {
  assert.ok(ids(review(fields, demo)).includes('hot-water-tank'))
})

test('half-timbered house raises a heritage check; asbestos roof a material check', () => {
  assert.ok(ids(review(fields, { photos: [labelledPhoto(27)] })).includes('heritage'))
  assert.ok(ids(review(fields, { photos: [labelledPhoto(25)] })).includes('roofRisk'))
})

test('photo outranks transcript, a correction outranks both', () => {
  const segments = [{ timeSeconds: 5, speaker: 'Homeowner', text: 'The roof has beaver tails.' }]
  const withPhoto = review(fields, { segments, photos: [labelledPhoto(41)] })
  assert.equal(item(withPhoto, 'Tile type').values[0], 'Frankfurt pan tile')
  const tileId = item(withPhoto, 'Tile type').id
  const corrected = review(fields, { segments, photos: [labelledPhoto(41)], edits: { [tileId]: ['Beaver tail'] } })
  assert.deepEqual(item(corrected, 'Tile type').values, ['Beaver tail'])
  assert.equal(item(corrected, 'Tile type').status, 'filled')
})

test('German consumption figure is read with German separators', () => {
  const segments = [{ timeSeconds: 5, speaker: 'Homeowner', text: 'Wir hatten 2.700 kWh im Jahr, 10-15 kWp wären gut.' }]
  const result = review(fields, { segments })
  assert.ok(ids(result).includes('sizing'))
  assert.match(result.actions.find(action => action.id === 'sizing').description.en, /^2,700 kWh\/year/)
})

test('real-case suite runs offline and keeps model-only fields honest', async () => {
  const report = await runSuite(fields, undefined, undefined, undefined, [t1])
  const real = report.suites[0]
  assert.ok(real.real)
  assert.equal(real.fields, 27)
  for (const title of ['Meter cabinet replacement', 'Tile type', 'How is hot water supplied?', 'flag meter-mismatch', 'no flag heritage']) {
    assert.ok(!real.misses.some(miss => miss.field === title), title)
  }
})
