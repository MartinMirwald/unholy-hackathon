// Locale-aware number reading for meter readings, consumption and prices.
// Handles "48.312,7" (German), "48,312.7" (English), "48312.7", "2.700" and spoken
// English or German number words ("thirty-seven thousand nine hundred six",
// "siebenunddreißigtausendneunhundertsechs"). Also reads main fuse ratings such as
// "3x35A" or "drei mal fünfunddreißig Ampere".

const EN_UNITS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
}
const DE_UNITS = {
  null: 0, ein: 1, eins: 1, eine: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9,
  zehn: 10, elf: 11, zwölf: 12, dreizehn: 13, vierzehn: 14, fünfzehn: 15, sechzehn: 16, siebzehn: 17,
  achtzehn: 18, neunzehn: 19, zwanzig: 20, dreißig: 30, vierzig: 40, fünfzig: 50, sechzig: 60,
  siebzig: 70, achtzig: 80, neunzig: 90,
}

/**
 * Parse one written number. Decides the decimal separator from the shape of the string:
 * both separators present → the last one is the decimal mark; one separator followed by
 * exactly three digits (and no other separator kind) → thousands; otherwise decimal.
 * `locale` ('de' or 'en') only breaks the tie for a single group like "2.700" or "2,700".
 */
export function parseNumber(text, locale) {
  const match = String(text ?? '').match(/-?\d[\d.,'   ]*/)
  if (!match) return null
  let s = match[0].trim().replace(/[ '  ]/g, '').replace(/[.,]$/, '')
  const dots = (s.match(/\./g) || []).length
  const commas = (s.match(/,/g) || []).length
  if (dots && commas) {
    const decimal = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.'
    const thousands = decimal === ',' ? '.' : ','
    s = s.split(thousands).join('').replace(decimal, '.')
  } else if (dots + commas) {
    const sep = dots ? '.' : ','
    const groups = s.split(sep)
    const looksGrouped = groups.length > 2 || (groups.length === 2 && groups[1].length === 3)
    if (groups.length > 2) s = groups.join('')
    else if (looksGrouped) {
      // "2.700" is 2700 in German and 2.7 in English; "2,700" the other way round.
      const thousandsHere = sep === '.' ? locale !== 'en' : locale !== 'de'
      s = thousandsHere ? groups.join('') : groups.join('.')
    } else s = groups.join('.')
  }
  const value = Number(s)
  return Number.isFinite(value) ? value : null
}

function englishWords(text) {
  const words = text.toLowerCase().replace(/-/g, ' ').replace(/\band\b/g, ' ').split(/[^a-z]+/).filter(Boolean)
  let total = 0, current = 0, seen = false, decimals = ''
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    if (w in EN_UNITS) { current += EN_UNITS[w]; seen = true }
    else if (w === 'hundred' && seen) current = (current || 1) * 100
    else if (w === 'thousand' && seen) { total += (current || 1) * 1000; current = 0 }
    else if (w === 'million' && seen) { total += (current || 1) * 1e6; current = 0 }
    else if (w === 'point' && seen) {
      for (const d of words.slice(i + 1)) { if (d in EN_UNITS && EN_UNITS[d] < 10) decimals += EN_UNITS[d]; else break }
      break
    } else if (seen) break
  }
  if (!seen) return null
  return Number(String(total + current) + (decimals ? '.' + decimals : ''))
}

function germanBelowThousand(word) {
  if (!word) return 0
  const h = word.match(/^(.*?)hundert(.*)$/)
  if (h) return (h[1] ? germanBelowThousand(h[1]) : 1) * 100 + germanBelowThousand(h[2])
  if (word in DE_UNITS) return DE_UNITS[word]
  const u = word.match(/^(.+?)und(.+)$/)
  if (u && u[1] in DE_UNITS && u[2] in DE_UNITS) return DE_UNITS[u[1]] + DE_UNITS[u[2]]
  return NaN
}

function germanWords(text) {
  const word = text.toLowerCase().replace(/ss/g, 'ß').replace(/[\s-]+/g, '')
  if (!/^[a-zäöüß]+$/.test(word)) return null
  const [left, right] = word.includes('tausend') ? word.split('tausend') : [null, word]
  const value = (left === null ? 0 : (left ? germanBelowThousand(left) : 1) * 1000) + germanBelowThousand(right)
  return Number.isFinite(value) && (left !== null || right) ? value : null
}

/** Parse a spoken number in English or German words. Returns null when no number is found. */
export function parseSpokenNumber(text) {
  const t = String(text ?? '').toLowerCase()
  const en = englishWords(t.replace(/^.*?(?=\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b)/, ''))
  if (en != null) return en
  for (const token of t.split(/[^a-zäöüß-]+/)) {
    if (!/tausend|hundert|zig|ßig|zehn|^(?:ein|eins|zwei|drei|vier|fünf|sechs|sieben|acht|neun|elf|zwölf)$/.test(token)) continue
    const de = germanWords(token)
    if (de != null) return de
  }
  return null
}

/** Digits first, then spoken words. */
export function readNumber(text, locale) {
  return parseNumber(text, locale) ?? parseSpokenNumber(text)
}

/** Compare two readings, allowing for a missing decimal (48312.7 vs 48312). */
export function sameReading(a, b) {
  if (a == null || b == null) return false
  return Math.abs(Math.floor(Number(a)) - Math.floor(Number(b))) <= 1
}

const REGISTER = /\b(?:[12]\.8\.0|(?:one|two) point eight point (?:zero|oh)|(?:eins|zwei) komma acht komma null)\b/i

/**
 * Read a meter reading from a transcript line or photo text, e.g.
 * "Display says one point eight point zero, thirty-seven thousand nine hundred six" → { register: '1.8.0', value: 37906 }.
 * Returns null when the line names no register or has no number after it.
 */
export function meterReading(text, locale) {
  const t = String(text ?? '')
  const match = t.match(REGISTER)
  if (!match) return null
  const register = /^(?:2|two|zwei)/i.test(match[0]) ? '2.8.0' : '1.8.0'
  const rest = t.slice(match.index + match[0].length)
  const value = parseNumber(rest, locale) ?? parseSpokenNumber(rest)
  return value == null ? null : { register, value }
}

const FUSE_RATING = new RegExp(
  '(?<![\\p{L}\\d])(?<!\\d[.,])(1|3|one|three|ein|eins|drei)\\s*(?:[x×*]|mal|by|times)\\s*' +
  '(\\d+|\\p{L}+(?:[\\s-]+\\p{L}+)*?)\\s*(?:amperes?|amps?|a)(?![\\p{L}\\d])', 'giu')
const PHASE_WORDS = { one: 1, ein: 1, eins: 1, three: 3, drei: 3 }

function fuseAmps(raw) {
  if (/^\d+$/.test(raw)) return Number(raw)
  raw = raw.replace(/^a\s+(?=hundred|thousand)/i, 'one ')
  const words = raw.toLowerCase().split(/[\s-]+/)
  const english = words.every((w) => w in EN_UNITS || ['hundred', 'thousand', 'and'].includes(w))
  return english ? englishWords(raw.toLowerCase()) : germanWords(raw)
}

/**
 * Read a fuse rating (phases × amps) from a transcript line or photo text, e.g.
 * "drei mal fünfunddreißig Ampere" or "3x35A" → { phases: 3, amps: 35 }.
 * Needs a phase count (1 or 3), a separator (x, ×, *, mal, by, times) and an amp unit, in that order.
 * Returns null otherwise (no unit, other phase counts, cable sizes like "4x35 mm²", 0 A). First valid rating wins.
 * The caller decides whether it is the main fuse (a wallbox circuit reads the same).
 */
export function fuseRating(text) {
  for (const match of String(text ?? '').matchAll(FUSE_RATING)) {
    const amps = fuseAmps(match[2])
    if (Number.isInteger(amps) && amps > 0) return { phases: PHASE_WORDS[match[1].toLowerCase()] ?? Number(match[1]), amps }
  }
  return null
}
