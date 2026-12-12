// Login and language review: one counting rule for every screen, and the check-in's question after an EN/DE switch.
import assert from 'node:assert/strict'
import test from 'node:test'
import AdmZip from 'adm-zip'
import { flattenChecklist, review } from '../public/visit.mjs'
import { answered, counts, toCheckItems } from '../public/home.mjs'

// customer.mjs registers browser listeners when it loads; give it stand-ins.
globalThis.document ||= { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }
globalThis.window ||= globalThis
const { agenda, reaskOpenQuestion } = await import('../public/customer.mjs')

const zip = new AdmZip(new URL('../2026_12_11_munich_csse_Hackathon/data_reonic_.zip', import.meta.url).pathname)
const checklist = JSON.parse(zip.readAsText(zip.getEntries().find(entry => entry.entryName.endsWith('checklist.example.en.json'))))
const fields = flattenChecklist(checklist)

test('one counting rule: fields, not unique titles, the same for Review, Checklist and Overview', () => {
  // Two copies of one question (asked in two blocks) and a signature: the copies count twice, the signature never.
  const item = (id, title, status, type = 'Text') => ({ id, title, status, type })
  const result = { items: [
    item('a1', 'Same question', 'needs human'), item('a2', 'Same question', 'needs human'),
    item('b', 'Clash', 'conflict'), item('c1', 'Open one', 'missing'), item('c2', 'Open one', 'missing'),
    item('d', 'Done', 'filled'), item('s', 'Signature', 'missing', 'Signature'),
  ] }
  assert.deepEqual(counts(result), { total: 6, filled: 1, toCheck: 3, open: 2, conflicts: 1 })
  assert.equal(toCheckItems(result).length, counts(result).toCheck, 'the customer list stores the same number')
  assert.deepEqual(answered(result), { filled: 1, total: 6 })
  // On the real checklist: every field is in exactly one of answered, to check, still open.
  const real = review(fields, {})
  const tally = counts(real)
  assert.equal(tally.filled + tally.toCheck + tally.open, tally.total)
  assert.equal(tally.total, real.items.filter(entry => entry.type !== 'Signature').length)
  // Duplicated titles exist in this checklist, so the old unique-title rule really gave other numbers.
  const titles = real.items.filter(entry => entry.type !== 'Signature').map(entry => entry.title)
  assert.ok(new Set(titles).size < titles.length)
})

function checkIn(lang = 'en') {
  const state = { name: 'Weber', segments: [], extracted: { facts: [] }, customer: { messages: [], focus: null, answered: [], skipped: [], finished: false, voice: false, lang, started: true, repeats: {}, confirm: null } }
  const result = review(fields, state)
  const first = agenda(result, lang).find(item => item.kind === 'question')
  state.customer.focus = first.id
  state.customer.messages.push({ from: 'copilot', text: first.ask })
  return { state, ctx: { state: () => state, result: () => result }, first }
}

test('after an EN/DE switch the unanswered question is asked again in the new language, once', () => {
  const { state, ctx, first } = checkIn('en')
  state.customer.lang = 'de'
  assert.equal(reaskOpenQuestion(ctx), true)
  const german = agenda(ctx.result(), 'de').find(item => item.id === first.id)
  assert.equal(state.customer.messages.at(-1).text, german.ask)
  assert.notEqual(german.ask, first.ask)
  assert.equal(reaskOpenQuestion(ctx), false, 'not twice')
})

test('no re-ask once the homeowner has answered, when finished, or during a call', () => {
  for (const change of [
    customer => customer.messages.push({ from: 'you', text: 'Yes' }),
    customer => { customer.finished = true },
    customer => { customer.calling = 'live' },
    customer => { customer.started = false },
  ]) {
    const { state, ctx } = checkIn('en')
    change(state.customer)
    state.customer.lang = 'de'
    const before = state.customer.messages.length
    assert.equal(reaskOpenQuestion(ctx), false)
    assert.equal(state.customer.messages.length, before)
  }
})
