// Strict answer capture for the homeowner self check-in.
// An answer is filed only when the homeowner's own words contain it. "Okay", "hm", a counter-question,
// silence or noise are not answers, and a model may not file anything the homeowner did not say.
// Pure functions, shared by the browser (voice call and typed chat) and the server (/api/customer-turn).

const NUMBERS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  null: 0, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
  dreizehn: 13, vierzehn: 14, fünfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20, dreißig: 30,
  vierzig: 40, fünfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90, hundert: 100,
}
const UNITS = { ein: 1, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9 }

/** Lower case, no punctuation, number words as digits, "2 to 3" / "2 bis 3" as "2-3". */
export function normalize(text) {
  let value = String(text || '').normalize('NFC').toLowerCase().replace(/[’‘`´]/g, "'")
  value = value.replace(/(\d),(\d)/g, '$1.$2').replace(/[–—]/g, '-')
  // German compounds such as "fünfundzwanzig".
  value = value.replace(/\b(ein|eins|zwei|drei|vier|fünf|sechs|sieben|acht|neun)und(zwanzig|dreißig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig)\b/g, (_, unit, ten) => String(UNITS[unit] + NUMBERS[ten]))
  value = value.replace(/[^\p{L}\p{N}\s<>.\-']/gu, ' ').replace(/(^|\s)[.\-']+|[.\-']+(?=\s|$)/g, ' ')
  value = value.split(/\s+/).filter(Boolean).map(word => word in NUMBERS ? String(NUMBERS[word]) : word).join(' ')
  return value.replace(/\b(\d+(?:\.\d+)?)\s*(?:-|to|bis|or|oder)\s*(\d+(?:\.\d+)?)\b/g, '$1-$2').trim()
}
const words = text => normalize(text).split(' ').filter(Boolean)

// Spoken non-answers. Phrases are matched as whole words after normalize().
const FILLER = ['hm', 'hmm', 'hmmm', 'mhm', 'mm', 'mmm', 'uh', 'uhm', 'um', 'umm', 'er', 'erm', 'ah', 'oh', 'äh', 'ähm', 'öh', 'öhm', 'eh',
  'ok', 'okay', 'okey', 'k', 'alright', 'all right', 'i see', 'aha', 'ach so', 'achso', 'also', 'naja', 'na ja', 'na', 'well', 'so', 'and',
  'gut', 'okay gut', 'alles klar', 'verstehe', 'understood', 'got it', 'let me think', 'moment', 'einen moment', 'warte', 'wait', 'hello', 'hallo',
  'thanks', 'thank you', 'danke', 'bitte', 'please', 'yes yes', 'ja ja', 'tja', 'hä', 'huh', 'sorry', 'pardon', 'entschuldigung']
const AFFIRM = ['yes', 'yeah', 'yep', 'yup', 'yes please', 'sure', 'of course', 'correct', 'right', 'that is right', "that's right", 'exactly',
  'absolutely', 'definitely', 'sounds good', 'that sounds good', 'ja', 'jawohl', 'jo', 'jep', 'ja klar', 'klar', 'genau', 'ja genau', 'richtig',
  'gerne', 'ja gerne', 'ja bitte', 'natürlich', 'auf jeden fall', 'stimmt', 'das stimmt', 'korrekt', 'klingt gut', 'das klingt gut', 'passt', 'das passt']
const NEGATE = ['no', 'nope', 'nah', 'not really', 'no thanks', 'no thank you', 'none', 'nothing', 'nothing else', 'not at all', 'nein', 'nee', 'nö', 'ne',
  'nicht wirklich', 'nein danke', 'eher nicht', 'gar nicht', 'nichts', 'nichts weiter', 'keine', 'kein']
const PHRASES = [...FILLER.map(text => [text, 'filler']), ...AFFIRM.map(text => [text, 'affirm']), ...NEGATE.map(text => [text, 'negate'])]
  .map(([text, kind]) => [normalize(text), kind]).sort((a, b) => b[0].length - a[0].length)

const UNKNOWN = /\b(i )?(don'?t|do not|dont) know\b|\bno idea\b|\bnot sure\b|\bno clue\b|\bskip\b|^pass$|\bweiss? (ich )?(es )?nicht\b|\bweiß (ich )?(es )?nicht\b|\bkeine ahnung\b|\bnicht sicher\b|\büberspringen\b/
const EXPLAIN = /\b(don'?t|do not) understand\b|what do you mean|what is that|what does that mean|\bexplain\b|^what$|^huh$|^sorry what|^pardon|^come again|say that again|\bwas (heißt|heisst|bedeutet|meinen sie|meinst du|ist das)\b|\bverstehe (ich )?(das )?nicht\b|\bwie bitte\b|\berklär|^was$|^hä$|noch ?mal\b/

/**
 * What kind of reply this is: 'explain' (did not understand), 'unknown' (does not know / skip), 'question' (a counter-question),
 * 'filler' (hm, okay, noise), 'affirm' (yes words only), 'negate' (no words only), or 'content' (real words that may hold an answer).
 */
export function classify(text) {
  const raw = String(text || '').trim()
  const value = normalize(raw)
  if (!value || value.replace(/[^\p{L}\p{N}]/gu, '').length < 1) return 'filler'
  if (EXPLAIN.test(value)) return 'explain'
  if (UNKNOWN.test(value)) return 'unknown'
  let rest = value, kinds = new Set()
  while (rest) {
    const hit = PHRASES.find(([phrase]) => rest === phrase || rest.startsWith(phrase + ' '))
    if (!hit) { kinds = null; break }
    kinds.add(hit[1]); rest = rest.slice(hit[0].length).trim()
  }
  if (/\?\s*$/.test(raw)) return kinds && !kinds.has('negate') && !kinds.has('affirm') ? 'filler' : 'question'
  if (kinds) return kinds.has('affirm') && kinds.has('negate') ? 'filler' : kinds.has('negate') ? 'negate' : kinds.has('affirm') ? 'affirm' : 'filler'
  if (value.replace(/[^\p{L}\p{N}]/gu, '').length < 2) return 'filler'
  return 'content'
}

export const isYesNo = item => (item?.options || []).length === 2 && (item.options || []).every(option => /^(yes|no)$/i.test(option))

/** The option texts an answer may use; labels (for example German) map to the canonical option at the same index. */
export function canonical(item, values) {
  const options = item?.options || [], labels = item?.labels || []
  const key = text => normalize(text)
  return [...new Set((values || []).map(value => {
    const index = [...options.map(key).entries(), ...labels.map(key).entries()].find(([, text]) => text === key(value))?.[0]
    return index === undefined ? undefined : options[index]
  }).filter(Boolean))]
}

// Two words count as the same when they are equal, or long and one letter apart, or one is a long prefix of the other
// (speech recognition writes "Monaten" for "Monate", "owners" for "owner").
function near(a, b) {
  if (a === b) return true
  if (a.length < 4 || b.length < 4) return false
  if (a.startsWith(b) || b.startsWith(a)) return Math.min(a.length, b.length) >= 4
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0, j = 0, edits = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue }
    if (++edits > 1) return false
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++ }
  }
  return edits + (a.length - i) + (b.length - j) <= 1
}

/** Which of the recent transcripts holds the quote (index into transcripts), or -1. Tolerant to case, punctuation and number words. */
export function findQuote(quote, transcripts) {
  const wanted = words(quote)
  if (!wanted.length) return -1
  let best = -1, bestShare = 0
  transcripts.forEach((transcript, index) => {
    const have = words(transcript)
    const found = wanted.filter(word => have.some(other => near(word, other))).length
    const share = found / wanted.length
    if (share >= bestShare && share > 0) { best = index; bestShare = share }
  })
  // Short quotes must match fully; longer ones may differ in one word out of four.
  return bestShare >= (wanted.length <= 3 ? 1 : .75) ? best : -1
}

const REASONS = {
  bad_option: options => 'The customer has not given this answer. values must be option texts from the agenda: ' + JSON.stringify(options) + '. Ask again.',
  empty: () => 'The customer has not given this answer. No value was given. Ask again.',
  no_quote: () => 'The customer has not given this answer. quote must hold the customer\'s own words that contain the answer. Ask again.',
  no_words: () => 'The customer has not given this answer: nothing from the customer was heard yet. Ask again and wait for their reply.',
  not_heard: heard => 'The customer has not given this answer. quote must be their exact words, and their recent words were: ' + JSON.stringify(heard) + '. If those words contain the answer, call record_answer again with that quote. If not, say plainly that you could not catch an answer and ask again. Never fill in an answer yourself.',
  filler: quote => 'The customer has not given this answer: ' + JSON.stringify(quote) + ' is a filler or an acknowledgement, not an answer to this question. Say plainly that you could not catch an answer and ask again, offering the choices once.',
  question: () => 'The customer has not given this answer: they asked a question. Answer it briefly and simply, then ask the item again.',
  explain: () => 'The customer has not given this answer: they did not understand. Explain the question in one simple sentence with an everyday example, then ask again.',
  unknown: () => 'The customer said they do not know or want to skip. Do not file an answer: call skip_item for this item.',
  mismatch: () => 'The customer has not given this answer: their words say the opposite of this value. Ask again.',
  confirm: values => 'Not filed yet: confidence is low. Read the answer back in one short sentence (for example "So that is ' + values.join(', ') + ', right?") and wait. Only when they confirm, call record_answer again with their confirming words as quote and confidence high.',
}

/**
 * Checks one record_answer call against what the homeowner actually said.
 * transcripts: the homeowner's last final transcripts (newest last), at most two are used.
 * pending: an answer read back earlier for confirmation ({ item_id, values }), if any.
 * Returns { ok: true, values, index } (index into the non-empty transcripts) or { ok: false, code, error }.
 * A low-confidence answer returns { ok: false, code: 'confirm', values, index }: read it back before filing.
 */
export function checkAnswer({ item, values, quote, confidence, transcripts = [], pending = null }) {
  const fail = (code, detail) => ({ ok: false, code, error: REASONS[code](detail) })
  if (!item || item.kind !== 'question') return { ok: false, code: 'not_question', error: 'This item is not a question.' }
  const raw = (Array.isArray(values) ? values : [values]).map(value => String(value ?? '').trim()).filter(Boolean)
  if (!raw.length) return fail('empty')
  let filed = raw
  if (item.options?.length) {
    filed = canonical(item, raw)
    if (filed.length !== raw.length || !filed.length || (item.type === 'Radio' && filed.length !== 1)) return fail('bad_option', item.options)
  }
  const said = String(quote || '').trim()
  if (!said) return fail('no_quote')
  const all = transcripts.map(text => String(text ?? '')).filter(text => text.trim())
  const recent = all.slice(-2)
  if (!recent.length) return fail('no_words')
  const index = findQuote(said, recent)
  if (index < 0) return fail('not_heard', recent.join(' / '))
  const kind = classify(said)
  const confirming = pending && pending.item_id === item.id && pending.values.length === filed.length && pending.values.every(value => filed.includes(value))
  // The whole sentence counts too: "I don't know if we own it" does not answer "do you own it", whatever part is quoted.
  const whole = classify(recent[index])
  if (['explain', 'unknown', 'question'].includes(whole) && !['affirm', 'negate'].includes(kind)) return fail(whole)
  if (kind === 'explain') return fail('explain')
  if (kind === 'unknown') return fail('unknown')
  if (kind === 'question') return fail('question')
  if (kind === 'filler') return fail('filler', said)
  if (kind === 'negate' && isYesNo(item) && filed[0] !== 'No') return fail('mismatch')
  if (kind === 'affirm' && isYesNo(item) && filed[0] !== 'Yes' && !confirming) return fail('mismatch')
  if (kind === 'affirm' && !(isYesNo(item) && filed[0] === 'Yes') && !confirming) return fail('filler', said)
  if (kind === 'negate' && item.options?.length && !isYesNo(item)) return fail('filler', said)
  if (String(confidence || '').toLowerCase() === 'low' && !confirming) return { ...fail('confirm', filed), values: filed, index: all.length - recent.length + index }
  return { ok: true, values: filed, index: all.length - recent.length + index }
}

/** Whether a model's "answer" for this reply may stand. The reply itself must hold an answer. */
export function replyCanAnswer(focus, message, values = []) {
  const kind = classify(message)
  if (kind === 'content') return true
  if (kind === 'affirm') return isYesNo(focus) && values.length === 1 && values[0] === 'Yes'
  if (kind === 'negate') return isYesNo(focus) ? values.length === 1 && values[0] === 'No' : !focus.options.length
  return false
}

/**
 * The homeowner's words a voice answer may rest on: their last two final transcripts since the call started.
 * A bare "yes" or "no" that already answered one question cannot answer a different one.
 * messages: the chat ({ from, text, segment }); used: { [segment]: item id it was filed for }.
 */
export function recentWords(messages, { since = 0, used = {}, itemId } = {}) {
  return messages.filter(message => message.from === 'you' && !('photo' in message) && Number.isInteger(message.segment) && message.segment >= since && String(message.text || '').trim())
    .slice(-2).filter(message => !(used[message.segment] && used[message.segment] !== itemId && ['affirm', 'negate'].includes(classify(message.text))))
    .map(message => ({ text: String(message.text), segment: message.segment }))
}

/** A short note for the model after repeated failed attempts on the same item. */
export const repeatNote = count => count >= 2 ? ' You have asked for this answer ' + count + ' times now. Offer them kindly to leave it open ("I don\'t know is completely fine") and call skip_item if they agree. Never guess.' : ''
