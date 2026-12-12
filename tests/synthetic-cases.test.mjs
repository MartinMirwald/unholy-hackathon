import test from 'node:test'
import assert from 'node:assert/strict'
import AdmZip from 'adm-zip'
import { caseVisit, labelledPhoto, reonicCases, review, runSuite } from '../public/visit.mjs'
import { syntheticCases, syntheticVisits, withSyntheticSuite } from '../public/synthetic-cases.mjs'

const data = new AdmZip(new URL('../2026_12_11_munich_csse_Hackathon/data_reonic_.zip', import.meta.url).pathname)
const archive = name => JSON.parse(data.readAsText('data_reonic_big_hack/' + name))
const checklist = archive('checklist.example.en.json')
const fields = checklist.blocks.flatMap(block => block.segments.flatMap(segment => segment.items.map(item => ({ ...item, section: segment.name, block: block.name }))))
const titles = new Set(fields.map(field => field.title))
const producible = new Set(['cabinet', 'meter-mismatch', 'fuse-rating', 'photo-fuse', 'photo-meter', 'photo-cabinet'])
const offline = () => runSuite(fields, undefined, undefined, undefined, [caseVisit(reonicCases[0], archive('transcript-1.json').segments)])

test('every synthetic case is labelled as invented and uses real label indices', () => {
  assert.equal(syntheticCases.length, 13)
  for (const c of syntheticCases) {
    assert.equal(c.synthetic, true, c.id)
    assert.match(c.id, /^synthetic-/)
    assert.match(c.name, /\(synthetic\)/)
    assert.ok(['de', 'en'].includes(c.language))
    assert.ok(c.photos.every(index => labelledPhoto(index)), c.id)
    for (const title of Object.keys(c.expected)) assert.ok(titles.has(title), title)
    for (const id of [...c.actions, ...c.noActions]) assert.ok(producible.has(id), id)
    assert.doesNotMatch(c.name + c.why, /real (visit|photo|customer)/i)
  }
  assert.ok(syntheticCases.some(c => c.language === 'de') && syntheticCases.some(c => c.language === 'en'))
})

test('synthetic suite is appended and leaves the existing suites untouched', async () => {
  const before = await offline()
  const after = withSyntheticSuite(await offline(), fields)
  assert.equal(after.suites.length, before.suites.length + 1)
  assert.deepEqual(after.suites.slice(0, before.suites.length), before.suites)
  assert.deepEqual(after.sample, before.sample)
  const last = after.suites.at(-1)
  assert.equal(last.synthetic, true)
  assert.match(last.label, /Synthetic/)
})

test('synthetic suite score and known misses are pinned', () => {
  const suite = withSyntheticSuite({ suites: [] }, fields).suites[0]
  assert.equal(suite.visits, 13)
  assert.equal(suite.fields, 24)
  assert.equal(suite.correct, 22)
  assert.deepEqual(suite.misses.map(miss => [miss.visit, miss.field]), [
    ['synthetic-cabinet-full-de', 'Meter cabinet replacement'],
    ['synthetic-cabinet-full-de', 'Meter change needed?'],
  ])
})

test('results are deterministic', () => {
  assert.deepEqual(withSyntheticSuite({ suites: [] }, fields), withSyntheticSuite({ suites: [] }, fields))
})

test('no raised action tells the reader to open the HAK or remove a seal', () => {
  const unsafe = /open (the|it)|aufmachen|öffnen|Plombe/i
  const negated = /(never|not|don't|do not|nicht|niemals) (to )?(open|öffnen|aufmachen)|Plombe nicht/i
  for (const visit of syntheticVisits()) {
    for (const action of review(fields, visit).actions) {
      for (const text of [action.title.en, action.title.de, action.description.en, action.description.de]) {
        if (unsafe.test(text)) assert.match(text, negated, visit.id + ': ' + text)
      }
    }
  }
})
