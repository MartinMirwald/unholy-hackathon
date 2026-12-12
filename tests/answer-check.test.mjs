import assert from 'node:assert/strict'
import test from 'node:test'
import { checkAnswer, classify, findQuote, normalize, recentWords, replyCanAnswer } from '../public/answer-check.mjs'

const yesNo = { kind: 'question', id: 'smart', type: 'Radio', options: ['Yes', 'No'], labels: ['Ja', 'Nein'] }
const size = { kind: 'question', id: 'size', type: 'Radio', options: ['< 5 kWp', '5-7 kWp', '7-10 kWp', '10-15 kWp', 'As much as possible'] }
const when = { kind: 'question', id: 'when', type: 'Radio', options: ['As soon as possible', 'In 2-3 months', 'In 4-6 months', 'In 6-12 months'], labels: ['So bald wie möglich', 'In 2-3 Monaten', 'In 4-6 Monaten', 'In 6-12 Monaten'] }
const water = { kind: 'question', id: 'water', type: 'Checkbox', options: ['Hot water storage tank', 'Instantaneous water heater'] }
const where = { kind: 'question', id: 'meter', type: 'Freetext', options: [] }
const photo = { kind: 'photo', id: 'roof', options: [] }

test('fillers and acknowledgements are not answers, in English and German', () => {
  for (const text of ['okay', 'Okay.', 'ok', 'hm', 'Hmm...', 'mhm', 'äh', 'ähm', 'also', 'naja', 'alles klar', '', '  ', '...', 'thank you']) assert.equal(classify(text), 'filler', text)
  for (const text of ['yes', 'Yes, that sounds good.', 'ja', 'ja klar', 'Ja, genau.', 'genau', 'richtig', 'sure']) assert.equal(classify(text), 'affirm', text)
  for (const text of ['no', 'Nein danke', 'nee', 'nichts', 'nothing else']) assert.equal(classify(text), 'negate', text)
  assert.equal(classify('Was heißt das?'), 'explain')
  assert.equal(classify('what do you mean?'), 'explain')
  assert.equal(classify('Ich weiß es nicht'), 'unknown')
  assert.equal(classify('no idea'), 'unknown')
  assert.equal(classify('Do I need a battery?'), 'question')
  assert.equal(classify('No, we rent it'), 'content')
  assert.equal(classify('im Keller neben der Treppe'), 'content')
})

test('numbers are compared as digits, whether spoken as words or written', () => {
  assert.equal(normalize('zwei bis drei Monate'), '2-3 monate')
  assert.equal(normalize('two to three months'), '2-3 months')
  assert.equal(normalize('fünfundzwanzig kWp'), '25 kwp')
  assert.ok(findQuote('in zwei bis drei Monaten', ['Hm.', 'Ich denke in 2 bis 3 Monaten.']) === 1)
  assert.ok(findQuote('seven to ten', ['about 7-10 I guess']) === 0)
})

test('a filler is refused for a question that is not yes/no, and nothing is filed', () => {
  const check = checkAnswer({ item: size, values: ['5-7 kWp'], quote: 'okay', confidence: 'high', transcripts: ['Okay.'] })
  assert.equal(check.ok, false)
  assert.equal(check.code, 'filler')
  assert.match(check.error, /has not given this answer/)
  // "yes" to a question with several options is not an answer either.
  assert.equal(checkAnswer({ item: size, values: ['5-7 kWp'], quote: 'yes', confidence: 'high', transcripts: ['Yes.'] }).code, 'filler')
})

test('German fillers are refused too, and "ja" only answers a yes/no question', () => {
  assert.equal(checkAnswer({ item: when, values: ['In 2-3 months'], quote: 'ja', confidence: 'high', transcripts: ['Ja.'] }).ok, false)
  assert.equal(checkAnswer({ item: when, values: ['In 2-3 months'], quote: 'mhm genau', confidence: 'high', transcripts: ['Mhm, genau.'] }).ok, false)
  assert.equal(checkAnswer({ item: where, values: ['ähm'], quote: 'ähm', confidence: 'high', transcripts: ['Ähm...'] }).ok, false)
  const yes = checkAnswer({ item: yesNo, values: ['Yes'], quote: 'ja klar', confidence: 'high', transcripts: ['Ja klar.'] })
  assert.equal(yes.ok, true); assert.deepEqual(yes.values, ['Yes'])
  // A German label maps to the English option that is filed.
  assert.deepEqual(checkAnswer({ item: yesNo, values: ['Nein'], quote: 'nein', confidence: 'high', transcripts: ['Nein.'] }).values, ['No'])
  // "ja" cannot be filed as No.
  assert.equal(checkAnswer({ item: yesNo, values: ['No'], quote: 'ja', confidence: 'high', transcripts: ['Ja'] }).code, 'mismatch')
})

test('a quote the homeowner never said is refused; the real words are given back to the model', () => {
  const check = checkAnswer({ item: size, values: ['7-10 kWp'], quote: 'about eight kilowatt peak', confidence: 'high', transcripts: ['Okay.'] })
  assert.equal(check.ok, false)
  assert.equal(check.code, 'not_heard')
  assert.match(check.error, /Okay\./)
  assert.equal(checkAnswer({ item: size, values: ['7-10 kWp'], quote: 'eight', confidence: 'high', transcripts: [] }).code, 'no_words')
  assert.equal(checkAnswer({ item: size, values: ['7-10 kWp'], quote: '', confidence: 'high', transcripts: ['about eight'] }).code, 'no_quote')
})

