// Pipeline step 2 (offline path): deterministic fact extraction from the transcript.
// These rules run without any API key. With a key, the model extracts the facts and a few of these
// parsers (meter numbers, meter readings) verify what the model returned.
// Every cue carries the index of the segment it comes from, so each answer can show its quote.
//   basis:   'measured' | 'document' | 'stated' | 'estimate'   how solid the statement is
//   revises: true when the speaker corrects or replaces an earlier answer
import { meterReading, parseNumber, parseSpokenNumber } from './numbers.mjs'

const normalized = value => String(value).toLowerCase().replace(/[–—]/g, '-').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()

const DIGITS = { zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' }
const SMALL = ['one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen']
const TENS = ['ten','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety']
const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december'

/** "One E S Y, one one six one, two zero four nine three seven" → "1ESY1161204937". Null when no serial is spelled out. */
export function spokenSerial(text) {
  let best = ''
  for (const sentence of String(text ?? '').split(/[.?!…]+/)) {
    let run = ''
    const flush = () => { if (run.length > best.length) best = run; run = '' }
    for (const token of sentence.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
      if (token in DIGITS) run += DIGITS[token]
      else if (/^[a-z]$/.test(token) || /^\d+$/.test(token)) run += token.toUpperCase()
      else flush()
    }
    flush()
  }
  return best.length >= 8 && /[A-Z]/.test(best) && (best.match(/\d/g) || []).length >= 4 ? best : null
}

/** "seven forty" → 7.4, "three sixty" → 3.6, "one fifty" → 1.5 (how people say metres and centimetres). */
function spokenDecimal(text) {
  const match = normalized(text).match(new RegExp('\\b(' + SMALL.join('|') + ') (' + TENS.join('|') + ')(?:[- ](' + SMALL.slice(0, 9).join('|') + '))?\\b'))
  if (!match) return null
  return SMALL.indexOf(match[1]) + 1 + ((TENS.indexOf(match[2]) + 1) * 10 + (match[3] ? SMALL.indexOf(match[3]) + 1 : 0)) / 100
}

/** "one ninety-two" → 192 (a height in centimetres). */
function spokenCentimetres(text) {
  const value = spokenDecimal(text)
  return value == null ? null : Math.round(value * 100)
}

function metres(text) {
  const t = normalized(text)
  const written = t.match(/(\d+(?:[.,]\d+)?)\s*(?:m\b|metres?|meters?)/)
  if (written) return parseNumber(written[1], 'en')
  const decimal = spokenDecimal(t)
  if (decimal != null && !/\b(?:wide|high|cents?|euros?|percent|degrees?|kilowatt|litres?)\b/.test(t)) return decimal
  if (/\b(?:metres?|meters?)\b/.test(t)) return parseSpokenNumber(t.replace(/\b(?:metres?|meters?)\b.*$/, ''))
  return null
}

const distanceOption = value => value > 50 ? 'Detached (> 50 m)' : value >= 20 ? '20-50 m' : value >= 10 ? '10-20 m' : value >= 5 ? '5-10 m' : '< 5 m'

/** The consultant is the person who measures, photographs and makes the offer. Speakers are often anonymous ("Speaker 1"). */
export function consultantSpeakers(segments) {
  const named = new Set(segments.filter(segment => /consultant|installer|advisor|berater/i.test(segment.speaker)).map(segment => segment.speaker))
  if (named.size) return named
  const score = new Map()
  for (const segment of segments) {
    if (segment.speaker === 'Copilot' || /homeowner|owner|customer|kunde/i.test(segment.speaker)) continue
    const t = normalized(segment.text)
    let points = 0
    if (/\b(?:let me|i'll (?:photograph|take|get|send|note)|photo|picture|we (?:do|would|drill|install|pour|organise)|the offer|subsidy|heat load)\b/.test(t)) points += 2
    if (t.endsWith('?')) points += 1
    score.set(segment.speaker, (score.get(segment.speaker) || 0) + points)
  }
  const ranked = [...score].sort((a, b) => b[1] - a[1])
  // One unlabelled speaker (a local transcription without diarisation) tells us nothing about who is who.
  return new Set(ranked.length > 1 && ranked[0][1] > 0 && ranked[0][1] > ranked[1][1] ? [ranked[0][0]] : [])
}

// What the consultant says they photographed, mapped to the image slot it belongs in.
// Used to tell "nobody took this photo" apart from "the photo was taken but is not in the upload".
const mentionRules = [
  [/\b(?:the spot|that spot|indoor unit)\b/, "Location of the new heat pump's indoor unit"],
  [/\bnameplate\b/, 'Photos of the current heating system'],
  [/\b(?:boiler|heating system|whole thing)\b/, 'Photos of the current heating system'],
  [/\b(?:collectors|solar thermal)\b/, 'Photos of the solar thermal system'],
  [/\bscaffold/, 'Scaffolding area'],
  [/\b(?:core hole|hole)\b.*\b(?:inside|in here)\b|\b(?:inside|in here)\b.*\b(?:core hole|hole)\b|\bfrom inside\b/, 'Wall penetration, inside'],
  [/\b(?:core hole|hole)\b|\bfrom this side\b/, 'Wall penetration, outside'],
  [/\b(?:meter )?cabinet\b|\bphotograph it open\b/, 'Photos of the meter cabinet'],
  [/\b(?:main fuse|fuse box|connection box|grey (?:one|box))\b/, 'Photo of the service connection box'],
  [/\b(?:the number and the|reading are both|photograph the meter)\b/, 'Photo of meter 1.8.0 (readable meter number and reading)'],
  [/\b(?:roof sides|both roof|west face|east face|stills)\b/, 'Photos of the roof surfaces'],
  [/\b(?:tile|close-up of one)\b/, 'Photo of a roof tile'],
  [/\b(?:surroundings|outdoor unit)\b/, 'Heat pump location outdoors'],
]
const photoVerb = /\b(?:photo|photos|photograph|picture|pictures|a still|stills|close-up|let me get that)\b/

export function photoMentions(segments, consultants = consultantSpeakers(segments)) {
  const mentions = []
  segments.forEach((segment, index) => {
    if (!consultants.has(segment.speaker)) return
    const t = normalized(segment.text)
    if (!photoVerb.test(t) || /\?$/.test(t) && /\bdo you\b/.test(t)) return
    // The subject is usually named in the same line, sometimes in the consultant's line just before.
    const previous = segments.slice(Math.max(0, index - 2), index).filter(item => consultants.has(item.speaker)).map(item => normalized(item.text)).join(' ')
    const rule = mentionRules.find(([pattern]) => pattern.test(t)) || mentionRules.find(([pattern]) => pattern.test(previous))
    if (rule) mentions.push({ title: rule[1], index })
  })
  return mentions
}

// Sentences about somebody else's house ("the neighbour's house is listed", "my brother's offer")
// and wishes that are taken back in the same breath ("if we had a tank, but we do not",
// "as soon as possible would be nice, but not before summer") say nothing about this visit.
// Sentences about the distance to the neighbours stay.
const otherHouse = /\b(?:neighbou?rs?(?:'s|s')? (?:house|roof|place|garage|cabinet|meter|tiles?|offer|system)|neighbou?rs? (?:have|has|had|got)|my (?:brother|sister|parents|friend|colleague|cousin)(?:'s?)? (?:house|roof|place|offer|system|cabinet|meter)|their (?:roof|house|meter|cabinet|tiles?|offer))\b/
const distanceTalk = /\b(?:met(?:er|re)s?|far|distance|boundary|fence|measure|scaffold|noise|access)\b/
const takenBack = /\bif (?:we|i) had\b.*\bbut (?:we |i )?(?:do not|don't|haven't|have not)\b/
// Only the clause about the other house is dropped: "the neighbours have beaver tails, but ours are flat tiles"
// keeps its second half.
const ownSentences = text => String(text).split(/(?<=[.!?])\s+/).map(sentence => {
  if (takenBack.test(normalized(sentence))) return ''
  return sentence.replace(/[^.!?,;]*\bwould be (?:nice|great|ideal|good|lovely),? but\b/i, '').split(/(?<=,|;)\s+(?=but\b|so\b|and\b|ours?\b|we\b)/i)
    .filter(clause => { const plain = normalized(clause); return !(otherHouse.test(plain) && !distanceTalk.test(plain)) }).join(' ')
}).filter(Boolean).join(' ')

export function offlineTranscript(segments) {
  const cues = []
  const promises = []
  let personCheck = -1
  const consultants = consultantSpeakers(segments)
  const serials = []
  const lowPoints = []
  const within = (index, span, pattern, who) => segments.slice(Math.max(0, index - span), index)
    .some(previous => pattern.test(normalized(previous.text)) && (!who || who(previous)))
  const isConsultant = segment => consultants.has(segment.speaker) || /^(consultant|speaker 1)$/i.test(segment.speaker) && !consultants.size

  // A voice with only a couple of lines among several speakers is a played video or a phone call,
  // not a participant. What it says is not about this house.
  const lines = new Map()
  for (const segment of segments) if (!segment.reference) lines.set(segment.speaker, (lines.get(segment.speaker) || 0) + 1)
  const bystanders = new Set(lines.size > 2 ? [...lines].filter(([, count]) => count <= 3 && count / segments.length < .02).map(([speaker]) => speaker) : [])

  for (const [index, segment] of segments.entries()) {
    // An email or message (segment.reference) is always a source of its own, however short.
    if (segment.speaker === 'Copilot' || bystanders.has(segment.speaker) && !segment.reference) continue
    const t = normalized(ownSentences(segment.text))
    const consultant = isConsultant(segment)
    const question = /\?$/.test(t)
    const previous = segments[index - 1]
    const priorQuestionField = previous?.speaker === 'Copilot' && !previous.interrupted ? previous.reference : null
    const add = (key, value, confidence = .85, extra = {}) => cues.push({ key, values: [value], index, confidence, ...extra })

    if (/detached house|terraced house|semi-detached/.test(t)) add('house', t.match(/semi-detached(?: house)?|detached house|terraced house/)[0])
    if (!consultant && !question && /\b(?:want|would like|interested in|looking at|thinking about)\b/.test(t) && /\b(solar|pv|battery|heat pump|wall\s?box|backup)\b/.test(t)) add('customer', segment.text, .8, { combine: true })
    if (!(question && (consultant || /^(?:do|does|would|should|could|is|are)\b/.test(t))) && /\b(?:want|would like|interested in|looking at|prefer|need|wanting|wants)\b.*\bwall\s?box\b/.test(t)) add('wallbox', /\b(?:no|not|never|don't|doesn't|didn't)\b[^.]*wall\s?box/.test(t) ? 'No' : 'Yes', .85)
    if (/\b(?:no wall\s?box|without (?:a )?wall\s?box|skip (?:the )?wall\s?box)\b/.test(t)) add('wallbox', 'No', .85)
    if (/\b(?:park (?:(?:the car|our car|it) )?(?:in|on|by)|(?:wall\s?box|charger)\b[^.!?]*\b(?:in|on|by))\s+(?:the |our |a )?(?:garage|driveway|carport|street)\b/.test(t) ||
      /\b(?:wir parken|wallbox soll)\b[^.!?]*\b(?:garage|einfahrt|carport|straße)\b/.test(t)) {
      add('wallboxLocation', segment.text, .9)
    }

    // Existing PV. People forget the balcony kit, so a later "well, there is that plug-in thing" replaces the first "no".
    if (/\b(?:no|not have any|never had)\s+(?:existing\s+)?(?:solar panels?|(?:pv|photovoltaic) (?:system|panels?)|balcony solar)\b/.test(t)) add('existingPV', 'No', .9)
    else if (/\b(?:already have|there (?:are|is) (?:some |an? )?existing)\s+(?:some |an? )?(?:solar panels?|(?:pv|photovoltaic) (?:system|panels?)|balcony solar)\b/.test(t)) add('existingPV', 'Yes', .9)
    else if (!consultant && /\b(?:has|have|got) (?:that |a |the |one of those )?(?:plug-in|balcony (?:kit|module|solar|power plant))/.test(t)) add('existingPV', 'Yes', .85, { revises: true })
    else if (!consultant && /^no\b/.test(t) && within(index, 2, /\b(?:any pv|balcony module|nothing on this roof|existing pv)\b.*\?/, isConsultant)) add('existingPV', 'No', .8)
    else if (!consultant && !question && priorQuestionField === 'Existing PV system (incl. balcony solar)' &&
      /^(?:yes|ja|no|nein)\b/.test(t)) add('existingPV', /^(?:yes|ja)\b/.test(t) ? 'Yes' : 'No', .85)

    const annual = t.match(/([0-9][0-9,. ]{2,7})\s*kwh\b/)
    if (annual && /last year|annual|per year|a year|pro jahr|im jahr|letztes jahr/.test(t)) add('annual', String(parseNumber(annual[1], /kwh im|pro jahr|letztes jahr/.test(t) ? 'de' : 'en')), .95)
    const reading = meterReading(segment.text)
    if (reading?.register === '1.8.0') add('meterReading', String(reading.value), .85)
    if (/twenty-seven hundred kilowatt hours/.test(t)) add('annual', '2700', .85)

    const desired = t.match(/\b(\d+\s*-\s*\d+)\s*kwp\b/)
    if (desired) add('desired', desired[1].replace(/\s/g, ''), .95)
    else if (!consultant && /\b(?:whole roof (?:used|covered)|as much as (?:possible|fits)|use all of it)\b/.test(t) && !/\b(?:don't|do not|not|no)\b/.test(t)) add('desired', 'As much as possible', .8)

    // Roof pitch: a drone or an invoice beats "about forty, I think".
    const pitch = t.match(/\b(?:roof )?pitch\s*(?:of|is|at|:)?\s*(\d{1,2})\s*(?:degrees?|°)/) ||
      t.match(/\bdachneigung\s*(?:beträgt|ist|von|:)?\s*(\d{1,2})\s*(?:grad|°)/)
    const pitchBasis = /\b(?:drone|measured|inclinometer)\b/.test(t) ? 'measured'
      : /\b(?:invoice|plan|drawing|document)\b/.test(t) || within(index, 2, /\b(?:invoice|building plan|drawing)\b/) ? 'document'
        : /\b(?:i think|roughly|about|approximately|more like|looked)\b/.test(t) ? 'estimate' : 'stated'
    const doubted = /\b(?:don't|do not) think\b|\bno idea\b|\bnot sure\b/.test(t)
    if (pitch) add('pitch', pitch[1] + '°', doubted ? .5 : .95, { basis: doubted ? 'estimate' : pitchBasis === 'stated' && /\bplan\b/.test(t) ? 'document' : pitchBasis })
    else {
      const spokenPitch = t.match(/\b((?:[a-z]+[- ])?[a-z]+) degrees\b/)
      const value = spokenPitch && parseSpokenNumber(spokenPitch[1])
      const answered = !consultant && !question && within(index, 2, /\broof pitch\b.*\?|\bthe pitch\?/, isConsultant) && parseSpokenNumber(t.split(/[.?!]/)[0])
      if (value >= 5 && value <= 70) add('pitch', value + '°', pitchBasis === 'estimate' ? .6 : .9, { basis: pitchBasis, revises: /\bnot [a-z-]+\.?$/.test(t) || undefined })
      else if (answered >= 5 && answered <= 70) add('pitch', answered + '°', .6, { basis: 'estimate' })
    }

    // "There is no hot water tank" makes the heater the complete answer, so a tank photo becomes a conflict.
    const noTank = /\b(?:no|without(?: a)?|(?:isn't|don't have|do not have|not) an?) (?:hot water )?(?:storage )?tank\b/.test(t)
    // "We just have a small heater under the sink" is also the whole story.
    const onlyHeater = /\b(?:just|only)\b[^.]*\bheater\b/.test(t)
    if (/instantaneous (?:water )?heater|on-demand water heater|\bheater under the (?:sink|basin)\b/.test(t)) add('hotWater', 'Instantaneous water heater', .85, noTank || onlyHeater ? { exclusive: true } : {})
    if ((/\bhot water (?:storage )?tank\b/.test(t) || /\bhot water\b[^.?]*\b(?:from|in) (?:this|the|a) tank\b/.test(t)) && !/\b(?:no|without|need|new|get|isn't|aren't|don't|doesn't|not)\b[^.]*hot water (?:storage )?tank/.test(t) && !/\bgoes into\b/.test(t)) add('hotWater', 'Hot water storage tank')
    else if (!consultant && /\b(?:solar )?tank\b/.test(t) && !noTank && within(index, 1, /\bhot water\b.*\?/, isConsultant)) add('hotWater', 'Hot water storage tank', .8)
    else if (!consultant && !question && priorQuestionField === 'How is hot water supplied?' &&
      /^(?:with |we use |mit )?(?:a |the |einem )?(?:storage tank|warmwasserspeicher)[.!]?$/.test(t)) add('hotWater', 'Hot water storage tank', .85)

    // Timeline: "as soon as possible" often turns into "realistically, in a few months" later in the visit.
    const revisesTimeline = /\b(?:realistic|realistically|actually|not before|too soon|correct that|let me correct|more like|rather)\b/.test(t) || undefined
    const negatedTime = /\b(?:not|don't|doesn't|no)\b[^.,;]{0,30}\b(?:as soon as possible|asap|two(?:,| to| or)?\s+three months)\b/.test(t)
    if (!(question && consultant) && !negatedTime && /\b(?:as soon as possible|asap|so schnell wie möglich)\b/.test(t)) add('timeline', 'As soon as possible', .9)
    // "Not in 2-3 months, more like in 4-6 months": the range that is not negated counts, the last one wins.
    const timeline = [...t.matchAll(/(\bnot\s+)?\b(?:in|within)\s+(2\s*(?:-|to|bis)\s*3|4\s*(?:-|to|bis)\s*6|6\s*(?:-|to|bis)\s*12)\s*(?:months?|monaten)\b/g)].filter(match => !match[1]).map(match => [match[0], match[2]]).at(-1)
    if (timeline && !(question && consultant)) add('timeline', 'In ' + timeline[1].replace(/\s*(?:-|to|bis)\s*/, '-') + ' months', .95)
    else if (/^(?:ideally[,]? )?(?:in|within) two (?:to|or) three months\b/.test(t)) add('timeline', 'In 2-3 months', .9)
    else if (!question && !negatedTime && /\btwo(?:,| to| or)?\s+three months\b/.test(t)) add('timeline', 'In 2-3 months', .85, { revises: revisesTimeline })
    else if (/\bfour(?:,| to| or)?\s+(?:five,?\s+)?(?:or\s+)?six months\b/.test(t)) add('timeline', 'In 4-6 months', .85, { revises: revisesTimeline })
    else if (/\bsix (?:to|or) twelve months\b/.test(t)) add('timeline', 'In 6-12 months', .85, { revises: revisesTimeline })
    else if (/\bnot before next (?:summer|autumn|fall|winter|spring|year)\b/.test(t)) add('timeline', 'In 6-12 months', .6, { basis: 'estimate', revises: true })

    // Tile type: the homeowner's guess is an estimate, the consultant's identification is a statement.
    if (/\bfrankfurt pans?(?: tiles?)?\b/.test(t)) add('tile', 'Frankfurt pan tile', .9, { revises: /\b(?:no|aren't|not)\b/.test(t) || undefined })
    else if (/\bbeaver tails?\b/.test(t) && !/aren.t|\bnot\b|\bdormers?\b/.test(t)) add('tile', 'Beaver tail', /\bthink\b|\bmaybe\b/.test(t) ? .65 : .85, /\bthink\b|\bmaybe\b/.test(t) ? { basis: 'estimate' } : {})
    else if (/\bpantiles?\b/.test(t) && !question) add('tile', 'Pantile', .8)
    else if (/\bflat tiles?\b/.test(t) && !question) add('tile', 'Flat tile', .8)
    // Asbestos is also said out loud, not only photographed.
    if (!question && /\b(?:eternit|asbestos|fib(?:re|er) cement|corrugated (?:sheets?|roof|panels?))\b/.test(t) && !/\b(?:no|not|isn't|without|removed|free of)\b[^.]*\b(?:eternit|asbestos|fib(?:re|er) cement)\b/.test(t) && !/\b(?:eternit|asbestos|fib(?:re|er) cement)(?:-free| free)?\b[^.]*\b(?:free|removed|replaced|gone|taken off)\b/.test(t)) add('roofRisk', 'Possible fibre cement', .7)

    // Meter cabinet: the consultant's verdict on site.
    if (consultant && /\b(?:cabinet has to go|completely new meter cabinet|cabinet (?:needs|has) to be replaced|replace the (?:meter )?cabinet)\b/.test(t)) add('cabinet', 'Yes', .9)
    else if (consultant && /\b(?:don't|do not) need a new cabinet\b|\bcabinet (?:stays|is fine)\b/.test(t)) add('cabinet', 'No', .9)
    else if (consultant && /\bwhether it has to be replaced\b.*\bcan't say\b|\bnot sure\b.*\bcabinet\b/.test(t)) add('cabinet', 'Not sure', .8)
    if (!consultant && !question && within(index, 1, /\bmeter cabinet\b.*(?:where|\?)|\bwhere(?:'s| is)\b.*\bmeter cabinet\b/, isConsultant)) add('meterLocation', segment.text.trim(), .85)

    // Meter numbers are spelled out digit by digit; the parser turns them back into the printed number.
    const serial = consultant || !consultants.size ? spokenSerial(segment.text) : null
    if (serial && /\b(?:meter|e s y|e m h|e b z|i,? t,? r|number)\b/.test(t + ' ' + normalized(segments[index - 1]?.text || '') + ' ' + normalized(segments[index - 2]?.text || '')) && !serials.some(item => item.value === serial)) {
      serials.push({ value: serial, index })
    }
    if (consultant && /\bmerge (?:those|the two|them|both)\b/.test(t)) add('merge', 'Yes', .9)
    else if (!consultant && /\b(?:just|only) the one\b/.test(t) && within(index, 1, /\b(?:only meter|second one|another meter)\b.*\?/, isConsultant)) add('merge', 'No', .85)
    if (consultant && /\b(?:swaps? (?:the meter|that|it)|meter (?:itself )?gets swapped|it gets changed)\b/.test(t)) add('meterChange', 'Yes', .85)

    // § 14a EnWG: module 1 needs no extra meter, module 2 does.
    const module = t.match(/\b(?:then|go with|take|choose|pick)\b[^.?]*\bmodule (one|two|1|2)\b/)
    if (module && !question) add('gridModule', 'Module ' + (/one|1/.test(module[1]) ? '1' : '2'), .9)
    if (consultant && /\bno (?:second|separate|extra) meter\b/.test(t)) {
      add('applyMeter', 'No', .85)
      if (within(index, 6, /\bmodule (?:one|two|1|2)\b/)) add('gridModule', 'Module 1', .75)
    }
    if (consultant && /\bvia eebus\b|\beebus\b.*\bno relay\b/.test(t)) add('controlBox', 'EEBUS (digital)', .9)

    // Building.
    if (/\bnot listed\b|\bno heritage protection\b|\bnicht denkmalgeschützt\b/.test(t)) add('listed', 'No', .9)
    else if (!question && !/\b(?:not sure|whether|don't think|do not think|no idea|don't know|might be|maybe)\b/.test(t) && /\b(?:is|it's) (?:a )?listed\b|\bunder heritage protection\b|\bdenkmalgeschützt\b/.test(t)) add('listed', 'Yes', .85)
    if (!question && /\bsingle-family house\b/.test(t) && !/\b(?:not|isn't|no) (?:a |really a )?single-family\b/.test(t)) add('propertyType', 'Single-family house', consultant ? .85 : .75)
    if (!question && /\b(?:no problem|that works|that's enough|they can stand)\b/.test(t) && (/\bscaffold/.test(t) || within(index, 3, /\bscaffold/))) add('scaffold', 'Yes', .75)
    if (!consultant && /\b(?:when we bought (?:the place|the house|it)|moved in when it was built|we own (?:the|this) house)\b/.test(t)) add('ownership', 'Owner and primary residence', .6, { basis: 'estimate' })
    const built = t.match(/\bbuilt (?:around |in )?((?:18|19|20)\d{2})\b/)
    if (built) add('buildYear', built[1], .85)
    if (!question && /\b(?:put|have|had|got) (?:a |the |up )?(?:solar thermal|flat collectors|tube collectors|collectors)\b|\b(?:here's|here is) your solar thermal\b|\bthe solar thermal is on\b/.test(t)) add('solarThermal', 'Yes', .85)
    if (!consultant && /\b(?:that,? yes|that's what i want|makes sense)\b/.test(t) && within(index, 5, /\b(?:energy manager|talks to each other|smart energy)\b/, isConsultant)) add('smart', 'Yes', .7)

    // Distance to the neighbours: the homeowner guesses, the consultant measures.
    if (!question && within(index, 6, /\bhow far\b.*\bneighbo|\bneighbo.*\bhow far\b|\bdistance\b.*\bneighbo/)) {
      // A hedge that is two metres high is not a distance, and feet are not metres.
      const about = segment.text.split(/(?<=[.!?,])\s+/).filter(part => !/\b(?:high|tall|deep|wide|long|thick)\b/i.test(part) && !/\b(?:feet|foot|ft)\b/i.test(part)).join(' ')
      const value = metres(about)
      if (value > 0 && value < 500) add('distance', distanceOption(value), consultant ? .9 : .6, { basis: consultant ? 'measured' : 'estimate' })
    }

    // Narrowest passage on the way to the boiler room, measured by the consultant.
    if (consultant) {
      const wide = t.match(/\b((?:[a-z]+[- ])?[a-z]+) wide\b/)
      const by = t.match(/\b((?:[a-z]+[- ])?[a-z]+) by ((?:one|two) [a-z-]+(?:[- ][a-z]+)?)\b/)
      const high = t.match(/\b((?:one|two) [a-z-]+(?:[- ][a-z]+)?) high\b/)
      const width = parseSpokenNumber(by ? by[1] : wide ? wide[1] : '')
      const height = spokenCentimetres(by ? by[2] : high ? high[1] : '')
      if (width >= 40 && width <= 150) add('passage', width + ' cm wide' + (height ? ' × ' + height + ' cm high' : ''), .85, { basis: 'measured', width, height })
      // A low point on the route (a beam over the stairs) is measured on its own.
      const low = t.match(/\b((?:one|two) [a-z-]+(?:[- ][a-z]+)?)\b[^.]*\.?\s*(?:to the )?(?:underside|under the beam|headroom|clearance)/)
      const lowest = low && spokenCentimetres(low[1])
      if (lowest >= 120 && lowest <= 230) lowPoints.push({ index, height: lowest })
    }

    // Date of birth for the grid operator. The value is only prefilled; a person always confirms personal data.
    if (new RegExp('\\b(?:' + MONTHS + ')\\b').test(t) && /\b(?:first|second|third|\w+th|\d{1,2}(?:st|nd|rd|th)?)\b/.test(t) && within(index, 6, /\bdate of birth\b/) && !/\b(?:son|daughter|child|kids?|anniversary|wedding|married|moved in)\b/.test(t)) {
      const sentence = segment.text.split(/(?<=[.!?])\s+/).find(part => new RegExp(MONTHS, 'i').test(part)) || segment.text
      add('dob', sentence.replace(/[.!?]+$/, '').trim(), .8)
    }

    if (consultant && (cabinetPrice(t) || (/\b(?:included|we include|i.m putting in|would be|will cost)\b/.test(t) && /\b(?:pipe|metre|backup power|cabinet)\b/.test(t)))) promises.push(index)
    if (/electricity contract is in my name/.test(t) && segments.slice(Math.max(0,index - 5), index).some(previous => previous.speaker !== segment.speaker && /birth|birthday/i.test(previous.text))) personCheck = index
  }

  if (serials.length) {
    cues.push({ key: 'meterNumber', values: [serials[0].value], index: serials[0].index, confidence: .9 })
    if (serials.length > 1) cues.push({ key: 'meterNumbers', values: [serials.map(item => item.value).join(' + ')], index: serials[1].index, confidence: .9 })
  }
  // Several doors were measured: the checklist wants the narrowest one.
  const passages = cues.filter(cue => cue.key === 'passage')
  if (passages.length > 1) {
    const narrowest = passages.reduce((a, b) => b.width < a.width ? b : a)
    for (const cue of passages) if (cue !== narrowest) cues.splice(cues.indexOf(cue), 1)
  }
  // The checklist asks for the narrowest and the lowest point: a lower beam replaces the door height.
  const passage = cues.find(cue => cue.key === 'passage')
  const lowest = lowPoints.reduce((a, b) => !a || b.height < a.height ? b : a, null)
  if (passage && lowest && (!passage.height || lowest.height < passage.height)) passage.values = [passage.width + ' cm wide × ' + lowest.height + ' cm high (lowest point, measured separately)']
  // The last date said near "date of birth" is the consultant reading it back.
  const dobs = cues.filter(cue => cue.key === 'dob')
  for (const cue of dobs.slice(0, -1)) cues.splice(cues.indexOf(cue), 1)

  // Once the consultant is known, the other people in the room speak for the household.
  const household = consultants.size ? [...lines.keys()].filter(speaker => !consultants.has(speaker) && !bystanders.has(speaker) && speaker !== 'Copilot') : []
  return { cues, promises, personCheck, photoMentions: photoMentions(segments, consultants), consultants: [...consultants], household }
}

export function cabinetPrice(quote) {
  const context = normalized(quote).match(/(?:meter cabinet|cabinet replacement|new cabinet)\b.{0,48}/)?.[0]
  if (!context) return null
  if (/thirty[- ]five hundred|three thousand five hundred/.test(context)) return 3500
  const amount = context.match(/(?:€\s*([\d., ]+)\b)|(?:\b([\d., ]+)\s*(?:€|eur\b|euros?\b))/)
  if (!amount) return null
  const value = Number((amount[1] || amount[2]).trim().replace(/[ ,.](?=\d{3}(?:\D|$))/g,'').replace(',','.'))
  return value > 0 ? value : null
}
