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

test('typed replies are strict too: fillers, "yes" to a choice and counter-questions are never filed', () => {
  const list = agenda(empty)
  const size = list.find(item => /Desired system size/.test(item.title)), where = list.find(item => /Meter location/.test(item.title))
  const next = list[1]
  for (const message of ['okay', 'hm', 'yes', 'ja', 'mhm genau']) {
    const turn = localTurn({ focus: size, next, message })
    assert.equal(turn.intent, 'clarify', message); assert.deepEqual(turn.values, [])
    assert.match(turn.say, /could not catch an answer/)
  }
  for (const message of ['okay', 'yes', 'ähm']) assert.equal(localTurn({ focus: where, next, message }).intent, 'clarify', message)
  assert.deepEqual(localTurn({ focus: where, next, message: 'In the basement' }).values, ['In the basement'])
  assert.equal(localTurn({ focus: size, next, message: 'Do I need a battery?' }).intent, 'smalltalk')
  // The choices are offered once; on the second repeat "I don't know" is offered.
  assert.match(localTurn({ focus: size, next, message: 'okay', repeats: 0 }).say, /The choices are/)
  assert.doesNotMatch(localTurn({ focus: size, next, message: 'okay', repeats: 1 }).say, /The choices are/)
  assert.match(localTurn({ focus: size, next, message: 'okay', repeats: 1 }).say, /I don’t know/)
})

test('an interpreted answer is read back before it is filed; ambiguous numbers are asked again', () => {
  const list = agenda(empty)
  const size = list.find(item => /Desired system size/.test(item.title)), when = list.find(item => /When should the project/.test(item.title)), next = list[1]
  const eight = localTurn({ focus: size, next, message: 'about 8 kWp' })
  assert.equal(eight.intent, 'confirm'); assert.deepEqual(eight.values, ['7-10 kWp']); assert.match(eight.say, /Is that right/)
  assert.equal(localTurn({ focus: size, next, message: 'yes', confirm: { values: ['7-10 kWp'] } }).intent, 'answer')
  assert.deepEqual(localTurn({ focus: size, next, message: 'yes', confirm: { values: ['7-10 kWp'] } }).values, ['7-10 kWp'])
  assert.equal(localTurn({ focus: size, next, message: 'no', confirm: { values: ['7-10 kWp'] } }).intent, 'clarify')
  // 7 sits on the border of two ranges: never guess.
  assert.equal(localTurn({ focus: size, next, message: '7 kWp' }).intent, 'clarify')
  assert.deepEqual(localTurn({ focus: when, next, message: 'in 2 to 3 months' }).values, ['In 2-3 months'])
  assert.equal(localTurn({ focus: when, next, message: 'asap' }).intent, 'confirm')
})