test('a valid quote files the exact option, tolerant to punctuation, case and number words', () => {
  const check = checkAnswer({ item: when, values: ['In 2-3 months'], quote: 'in two to three months', confidence: 'high', transcripts: ['Hello?', 'In 2 to 3 months, please.'] })
  assert.equal(check.ok, true)
  assert.deepEqual(check.values, ['In 2-3 months'])
  assert.equal(check.index, 1)
  assert.deepEqual(checkAnswer({ item: water, values: ['Hot water storage tank', 'Instantaneous water heater'], quote: 'we have both a tank and an instant heater', confidence: 'medium', transcripts: ['We have both, a tank and an instant heater.'] }).values.length, 2)
  assert.equal(checkAnswer({ item: where, values: ['in the basement'], quote: 'in the basement', confidence: 'high', transcripts: ['In the basement.'] }).ok, true)
  // A plain "no" is an informative answer to an open question such as "anything else?".
  assert.equal(checkAnswer({ item: where, values: ['nothing else'], quote: 'nothing else', confidence: 'high', transcripts: ['Nothing else.'] }).ok, true)
})

test('only the last two transcripts count, and options must exist', () => {
  assert.equal(checkAnswer({ item: size, values: ['5-7 kWp'], quote: 'five to seven kwp', confidence: 'high', transcripts: ['5 to 7 kWp', 'hm', 'okay'] }).code, 'not_heard')
  assert.equal(checkAnswer({ item: size, values: ['Huge'], quote: 'huge', confidence: 'high', transcripts: ['huge'] }).code, 'bad_option')
  assert.equal(checkAnswer({ item: size, values: ['5-7 kWp', '7-10 kWp'], quote: '5 to 10', confidence: 'high', transcripts: ['5 to 10'] }).code, 'bad_option')
  assert.equal(checkAnswer({ item: photo, values: ['x'], quote: 'x', transcripts: ['x'] }).ok, false)
})

test('counter-questions and "I don\'t know" are never filed', () => {
  assert.equal(checkAnswer({ item: size, values: ['5-7 kWp'], quote: 'how big is normal?', confidence: 'high', transcripts: ['How big is normal?'] }).code, 'question')
  assert.equal(checkAnswer({ item: where, values: ['weiß ich nicht'], quote: 'weiß ich nicht', confidence: 'high', transcripts: ['Weiß ich nicht.'] }).code, 'unknown')
  // Quoting only part of a sentence does not hide that the sentence was a doubt or a question.
  assert.equal(checkAnswer({ item: where, values: ['in the basement'], quote: 'in the basement', confidence: 'high', transcripts: ['I don\'t know if it is in the basement'] }).code, 'unknown')
  assert.equal(checkAnswer({ item: where, values: ['in the basement'], quote: 'in the basement', confidence: 'high', transcripts: ['Is it in the basement?'] }).code, 'question')
})

test('low confidence is read back first; a "yes" to the read-back then files it', () => {
  const first = checkAnswer({ item: size, values: ['7-10 kWp'], quote: 'about eight', confidence: 'low', transcripts: ['About eight, I think.'] })
  assert.equal(first.ok, false); assert.equal(first.code, 'confirm'); assert.deepEqual(first.values, ['7-10 kWp'])
  assert.match(first.error, /Read the answer back/)
  const pending = { item_id: 'size', values: ['7-10 kWp'] }
  const confirmed = checkAnswer({ item: size, values: ['7-10 kWp'], quote: 'yes', confidence: 'high', transcripts: ['About eight, I think.', 'Yes.'], pending })
  assert.equal(confirmed.ok, true)
  // Without the read-back, the same "yes" is not an answer.
  assert.equal(checkAnswer({ item: size, values: ['7-10 kWp'], quote: 'yes', confidence: 'high', transcripts: ['About eight, I think.', 'Yes.'] }).ok, false)
  // A read-back for a different value does not count.
  assert.equal(checkAnswer({ item: size, values: ['10-15 kWp'], quote: 'yes', confidence: 'high', transcripts: ['Yes.'], pending }).ok, false)
})

test('a bare "yes" that already answered one question cannot answer the next one', () => {
  const messages = [{ from: 'copilot', text: 'Hi' }, { from: 'you', text: 'Yes.', segment: 3 }, { from: 'you', text: 'Photo taken', photo: 'x' }]
  assert.deepEqual(recentWords(messages, { since: 0, used: {}, itemId: 'b' }).map(entry => entry.text), ['Yes.'])
  assert.deepEqual(recentWords(messages, { since: 0, used: { 3: 'a' }, itemId: 'b' }), [])
  assert.deepEqual(recentWords(messages, { since: 4, used: {}, itemId: 'b' }), [])
  // Real content may answer several questions at once.
  assert.equal(recentWords([{ from: 'you', text: 'We own it and live there', segment: 1 }], { used: { 1: 'a' }, itemId: 'b' }).length, 1)
})

test('the server guard keeps a model answer only when the reply holds it', () => {
  assert.equal(replyCanAnswer(size, 'okay', ['5-7 kWp']), false)
  assert.equal(replyCanAnswer(size, 'about six', ['5-7 kWp']), true)
  assert.equal(replyCanAnswer(yesNo, 'yes', ['Yes']), true)
  assert.equal(replyCanAnswer(yesNo, 'yes', ['No']), false)
  assert.equal(replyCanAnswer(where, 'no', ['no']), true)
  assert.equal(replyCanAnswer(where, 'okay', ['okay']), false)
  assert.equal(replyCanAnswer(where, 'Was heißt das?', ['?']), false)
})
