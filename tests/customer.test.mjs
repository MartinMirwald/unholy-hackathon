import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import AdmZip from 'adm-zip'
import { flattenChecklist, review, exportChecklist } from '../public/visit.mjs'

// customer.mjs registers a browser listener when it loads; give it a stand-in document.
globalThis.document = { addEventListener() {}, querySelector: () => null }
const { agenda, localTurn } = await import('../public/customer.mjs')

const zip = new AdmZip(await readFile(new URL('../2026_12_11_munich_csse_Hackathon/data_reonic_.zip', import.meta.url)))
const checklist = JSON.parse(zip.readAsText(zip.getEntries().find(entry => entry.entryName.endsWith('checklist.example.en.json'))))
const fields = flattenChecklist(checklist)
const empty = review(fields, {})

test('customer mode asks a homeowner only what a homeowner can answer, each question once, then five safe photos', () => {
  const list = agenda(empty)
  const questions = list.filter(item => item.kind === 'question'), photos = list.filter(item => item.kind === 'photo')
  assert.equal(new Set(questions.map(item => item.title)).size, questions.length)
  assert.ok(questions.length >= 10 && questions.length <= 18)
  assert.ok(!questions.some(item => /14a|control box|fuse|cabinet|signature|date of birth|scaffold/i.test(item.title)))
  assert.equal(photos.length, 5)
  assert.ok(!photos.some(item => /tile|scaffold|penetration|power of attorney/i.test(item.title)))
  assert.match(photos.find(item => /meter cabinet/i.test(item.title)).words, /do not touch/)
})

test('the local assistant explains, accepts "I don\'t know" without an answer, and never guesses between options', () => {
  const list = agenda(empty)
  const focus = list.find(item => /Ownership/.test(item.title)), next = list[list.indexOf(focus) + 1]
  assert.equal(localTurn({ focus, next, message: 'what do you mean?' }).intent, 'clarify')
  const unknown = localTurn({ focus, next, message: 'I don\'t know' })
  assert.equal(unknown.intent, 'unknown'); assert.deepEqual(unknown.values, [])
  assert.deepEqual(localTurn({ focus, next, message: 'Owner only' }).values, ['Owner only'])
  assert.equal(localTurn({ focus, next, message: 'we are owners' }).intent, 'clarify')
  const yesNo = list.find(item => item.options.length === 2 && item.options.includes('Yes'))
  assert.deepEqual(localTurn({ focus: yesNo, next, message: 'yes please' }).values, ['Yes'])
  assert.equal(localTurn({ focus: yesNo, next: null, message: 'no' }).say.includes('Send to my installer'), true)
})

test('a customer answer lands in the same checklist with the customer\'s own words as evidence; skipped items stay missing', () => {
  const list = agenda(empty)
  const timeline = list.find(item => /When should the project/.test(item.title)), size = list.find(item => /Desired system size/.test(item.title))
  const segments = [
    { timeSeconds: null, speaker: 'Copilot', text: 'When would you like the work to be done?' },
    { timeSeconds: null, speaker: 'Homeowner', text: 'In spring, so in 4-6 months', reference: 'Customer self-check' },
  ]
  const extracted = { facts: [{ id: timeline.id, values: ['In 4-6 months'], segment: 1, confidence: .85, basis: 'stated' }], speakers: [{ speaker: 'Homeowner', role: 'homeowner' }, { speaker: 'Copilot', role: 'consultant' }], promises: [], personCheck: -1, photoMentions: [] }
  const result = review(fields, { segments, extracted })
  const item = result.items.find(entry => entry.id === timeline.id)
  assert.equal(item.status, 'filled')
  assert.deepEqual(item.values, ['In 4-6 months'])
  assert.match(item.evidence[0].label, /Customer self-check/)
  assert.equal(item.evidence[0].quote, 'In spring, so in 4-6 months')
  assert.equal(result.items.find(entry => entry.id === size.id).status, 'missing')
  assert.equal(exportChecklist(result).items[timeline.id].status, 'filled')
  assert.ok(result.items.filter(entry => entry.type === 'Signature').every(entry => !entry.values.length))
})