test('German: questions, options and photo prompts are translated; German replies file the English option', () => {
  const list = agenda(empty, 'de')
  const owner = list.find(item => /Ownership/.test(item.title)), when = list.find(item => /When should the project/.test(item.title)), size = list.find(item => /Desired system size/.test(item.title))
  const smart = list.find(item => /smart energy/.test(item.title)), where = list.find(item => /Meter location/.test(item.title))
  assert.equal(owner.ask, 'Gehört Ihnen das Haus, und wohnen Sie selbst darin?')
  assert.deepEqual(smart.labels, ['Ja', 'Nein'])
  assert.ok(list.filter(item => item.kind === 'question').every(item => item.ask && !/customer/i.test(item.ask)))
  assert.match(list.find(item => /meter cabinet/i.test(item.title)).words, /fassen Sie bitte nichts/)
  assert.ok(list.filter(item => item.kind === 'photo').every(item => /[äöüß]|Ihr|den/.test(item.words)))
  assert.deepEqual(localTurn({ focus: smart, next: null, message: 'Ja, gerne', lang: 'de' }).values, ['Yes'])
  assert.match(localTurn({ focus: smart, next: null, message: 'Ja', lang: 'de' }).say, /An meinen Installateur senden/)
  assert.deepEqual(localTurn({ focus: owner, next: size, message: 'Eigentümer und selbst bewohnt', lang: 'de' }).values, ['Owner and primary residence'])
  assert.deepEqual(localTurn({ focus: when, next: size, message: 'in zwei bis drei Monaten', lang: 'de' }).values, ['In 2-3 months'])
  assert.equal(localTurn({ focus: when, next: size, message: 'Ich weiß nicht', lang: 'de' }).intent, 'unknown')
  const explain = localTurn({ focus: size, next: when, message: 'Was heißt das?', lang: 'de' })
  assert.equal(explain.intent, 'clarify'); assert.match(explain.say, /Kilowatt-Peak/); assert.match(explain.say, /Zur Auswahl stehen/)
  const unclear = localTurn({ focus: size, next: when, message: 'ja', lang: 'de' })
  assert.equal(unclear.intent, 'clarify'); assert.match(unclear.say, /Das habe ich leider nicht verstanden\. Können Sie es bitte noch einmal sagen\?/)
  assert.deepEqual(localTurn({ focus: where, next: null, message: 'im Keller neben der Treppe', lang: 'de' }).values, ['im Keller neben der Treppe'])
  assert.equal(localTurn({ focus: where, next: null, message: 'okay', lang: 'de' }).intent, 'clarify')
})

test('review round: German wording, shared bounds named both, and the read-back always in the app\'s own words', () => {
  const de = agenda(empty, 'de')
  assert.equal(de.find(item => /When should the project/.test(item.title)).ask, 'Wann soll die Anlage ungefähr installiert werden?')
  assert.ok(de.find(item => /Tile type/.test(item.title)).labels.includes('Etwas anderes'))
  assert.match(de.find(item => /roof surfaces/.test(item.title)).words, /^ein Foto von Ihrem Dach/)
  assert.match(de.find(item => /heating system/.test(item.title)).words, /^ein Foto von Ihrer Heizung \(dem Heizkessel\)/)
  assert.match(de.find(item => /Desired system size/.test(item.title)).help, /etwa 5 bis 10 kWp/)
  assert.ok(de.every(item => !/, oder/.test([item.ask, item.help, item.words].join(' '))))
  const size = agenda(empty).find(item => /Desired system size/.test(item.title))
  const seven = localTurn({ focus: size, next: null, message: '7 kWp' })
  assert.equal(seven.intent, 'clarify'); assert.deepEqual(seven.choices, ['5-7 kWp', '7-10 kWp']); assert.match(seven.say, /5-7 kWp” or “7-10 kWp/)
  assert.match(localTurn({ focus: size, next: null, message: 'sieben kilowatt', lang: 'de' }).say, /Meinen Sie „5-7 kWp“ oder „7-10 kWp“\?/)
  // "okay" never skips a question, whatever a model might say.
  assert.equal(localTurn({ focus: size, next: null, message: 'okay' }).intent, 'clarify')
  // A read-back is only settled by a clear yes; "okay" is not one.
  assert.equal(localTurn({ focus: size, next: null, message: 'okay', confirm: { values: ['7-10 kWp'] } }).intent, 'clarify')
  assert.equal(localTurn({ focus: size, next: null, message: 'ja', confirm: { values: ['7-10 kWp'] }, lang: 'de' }).intent, 'answer')
})

test('check-in share: questions and photos from the agenda, the consultant covers the rest of the checklist', async () => {
  const { checkInShare } = await import('../public/customer-agenda.mjs')
  const share = checkInShare(empty)
  const list = agenda(empty)
  assert.equal(share.questions, list.filter(item => item.kind === 'question').length)
  assert.equal(share.photos, list.filter(item => item.kind === 'photo').length)
  assert.equal(share.total, empty.items.filter(item => item.type !== 'Signature').length)
  assert.ok(share.consultant > 0 && share.consultant < share.total)
})
