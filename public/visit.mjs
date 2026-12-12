import { confirmedPhotoReadings, photoReviewReason, reviewedPhotoSlots, uncheckedPhoto } from './photo-review.mjs'
import { meterReading, parseNumber, sameReading } from './numbers.mjs'
import { photoLabels } from './photo-labels.mjs'
import { cabinetPrice, offlineTranscript, spokenSerial } from './transcript-rules.mjs'
import { fieldTitle } from './i18n.mjs'

const line = (timeSeconds, speaker, text) => ({ timeSeconds, speaker, text })

// Step 0 of the pipeline: turn any Reonic checklist (blocks → segments → items) into a flat field list.
// Each field keeps the show/hide conditions of its block, segment and item, so the same code fills
// the example checklist and any other checklist built from the same blocks.
export function flattenChecklist(checklist) {
  return (checklist?.blocks || []).flatMap(block => (block.segments || []).flatMap(segment => (segment.items || []).map(item => {
    const conditions = [block.conditionalAction, segment.conditionalAction, item.conditionalAction].filter(Boolean)
    return { ...item, section: segment.name, block: block.name, ...(conditions.length ? { conditions } : {}) }
  })))
}

// A conditional block, segment or item is filled out only while it is shown.
// condition.type "partFilled": true when part `partId` of item `itemId` is selected (or, with filled:false, not selected).
function shown(field, selected) {
  return (field.conditions || []).every(({ action, condition }) => {
    if (condition?.type !== 'partFilled') return true
    const met = Boolean(selected.get(condition.itemId)?.has(condition.partId)) === (condition.filled !== false)
    return action === 'hide' ? !met : met
  })
}
const bilingual = (en, de) => ({ en, de })
const source = (kind, label, extra = {}) => ({ kind, label, ...extra })

export const guide = {
  cabinet: { image: 19, field: 'Photos of the meter cabinet', title: 'Meter cabinet', hint: 'Photograph the full cabinet straight on with its normal access door open. Keep the meters, breakers and layout visible. If the main switch rating is readable without removing a cover, add a close-up of it. Leave sealed covers in place.' },
  fuse: { image: 20, field: 'Photo of the service connection box', title: 'Service connection box', hint: 'Use the example for label framing. Photograph the whole enclosure and any labels visible from normal access. The rating label (for example 3 × 35 A) should be sharp. The box is sealed by the grid operator: never open it, and flag a hidden rating for confirmation.' },
  meter: { image: 11, field: 'Photo of meter 1.8.0 (readable meter number and reading)', title: 'Electricity meter', hint: 'The example shows how to frame the 1.8.0 reading. Widen the shot enough to include the meter serial number, and check that both are sharp and glare-free.' },
  tile: { image: 0, field: 'Photo of a roof tile', title: 'Roof tile', hint: 'Get a close-up from a safe location, with the profile and lower edge visible. A spare tile is useful if available.' },
  roof: { image: 15, field: 'Photos of the roof surfaces', title: 'Roof overview', hint: 'Show the full roof plane from a safe vantage point. Include obstructions and take a second angle if possible.' },
  heating: { image: 39, field: 'Photos of the current heating system', title: 'Heating system', hint: 'Include the heat source, visible tank and its connections. Add a readable nameplate photo where accessible.' },
}

const photo = (id, role, facts = {}, quality = []) => ({ id: 'sample-' + id, name: guide[role].title, role, url: '/photo/' + id, facts, quality, sample: true })
const oldCabinet = photo(19, 'cabinet', { cabinet: 'Yes' })
const newerCabinet = photo(34, 'cabinet', { cabinet: 'No' })
const beaverTile = photo(0, 'tile', { tile: 'Beaver tail', material: 'Clay appearance' })
const panTile = photo(17, 'tile', { tile: 'Frankfurt pan tile', material: 'Concrete appearance' })
const suspectRoof = photo(25, 'roof', { roofRisk: 'Possible fibre cement' })
const housePhoto = photo(15, 'roof')
const badMeter = photo(35, 'meter', {}, [bilingual('Glare hides the display. Shift the camera slightly and retake the photo.', 'Die Anzeige blendet. Ändern Sie den Kamerawinkel und fotografieren Sie erneut.')])
const demoMeter = photo(11, 'meter', {}, [bilingual('The 1.8.0 reading is legible. Widen the shot to include the meter serial number.', 'Der Zählerstand 1.8.0 ist lesbar. Nehmen Sie auch die Zählernummer mit ins Bild.')])

export const demo = {
  name: 'Schneider residence',
  place: 'Augsburg, Germany',
  hero: '/photo/15',
  // One short visit that shows every status and both planner flags: the old cabinet (photo 19), a possible asbestos
  // roof (photo 25), and a tank on the heating photo (39) against "There is no hot water tank" said aloud: a conflict.
  photos: [housePhoto, oldCabinet, beaverTile, badMeter, suspectRoof, photo(39, 'heating', { heating: 'Gas', hotWater: 'Hot water storage tank' })],
  segments: [
    line(10, 'Homeowner', 'It is a detached house. We would like solar, a heat pump and a wallbox.'),
    line(51, 'Homeowner', 'We used 2,700 kWh last year. I am thinking of 10-15 kWp with some room to grow.'),
    line(169, 'Consultant', 'We include 7 m of pipe, then €100 per extra metre.'),
    line(204, 'Consultant', 'Backup power is included in the offer.'),
    line(250, 'Homeowner', 'There is no hot water tank. We have an instantaneous water heater.'),
    line(298, 'Homeowner', 'The building plan shows a roof pitch of 35 degrees.'),
    line(365, 'Consultant', 'For grid registration I will need the account holder’s date of birth.'),
    line(370, 'Homeowner', 'I can give you my birthday now.'),
    line(378, 'Co-owner', 'The electricity contract is in my name.'),
    { ...line(1455.7, 'Consultant', 'Plus the meter cabinet, thirty-five hundred, plus the seven fifteen for the low tank. And the PV with the battery and the scaffolding is twenty-two five.'), reference: 'Reonic example transcript 1' },
  ],
}

// A challenge photo with our hand-written labels (see photo-labels.mjs), standing in for the vision model offline.
export function labelledPhoto(index) {
  const label = photoLabels[index]
  if (!label) return null
  return {
    id: 'label-' + index, name: guide[label.role]?.title || label.slots[0] || 'Site photo', role: label.role, file: label.file,
    url: '/photo/' + index, facts: label.facts, quality: label.quality, slotTitles: label.slots, sample: true,
  }
}

export const retakes = {
  cabinet: oldCabinet, fuse: photo(20, 'fuse', { fuseRating: '3 × 35 A' }), meter: demoMeter,
  tile: beaverTile, roof: housePhoto, heating: photo(39, 'heating', { heating: 'Gas', hotWater: 'Hot water storage tank' }),
}

const titleToKey = {
  'Tile type': 'tile', 'Roof pitch': 'pitch', 'Meter cabinet replacement': 'cabinet',
  'How is hot water supplied?': 'hotWater', 'When should the project be carried out?': 'timeline',
  'Desired system size in kWp': 'desired', 'Other customer wishes': 'customer',
  'Existing PV system (incl. balcony solar)': 'existingPV',
  'Meter change needed?': 'meterChange',
  'Is there a solar thermal system?': 'solarThermal',
  'Is the building listed (heritage protection)?': 'listed',
  "How far is the heat pump's location from neighbouring buildings?": 'distance',
  'Meter number': 'meterNumber',
  'Meter reading 1.8.0 (kWh)': 'meterReading',
  'If meters are merged: both meter numbers': 'meterNumbers',
  'Meter location': 'meterLocation',
  'Meters need merging?': 'merge',
  'Option for reduced grid fees (§ 14a EnWG)': 'gridModule',
  'Apply for a meter?': 'applyMeter',
  'Connection to the control box': 'controlBox',
  'Property type': 'propertyType',
  'Can scaffolding be put up?': 'scaffold',
  'Ownership': 'ownership',
  'Does the customer want smart energy management?': 'smart',
  "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?": 'passage',
}
const virtual = new Set(['annual','desired','wallbox','wallboxLocation','customer','house','timeline','roofRisk','material','tile','meterReading','dob','buildYear','obstacles','wallboxPresent','fuseRating','fuseType','board','meterType','halfTimbered','heating'])
// When sources disagree, show the answer from the most direct source first; the disagreement stays a conflict.
const rank = { manual: 4, photo: 3, rule: 2, opendata: 2, transcript: 1, map: .5 }
// A model's reading of a photo is not a direct source: it ranks like the conversation and its confidence decides.
const kindRank = item => item.evidence?.ai ? 1 : (rank[item.evidence?.kind] || 0)
const byPrecedence = (a, b) => kindRank(b) - kindRank(a) || b.confidence - a.confidence
const normalized = value => String(value).toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim()
const same = (a, b) => normalized(a) === normalized(b)
const time = seconds => String(Math.floor((seconds || 0) / 60)).padStart(2, '0') + ':' + String(Math.floor((seconds || 0) % 60)).padStart(2, '0')
const cite = (segment, index) => source('transcript', [segment.reference, segment.speaker, segment.timeSeconds == null ? null : time(segment.timeSeconds)].filter(Boolean).join(' · '), { quote: segment.text, index })

export function parseTranscript(text) {
  return text.split(/\r?\n/).map(text => text.trim()).filter(Boolean).map(text => {
    const match = text.match(/^([^:]{1,30}):\s+(.+)$/)
    return line(null, match?.[1] || 'Unidentified speaker', match?.[2] || text)
  })
}

function candidate(values, evidence, confidence, extra = {}) {
  return { values, evidence, confidence: Math.min(1, Math.max(0, Number(confidence) || 0)), ...extra }
}

// Step 3 (cross-check) uses how solid a spoken statement is: a measurement or a document beats a
// plain statement, which beats an estimate ("ten, twelve metres?").
const basisRank = { measured: 3, document: 3, stated: 2, estimate: 1 }
const basisReason = { measured: 'a measurement on site replaces an estimate', document: 'a document replaces an estimate', stated: 'a clear statement replaces a guess', later: 'corrected later in the conversation' }
const qualityIssues = [
  ['No distracting reflections', /glare|reflect|spiegel|blend/i],
  ['Correct brightness (adjust the brightness settings)', /dark|bright|\blight\b|dunkel|beleucht/i],
  ['No fingers, shadows or other objects in the picture', /finger|shadow|unobstruct|covers part|occlu|verdeckt/i],
]
const compactId = value => String(value).toUpperCase().replace(/[^A-Z0-9]/g, '')

/**
 * Pipeline steps 3 and 4: cross-check every source and fill the checklist.
 * Inputs are the outputs of the earlier steps: photos (sorted into slots and read by the photo step),
 * transcript segments plus the facts extracted from them (`extracted`, from the model, or the local rules),
 * and the user's corrections (`edits`, `confirmed`). Returns one result per checklist item with
 * value, status (filled / missing / conflict / needs human), evidence and confidence, plus flags (`actions`).
 */
export function review(fields, { segments = [], photos = [], edits = {}, extracted, confirmed = [], openData } = {}) {
  // The same question asked in two blocks (PV and heat pump) takes a correction once.
  edits = { ...edits }
  for (const field of fields) {
    if (!edits[field.id]?.length || ['Image','Signature'].includes(field.type)) continue
    for (const twin of fields) if (twin !== field && twin.type === field.type && twin.title === field.title && !edits[twin.id]?.length) edits[twin.id] = edits[field.id]
  }
  const items = []
  const all = new Map()
  const add = (key, value) => all.set(key, [...(all.get(key) || []), value])
  const byId = new Map(fields.map(field => [field.id, field]))
  const offline = offlineTranscript(segments)
  // Speakers are often anonymous ("Speaker 1"). Evidence names the role once it is known.
  const roles = new Map([...offline.household.map(speaker => [speaker, 'homeowner']), ...offline.consultants.map(speaker => [speaker, 'consultant']), ...(extracted?.speakers || []).map(item => [item.speaker, item.role])])
  const transcriptSource = (segment, index) => {
    const role = /^(?:speaker \d+|unidentified speaker)$/i.test(segment.speaker) && roles.get(segment.speaker)
    return cite(role && role !== 'other' ? { ...segment, speaker: segment.speaker + ' (' + role + ')' } : segment, index)
  }
  const transcriptCues = extracted ? (extracted.facts || []).map(fact => ({ ...fact, key: fact.id, index: fact.segment })) : offline.cues
  for (const { key, index, values, confidence, exclusive, basis, revises, combine } of transcriptCues) {
    const segment = segments[index]
    const field = byId.get(key)
    if (!segment || !values?.length || (!field && !Object.values(titleToKey).includes(key) && !virtual.has(key))) continue
    if (field && (!['Radio','Checkbox','Freetext'].includes(field.type) || /date of birth/i.test(field.title))) continue
    let certainty = confidence
    let checked
    if (extracted && (key === 'meterNumber' || titleToKey[field?.title] === 'meterNumber')) {
      // The model's meter number is verified by the deterministic parser of spelled-out digits.
      const parsed = spokenSerial(segment.text)
      if (parsed && compactId(parsed) === compactId(values[0])) certainty = Math.max(Number(confidence) || 0, .95)
      else if (parsed) { certainty = .5; checked = 'Spelled out in the conversation as ' + parsed + '. Check the number.' }
    }
    const observation = candidate(values, transcriptSource(segment, index), certainty, {
      exclusive: exclusive === true || undefined, basis: basisRank[basis] ? basis : undefined, revises: revises === true || undefined, checked, combine,
    })
    add(key, observation)
    if (field && titleToKey[field.title]) add(titleToKey[field.title], observation)
  }
  for (const image of photos) {
    // A rejected photo stays in the record with its reason but feeds nothing: no slot, no fact, no cross-check.
    // The one exception is a person's own decision: meter text the consultant confirmed on the photo (Yes).
    if (image.status === 'rejected') {
      for (const [key, reading] of Object.entries(image.review?.meterText || {})) {
        if (['meterReading', 'meterNumber'].includes(key) && reading?.value && image.meterTextReview?.[key] === 'yes') {
          add(key, candidate([reading.value], source('photo', image.name + ' · Consultant confirmed reading', { url: image.url, ...(image.file ? { file: image.file } : {}) }), .9))
        }
      }
      continue
    }
    // A photo with a verdict counts only once accepted, by the verdict or by a person.
    const decided = image.verdict ? reviewedPhotoSlots(image) : null
    const labeledExample = image.sample && !image.quality?.length && (!decided || decided.length > 0)
    const file = image.file ? { file: image.file } : {}
    // "Use anyway" is a person's decision against the photo check: it ranks like a manual correction.
    const evidence = image.override
      ? source('manual', image.name + ' · confirmed by you despite: ' + (image.override.despite?.en ?? image.override.despite), { url: image.url, ...file })
      : source('photo', image.name + (image.confirmedSlots?.length ? ' · Consultant confirmed' : image.verdict && !image.verdict.checked ? ' · slot chosen by you, not checked' : ''), { url: image.url, ...file })
    const matching = decided ? decided : labeledExample && !image.confirmedSlots?.length
      ? fields.filter(field => field.type === 'Image' && (field.title === guide[image.role]?.field || image.slotTitles?.includes(field.title))).map(field => field.id)
      : reviewedPhotoSlots(image)
    // A slot chosen by the person but checked by nothing fills it only as "needs human": a person still looks at it.
    for (const id of matching) {
      if (byId.get(id)?.type === 'Image') add(id, candidate([image.name], evidence, uncheckedPhoto(image) ? .5 : .95))
    }
    if (labeledExample) for (const [key, value] of Object.entries(image.facts || {})) add(key, candidate([value], evidence, .9))
    // Live uploads: fuse type, board material and the 1.8.0 reading count only once a person confirmed them.
    const readings = Object.entries(confirmedPhotoReadings(image))
    const readingEvidence = source('photo', image.name + ' · Consultant confirmed reading', { url: image.url })
    for (const [key, value] of readings) add(key, candidate([value], readingEvidence, .9))
    if (image.review?.meterText) {
      for (const [key, reading] of Object.entries(image.review.meterText)) {
        if (!['meterReading', 'meterNumber'].includes(key) || !reading?.value || image.meterTextReview?.[key] === 'no') continue
        const accepted = image.meterTextReview?.[key] === 'yes'
        if (accepted || reading.status === 'verified') {
          const label = accepted ? ' · Consultant confirmed reading' : ' · Vision and OCR agree'
          add(key, candidate([reading.value], source('photo', image.name + label, { url: image.url, ...file }), .9))
        }
      }
    }
    // What the photo step read from an uploaded photo. Its confidence is capped, so a reading that
    // nothing else supports asks for a human instead of looking certain.
    const findings = !image.sample ? image.review?.findings : null
    const confirmedKeys = new Set(readings.map(([key]) => key))
    if (findings) {
      const reading = source('photo', image.name + ' · AI photo reading', { url: image.url, ai: true, ...file })
      // A photo whose slot check was not accepted (confirm, retake, unavailable) can hint, never fill.
      const certainty = Math.min(image.review?.status === 'accepted' ? .85 : .6, Math.max(.3, Number(findings.confidence) || .6))
      for (const [key, value] of Object.entries(findings.facts || {})) {
        if (image.review?.meterText && ['meterReading', 'meterNumber'].includes(key)) continue
        if (value && !confirmedKeys.has(key)) add(key, candidate([value], reading, certainty))
      }
      if (!matching.length) {
        const suggested = source('photo', image.name + ' · suggested slot, please confirm', { url: image.url, ai: true, ...file })
        for (const id of findings.suggested || []) if (byId.get(id)?.type === 'Image') add(id, candidate([image.name], suggested, .5, { suggested: true }))
      }
    }
  }

  // More sources: public data about the address. The monument register is a hint, never a ruling,
  // so its answer is prefilled below the confidence a person would not have to confirm.
  const monument = ['listed', 'ensemble', 'none'].includes(openData?.status) ? openData : null
  const monumentHit = monument?.hits?.find(item => item.kind === 'listed') || monument?.hits?.[0]
  if (monument && monument.status !== 'none') {
    // A listed building prefills "Yes" below the threshold. An ensemble is weaker: the building itself
    // is not listed. No entry prefills nothing: the register lists known monuments only.
    const label = 'Bavarian monument register · ' + [monumentHit?.name, monumentHit?.id].filter(Boolean).join(', ') + (monument.status === 'ensemble' ? ' (protected ensemble, the building itself is not listed)' : '')
    if (monument.status === 'listed') add('listed', candidate(['Yes'], source('opendata', label), .6))
  }

  // The building map: house wall to the nearest neighbouring building. Ranked below everything said or
  // measured on site, and never enough to fill the answer on its own or to push another source over the line.
  const map = openData?.neighbours?.status === 'found' ? openData.neighbours : null
  if (map) {
    add('distance', candidate([map.bucket], source('map', 'OpenStreetMap building outlines · nearest building ' + (map.metres ?? 'more than 70') + ' m from this house wall'), .5))
    if (map.propertyType) add('propertyType', candidate([map.propertyType], source('map', 'OpenStreetMap · building tagged as ' + map.propertyType.toLowerCase()), .5))
  }

  // Electrical and building rules (ported from the Python prototype). They add answers with the
  // deciding photo as evidence, so the planner sees why, and they never overrule a correction.
  const photoFact = (key, pattern) => (all.get(key) || []).find(item => item.evidence?.kind === 'photo' && pattern.test(String(item.values[0])))
  const ruled = (fact, note) => ({ ...fact.evidence, label: fact.evidence.label + ' · rule: ' + note })
  // A rule that rests on a model's reading of a photo proposes the answer; a person confirms it.
  const ruleConfidence = (fact, limit) => fact.evidence.ai ? Math.min(.6, limit, fact.confidence) : limit
  const screw = photoFact('fuseType', /screw/i), wood = photoFact('board', /wood/i)
  const breakers = photoFact('fuseType', /^circuit/i), ferraris = photoFact('meterType', /ferraris/i)
  if (screw || wood) {
    const reasons = [screw && 'screw-in fuses', wood && 'meters on a wooden board'].filter(Boolean).join(', ')
    add('cabinet', candidate(['Yes'], ruled(screw || wood, reasons), ruleConfidence(screw || wood, .8)))
  } else if (breakers && ferraris) add('cabinet', candidate(['Not sure'], ruled(ferraris, 'circuit breakers but still a rotating-disc meter: an electrician decides'), .6))
  else if (breakers) add('cabinet', candidate(['No'], ruled(breakers, 'modern cabinet with circuit breakers'), ruleConfidence(breakers, .7)))
  else if (ferraris) add('cabinet', candidate(['Not sure'], ruled(ferraris, 'old meter, cabinet not clearly outdated'), .6))
  if (ferraris) add('meterChange', candidate(['Yes'], ruled(ferraris, 'rotating-disc meters are replaced when PV or a heat pump is registered'), ruleConfidence(ferraris, .7)))

  const promiseIndices = extracted ? (extracted.promises || []).map(promise => promise.segment) : offline.promises
  const promises = [...new Set(promiseIndices)].filter(index => segments[index] && segments[index].speaker !== 'Copilot').map(index => transcriptSource(segments[index], index))
  const key = item => item.values.map(normalized).sort().join('|')
  const explain = (field, candidates) => {
    const choices = field.parts?.map(option => option.text)
    const pick = value => choices?.find(choice => same(choice, value)) || choices?.find(choice => normalized(choice).replace(/ kwp$/, '') === normalized(value))
    const valid = [...new Set(candidates)].map(observation => {
      const values = ['Radio','Checkbox'].includes(field.type) ? observation.values.map(pick).filter(Boolean) : observation.values
      return { ...observation, values: field.type === 'Radio' ? values.slice(0,1) : values }
    }).filter(observation => observation.values.length)
    let live = valid, superseded = [], hedged = false, note
    if (field.type === 'Freetext' && valid.length > 1 && valid.every(item => item.combine)) {
      // Open notes (customer wishes) are collected, not compared.
      const first = valid[0]
      live = [{ ...first, values: [[...new Set(valid.map(item => item.values[0]))].join(' · ')], confidence: Math.max(...valid.map(item => item.confidence)) }]
      superseded = []
    }
    if (!['Checkbox','Image'].includes(field.type)) {
      const valid = live
      // 3a. Reconcile what was said before comparing it with the photos.
      const said = valid.filter(item => item.evidence?.kind === 'transcript')
      if (new Set(said.map(key)).size > 1) {
        const strength = item => basisRank[item.basis] || 2
        const position = item => item.evidence.index ?? -1
        const top = Math.max(...said.map(strength))
        const dropped = new Map()
        // A measurement or a document replaces weaker statements that say something else.
        for (const item of said) {
          const stronger = said.find(other => strength(other) === top && strength(item) < top && key(other) !== key(item))
          if (stronger) dropped.set(item, basisReason[stronger.basis] || basisReason.stated)
        }
        // An explicit correction replaces every different answer given before it.
        for (const item of said) {
          if (dropped.has(item)) continue
          if (said.some(other => !dropped.has(other) && other.revises && position(other) > position(item) && key(other) !== key(item))) dropped.set(item, basisReason.later)
        }
        if (dropped.size) {
          superseded = [...dropped.keys()]
          live = valid.filter(item => !dropped.has(item))
          note = 'Earlier answer “' + superseded[0].values.join(', ') + '” (' + superseded[0].evidence.label + ') is superseded: ' + dropped.get(superseded[0]) + '.'
        }
      }
      // "Not sure" never contradicts a definite answer. It keeps a person in the loop instead.
      const unsure = live.filter(item => item.values.length === 1 && same(item.values[0], 'Not sure'))
      if (unsure.length && unsure.length < live.length) {
        live = live.filter(item => !unsure.includes(item))
        hedged = true
        note = [note, 'On site this was left as “Not sure” (' + unsure[0].evidence.label + '). Confirm the answer.'].filter(Boolean).join(' ')
      }
    }
    // The building map never argues with what was said or measured on site. It is named, not counted.
    const hints = live.filter(item => item.evidence?.kind === 'map')
    if (hints.length && hints.length < live.length) {
      live = live.filter(item => !hints.includes(item))
      if (!live.some(item => key(item) === key(hints[0]))) note = [note, 'The building map suggests “' + hints[0].values.join(', ') + '” (' + hints[0].evidence.label + ').'].filter(Boolean).join(' ')
    }
    const sorted = [...live].sort(byPrecedence)
    const firmPhotos = field.type === 'Image' ? sorted.filter(item => !item.suggested) : []
    const best = firmPhotos[0] || sorted[0]
    if (!best) return { status: 'missing', values: [], evidence: [], confidence: null }
    let values = field.type === 'Image' ? [...new Set((firmPhotos.length ? firmPhotos : sorted).map(item => item.values[0]))] : best.values
    let disagree = new Set(sorted.map(key)).size > 1
    let confidence = best.confidence
    if (field.type === 'Checkbox') {
      // Several boxes can be true (a tank downstairs, a heater in the attic): combine them,
      // unless someone said their answer is the whole story ("there is no tank").
      // A weak hint is not ticked next to a firm answer: it is named, and a person decides.
      const firm = sorted.filter(item => item.confidence >= .65 || item.evidence?.kind === 'manual')
      const weak = firm.length ? sorted.filter(item => !firm.includes(item) && item.values.some(value => !firm.some(other => other.values.some(v => same(v, value))))) : []
      const counted = firm.length ? firm : sorted
      values = [...new Set(counted.flatMap(item => item.values))]
      confidence = Math.max(...counted.map(item => item.confidence))
      const union = values.map(normalized).sort().join('|')
      disagree = counted.some(item => item.exclusive && key(item) !== union)
      if (weak.length) {
        hedged = true
        note = [note, 'Also possible: “' + [...new Set(weak.flatMap(item => item.values))].join(', ') + '” (' + weak[0].evidence.label + ', low confidence). Confirm.'].filter(Boolean).join(' ')
      }
    } else if (field.type !== 'Image') {
      // 3b. Two independent kinds of source that agree (photo and conversation) raise the confidence.
      const support = sorted.filter(item => key(item) === key(best))
      const kinds = new Set(support.map(item => item.evidence?.kind).filter(kind => kind !== 'map'))
      confidence = Math.max(...support.map(item => item.confidence))
      if (kinds.size > 1) confidence = Math.min(.98, confidence + .08)
    }
    const checked = sorted.find(item => item.checked)?.checked
    if (checked) note = [note, checked].filter(Boolean).join(' ')
    const status = field.type !== 'Image' && disagree ? 'conflict' : confidence < .65 || hedged ? 'needs human' : 'filled'
    const evidence = [...new Map([...sorted.map(item => item.evidence), ...superseded.map(item => ({ ...item.evidence, superseded: true }))].map(item => [JSON.stringify(item), item])).values()]
    const result = { status, values, evidence, confidence }
    if (note) result.note = note
    if (status === 'conflict') {
      // One entry per competing answer, so the user can settle the conflict with one tap.
      result.options = [...new Map(sorted.map(item => [key(item), { values: item.values, evidence: item.evidence, confidence: item.confidence }])).values()]
      result.note = [note, 'Sources disagree: ' + result.options.map(option => '“' + option.values.join(', ') + '” (' + option.evidence.label + ')').join(' vs. ') + '.'].filter(Boolean).join(' ')
    }
    return result
  }
  const value = key => all.get(key)?.slice().sort(byPrecedence)[0]?.values[0]
  const personIndex = extracted ? extracted.personCheck : offline.personCheck
  const person = personIndex >= 0 ? segments[personIndex] : null
  const badPhotos = photos.filter(image => !image.confirmedSlots?.length && photoReviewReason(image))
  const mentions = extracted?.photoMentions?.length
    ? extracted.photoMentions.map(mention => ({ id: mention.field, index: mention.segment }))
    : offline.photoMentions
  for (const field of fields) {
    if (['Title','Description'].includes(field.type)) continue
    const key = titleToKey[field.title]
    let result = explain(field, [...(all.get(field.id) || []), ...(all.get(key) || [])])
    // A signature is never filled. Required by the checklist (`required: true` in checklist.types.ts): a person must
    // sign before the segment can be completed, so it is "needs human". An optional one stays "missing".
    if (field.type === 'Signature') result.status = field.required === false ? 'missing' : 'needs human'
    if (/date of birth/i.test(field.title)) {
      // Personal data is prefilled from the conversation and always confirmed by a person.
      const stated = (all.get('dob') || [])[0]
      const evidence = [stated?.evidence, person && transcriptSource(person, personIndex)].filter(Boolean)
      if (stated || person) result = {
        status: 'needs human', values: stated ? stated.values : [], evidence, confidence: stated ? stated.confidence : null,
        note: person ? 'The electricity contract is not in the name of the person who was first asked. Check that this is the account holder’s date of birth.' : 'Personal data: confirm with the customer before it is submitted.',
      }
    }
    if (field.type === 'Checkbox' && /photo quality check/i.test(field.title) && photos.length && !result.values.length) {
      // Stretch goal: the checklist's own photo quality item, filled from the quality checks on every photo.
      const reasons = badPhotos.flatMap(image => [...(image.review?.quality || []), ...(image.quality || [])].map(reason => reason.en).concat(photoReviewReason(image).en))
      const ticked = qualityIssues.filter(([, pattern]) => !reasons.some(reason => pattern.test(reason))).map(([label]) => label)
      const angles = fields.some(other => other.type === 'Image' && new Set((all.get(other.id) || []).filter(item => !item.suggested).map(item => item.values[0])).size > 1)
      result = explain(field, [candidate([...ticked, ...(angles ? ['Important areas photographed from different angles'] : [])],
        source('rule', 'Quality check on ' + photos.length + ' photo' + (photos.length === 1 ? '' : 's') + (badPhotos.length ? ' · ' + badPhotos.length + ' with a problem' : '')), .6)])
      // These boxes are the consultant's own statement. They are pre-ticked, never signed off for them.
      if (result.values.length) result.note = 'Pre-ticked from the automatic check of every photo. The consultant confirms.'
      if (badPhotos.length) {
        result.status = 'needs human'
        result.evidence = [...result.evidence, ...badPhotos.slice(0, 3).map(image => source('photo', image.name, { url: image.url, quote: photoReviewReason(image).en }))]
        result.note = badPhotos.length + ' photo' + (badPhotos.length === 1 ? ' has' : 's have') + ' a quality problem. Retake or confirm before ticking the remaining boxes.'
      } else if (!result.values.length) result = { status: 'missing', values: [], evidence: [], confidence: null }
    }
    if (field.type === 'Image' && result.status === 'missing') {
      const mention = mentions.find(item => (item.id ? item.id === field.id : item.title === field.title) && segments[item.index])
      if (mention) {
        result.evidence = [transcriptSource(segments[mention.index], mention.index)]
        result.note = 'The consultant mentions taking this photo, but it is not in the upload.'
        result.mentioned = true
      }
    }
    if (edits[field.id]?.length && !['Image','Signature'].includes(field.type)) {
      const automatic = result
      result = explain(field, [candidate(edits[field.id], source('manual', 'Consultant correction'), 1)])
      if (key && result.values.length) all.set(key, [candidate(result.values, source('manual', 'Consultant correction'), 1)])
      const agrees = automatic.values.map(normalized).sort().join('|') === result.values.map(normalized).sort().join('|')
      if (agrees && automatic.evidence.length) {
        // The person confirmed what the pipeline found: keep the original evidence next to the confirmation.
        result.evidence = [source('manual', 'Consultant confirmed'), ...automatic.evidence]
      } else if (automatic.values.length && automatic.status !== 'conflict') {
        // A correction stays in place. Evidence that says something else is offered as a suggestion.
        result.suggestion = { values: automatic.values, evidence: automatic.evidence[0] }
      }
    }
    items.push({ ...field, ...result })
  }

  // A photo that shows corrugated sheets fits none of the tile options: the spoken tile type is kept,
  // but a person has to say which roof the photo shows.
  const sheets = (all.get('roofRisk') || []).find(item => item.evidence?.kind === 'photo')
  for (const item of items) {
    if (titleToKey[item.title] !== 'tile' || item.status !== 'filled' || item.evidence[0]?.kind === 'manual' || !sheets) continue
    item.status = 'needs human'
    item.note = [item.note, 'A photo shows corrugated sheets (' + sheets.evidence.label.replace(/ · .*$/, '') + '), which is none of the tile options. Check which roof it shows.'].filter(Boolean).join(' ')
    item.evidence = [...item.evidence, sheets.evidence]
  }

  // Conditional blocks, segments and items are only filled out while they are shown.
  let visible = items
  if (fields.some(field => field.conditions)) {
    for (let pass = 0; pass < 3; pass++) {
      const selected = new Map(visible.map(item => [item.id, new Set(item.status === 'conflict' ? [] : (item.parts || []).filter(part => item.values.some(value => same(value, part.text ?? part.title ?? ''))).map(part => part.id))]))
      const next = items.filter(item => shown(item, selected))
      if (next.length === visible.length && next.every((item, index) => item === visible[index])) break
      visible = next
    }
  }

  const actions = []
  const addAction = (id, order, title, description, options = {}) => actions.push({ id, order, level: 'medium', title, description, ...options })
  const cabinetQuote = promises.find(promise => cabinetPrice(promise.quote))
  if (same(value('cabinet'), 'Yes')) addAction('cabinet', 1, bilingual('Review meter cabinet replacement','Zählerschranktausch prüfen'), bilingual('Include the cabinet review in the offer before equipment is specified.', 'Zählerschrank vor der Geräteauswahl für das Angebot prüfen.'), {
    cost: cabinetQuote ? cabinetPrice(cabinetQuote.quote) : null, evidence: cabinetQuote || all.get('cabinet')?.[0]?.evidence, when: 'planner', icon: 'zap', level: 'high',
  })
  const buildYear = Number(value('buildYear')) || null
  if (value('roofRisk')) {
    // Asbestos cement was banned in Germany in 1993, so the year of construction sharpens the warning.
    const era = buildYear ? (buildYear < 1993 ? ' Built ' + buildYear + ', before the 1993 asbestos ban.' : ' Built ' + buildYear + ', after the 1993 asbestos ban: less likely, still confirm.') : ''
    const eraDe = buildYear ? (buildYear < 1993 ? ' Baujahr ' + buildYear + ', vor dem Asbestverbot 1993.' : ' Baujahr ' + buildYear + ', nach dem Asbestverbot 1993: unwahrscheinlicher, trotzdem klären.') : ''
    addAction('roofRisk', 0, bilingual('Possible asbestos roof: verify the material','Möglicher Asbest: Dachmaterial prüfen'), bilingual('Corrugated fibre cement can contain asbestos. Confirm the material before planning any work on the roof.' + era, 'Wellfaserzement kann Asbest enthalten. Material vor der Arbeitsplanung klären.' + eraDe), { when: 'planner', icon: 'house', level: 'high', evidence: all.get('roofRisk')?.[0]?.evidence })
  }
  const photoActions = [
    ['fuse', 2, 'Photograph the service connection box', 'Hausanschlusskasten fotografieren', 'A missing photo may require a return visit.', 'Ein fehlendes Foto kann einen weiteren Termin erfordern.'],
    ['meter', 3, 'Retake the meter photo', 'Zählerfoto wiederholen', 'Capture the meter number and the 1.8.0 reading.', 'Zählernummer und den Zählerstand 1.8.0 aufnehmen.'],
    ['cabinet', 2, 'Photograph the meter cabinet', 'Zählerschrank fotografieren', 'The planner needs to see the cabinet layout.', 'Die Planung braucht einen Überblick über den Zählerschrank.'],
    ['tile', 4, 'Capture a roof tile close-up', 'Dachziegel aus der Nähe fotografieren', 'Show the profile to identify the mount.', 'Das Profil für die Auswahl der Halterung zeigen.'],
  ]
  for (const [role, order, en, de, hint, hintDe] of photoActions) {
    if (visible.some(item => item.title === guide[role].field && item.status === 'filled')) continue
    if (!visible.some(item => item.title === guide[role].field)) continue
    const bad = photos.find(image => (image.verdict ? image.verdict.slotRole : image.role) === role && !image.confirmedSlots?.length && photoReviewReason(image))
    const title = role === 'meter' && bad?.id === demoMeter.id
      ? bilingual('Capture the meter serial number','Zählernummer fotografieren')
      : role === 'meter' && !bad ? bilingual('Photograph the electricity meter','Stromzähler fotografieren') : bilingual(en,de)
    const needsConfirmation = bad?.review?.status === 'confirm' || bad?.review?.status === 'unavailable'
    addAction('photo-' + role, order, needsConfirmation ? bilingual('Review the ' + guide[role].title.toLowerCase() + ' photo', 'Foto prüfen') : title,
      (bad && photoReviewReason(bad)) || bilingual(hint,hintDe), { when: 'now', role, photoId: needsConfirmation ? bad.id : undefined, icon: 'camera', evidence: bad && source('photo', bad.name, { url: bad.url }) })
  }
  const commonPhotoRoles = new Set(photoActions.map(([role]) => role))
  for (const image of photos) {
    if (commonPhotoRoles.has(image.verdict ? image.verdict.slotRole : image.role) || image.confirmedSlots?.length || !photoReviewReason(image)) continue
    if (guide[image.role] && visible.some(item => item.title === guide[image.role].field && item.status === 'filled')) continue
    addAction('review-photo-' + image.id, 4, bilingual('Review ' + (guide[image.role]?.title || 'photo'), 'Foto prüfen'), photoReviewReason(image),
      { when: 'now', photoId: image.id, icon: 'camera', level: 'low', evidence: source('photo', image.name, { url: image.url }) })
  }
  // One line per photo: a slot that appears in two blocks (PV and heat pump) is still one photo to add.
  const mentioned = [...new Map(visible.filter(item => item.mentioned).map(item => [item.title, item])).values()]
  if (mentioned.length) addAction('missing-upload', 3, bilingual(mentioned.length + ' photo' + (mentioned.length === 1 ? '' : 's') + ' taken on site but not uploaded', mentioned.length + ' Foto' + (mentioned.length === 1 ? '' : 's') + ' vor Ort gemacht, aber nicht hochgeladen'),
    bilingual('The consultant mentions these photos in the conversation: ' + mentioned.map(item => item.title).join('; ') + '. Add them from the camera roll before a second visit is planned.',
      'Im Gespräch werden diese Fotos erwähnt: ' + mentioned.map(item => fieldTitle(item, 'de')).join('; ') + '. Aus der Galerie nachreichen, bevor ein zweiter Termin geplant wird.'),
    { when: 'now', icon: 'camera', evidence: mentioned[0].evidence[0] })
  if (visible.some(item => item.title === guide.tile.field && item.status === 'filled') &&
      visible.some(item => item.title === 'Tile type' && item.status === 'missing')) {
    addAction('confirm-tile-type', 4, bilingual('Confirm the roof tile type','Dachziegeltyp bestätigen'),
      bilingual('Can you identify the tile type from a spare tile, a matching product label, or the roofing documents?',
        'Können Sie den Ziegeltyp anhand eines Ersatzziegels, eines passenden Produktetiketts oder der Dachunterlagen bestätigen?'),
      { when: 'planner', icon: 'house', level: 'low' })
  } else if (!value('material') && visible.some(item => item.title === guide.roof.field && item.status === 'filled') &&
      visible.some(item => item.title === 'Tile type' && item.status === 'missing')) {
    addAction('confirm-roof-covering', 4, bilingual('Confirm the roof covering','Dacheindeckung bestätigen'),
      bilingual('Can you confirm the roof covering from a product label or roofing documents?',
        'Können Sie die Dacheindeckung anhand eines Produktetiketts oder der Dachunterlagen bestätigen?'),
      { when: 'planner', icon: 'house', level: 'low' })
  }
  if (!value('fuseRating') && visible.some(item => item.title === guide.fuse.field && item.status === 'filled')) {
    addAction('fuse-rating', 2, bilingual('Confirm the main fuse rating','Hauptsicherung bestätigen'), bilingual('The enclosure is documented, but the rating is not readable. It is often behind a sealed cover: confirm it from an accessible label or with the grid operator. Do not guess.', 'Der Kasten ist dokumentiert, der Sicherungswert aber nicht lesbar. Oft hinter einer plombierten Abdeckung: anhand eines zugänglichen Schilds oder beim Netzbetreiber klären. Nicht schätzen.'), { when: 'planner', icon: 'zap' })
  }
  if (person) addAction('person', 5, bilingual('Confirm the account holder’s details','Daten der Vertragsinhaberin oder des Vertragsinhabers bestätigen'), bilingual('The electricity contract belongs to a different person. Ask the account holder directly.', 'Der Stromvertrag läuft auf eine andere Person. Die Vertragsdaten direkt bei ihr erfragen.'), { when: 'now', icon: 'user-round', evidence: transcriptSource(person, personIndex) })
  const annual = Number(value('annual'))
  const desired = Number(value('desired')?.match(/\d+(?:\.\d+)?/)?.[0])
  if (annual > 0 && annual < 3500 && desired >= 10) addAction('sizing', 6, bilingual('Review proposed PV size','Geplante PV-Größe prüfen'), bilingual(annual.toLocaleString('en') + ' kWh/year and ' + value('desired') + ' kWp discussed. Check future heat pump, EV and export assumptions.', annual.toLocaleString('de') + ' kWh/Jahr und ' + value('desired') + ' kWp besprochen. Wärmepumpe, E-Auto und Einspeisung berücksichtigen.'), { when: 'planner', icon: 'chart-no-axes-column-increasing', level: 'low', evidence: all.get('desired')?.[0]?.evidence })
  if (!value('timeline') && visible.some(item => titleToKey[item.title] === 'timeline')) addAction('timeline', 7, bilingual('Ask about the project timeline','Nach dem Projektzeitplan fragen'), bilingual('When would you like the installation completed?', 'Wann soll die Anlage fertig installiert sein?'), { when: 'now', icon: 'message-circle', level: 'low' })
  const spoken = (all.get('meterReading') || []).filter(item => item.evidence?.kind === 'transcript')
  const shown180 = (all.get('meterReading') || []).filter(item => item.evidence?.kind === 'photo')
  if (spoken.length && shown180.length && !shown180.some(a => spoken.some(b => sameReading(parseNumber(a.values[0], 'en'), parseNumber(b.values[0], 'en'))))) {
    const fmt = v => (parseNumber(v, 'en') ?? v).toLocaleString('en'), fmtDe = v => (parseNumber(v, 'en') ?? v).toLocaleString('de')
    const said = spoken[0], photoValue = shown180[0]
    addAction('meter-mismatch', 3, bilingual('Check which meter was photographed','Prüfen, welcher Zähler fotografiert wurde'), bilingual(
      'The photo shows 1.8.0 = ' + fmt(photoValue.values[0]) + ' kWh, but ' + fmt(said.values[0]) + ' was read aloud (' + said.evidence.label + '). Different meter or misread?',
      'Das Foto zeigt 1.8.0 = ' + fmtDe(photoValue.values[0]) + ' kWh, vorgelesen wurde ' + fmtDe(said.values[0]) + ' (' + said.evidence.label + '). Anderer Zähler oder verlesen?'),
      { when: 'now', icon: 'triangle-alert', level: photoValue.confidence >= .65 ? 'high' : 'medium', evidence: photoValue.evidence, also: said.evidence })
  }
  if (monument && monument.status !== 'none') {
    const named = ' (' + [monumentHit?.name, monumentHit?.id].filter(Boolean).join(', ') + ')'
    addAction('heritage-register', 1, monument.status === 'listed' ? bilingual('Listed building: clarify the permit','Einzeldenkmal: Erlaubnis klären') : bilingual('Protected ensemble: a permit may be needed','Ensembleschutz: Erlaubnis kann nötig sein'),
      monument.status === 'listed'
        ? bilingual('The address is a listed building in the Bavarian monument register' + named + '. Solar on the roof needs a permit from the monument authority. Clarify before the offer.', 'Die Adresse ist als Einzeldenkmal in der Bayerischen Denkmalliste eingetragen' + named + '. PV auf dem Dach braucht eine denkmalrechtliche Erlaubnis. Vor dem Angebot klären.')
        : bilingual('The address lies in a protected ensemble in the Bavarian monument register' + named + '. The building itself is not listed. Work that changes how the ensemble looks may need a permit. Ask the monument authority before the offer.', 'Die Adresse liegt in einem geschützten Ensemble der Bayerischen Denkmalliste' + named + '. Das Gebäude selbst ist kein Einzeldenkmal. Maßnahmen, die das Erscheinungsbild verändern, können erlaubnispflichtig sein. Vor dem Angebot bei der Denkmalbehörde klären.'),
      { when: 'planner', icon: 'landmark', level: monument.status === 'listed' ? 'high' : 'medium', evidence: all.get('listed')?.find(item => item.evidence.kind === 'opendata')?.evidence || source('opendata', 'Bavarian monument register · ' + [monumentHit?.name, monumentHit?.id].filter(Boolean).join(', ')) })
  }
  const halfTimbered = photoFact('halfTimbered', /yes/i)
  if (halfTimbered && !same(value('listed'), 'No') && !(monument && monument.status !== 'none')) addAction('heritage', 1, bilingual('Check heritage protection','Denkmalschutz prüfen'), bilingual('Half-timbered building in the photos. Ask whether it is listed before planning work on the roof or facade.', 'Fachwerkhaus auf den Fotos. Vor der Planung am Dach oder an der Fassade klären, ob es denkmalgeschützt ist.'), { when: 'planner', icon: 'house', level: 'high', evidence: halfTimbered.evidence })
  const heatPump = segments.some(segment => /heat pump|wärmepumpe/i.test(segment.text))
  const hotWaterItem = visible.find(item => item.title === 'How is hot water supplied?')
  if (heatPump && hotWaterItem?.status === 'filled' && hotWaterItem.values.length && !hotWaterItem.values.includes('Hot water storage tank')) {
    addAction('hot-water-tank', 4, bilingual('Plan a hot water tank','Warmwasserspeicher einplanen'), bilingual('A heat pump needs a hot water storage tank, and only an instantaneous heater was found. Plan the space and cost.', 'Eine Wärmepumpe braucht einen Warmwasserspeicher, gefunden wurde nur ein Durchlauferhitzer. Platz und Kosten einplanen.'), { when: 'planner', icon: 'house', evidence: hotWaterItem.evidence[0] })
  }
  // Domain rules of thumb from the challenge brief: existing systems, obstacles, access and neighbours.
  const existing = [
    same(value('existingPV'), 'Yes') && ['existing PV (also a balcony kit) must be named in the grid operator registration', 'bestehende PV (auch Balkonkraftwerk) muss in der Netzanmeldung stehen'],
    same(value('solarThermal'), 'Yes') && ['solar thermal collectors take roof area and tie into the hot water tank', 'Solarthermie belegt Dachfläche und hängt am Warmwasserspeicher'],
    value('wallboxPresent') && ['an existing wallbox adds to the load on the main fuse', 'eine vorhandene Wallbox belastet die Hauptsicherung zusätzlich'],
  ].filter(Boolean)
  if (existing.length) addAction('existing-systems', 5, bilingual('Existing systems change the plan','Bestehende Anlagen beeinflussen die Planung'),
    bilingual(existing.map(([en]) => en).join('; ').replace(/^./, c => c.toUpperCase()) + '.', existing.map(([, de]) => de).join('; ').replace(/^./, c => c.toUpperCase()) + '.'),
    { when: 'planner', icon: 'zap', evidence: (all.get('existingPV') || all.get('solarThermal') || all.get('wallboxPresent'))?.slice().sort(byPrecedence)[0]?.evidence })
  if (value('obstacles')) addAction('roof-obstacles', 5, bilingual('Roof obstacles reduce the usable area','Dachaufbauten verringern die nutzbare Fläche'),
    bilingual('Visible on the roof: ' + value('obstacles') + '. Plan the module layout and shading around them.', 'Auf dem Dach sichtbar: ' + value('obstacles') + '. Modulbelegung und Verschattung darum planen.'),
    { when: 'planner', icon: 'house', level: 'low', evidence: all.get('obstacles')?.[0]?.evidence })
  const distanceItem = visible.find(item => titleToKey[item.title] === 'distance')
  if (distanceItem?.values[0] === '< 5 m' && distanceItem.status !== 'conflict') addAction('noise-distance', 4, bilingual('Outdoor unit is close to the neighbours','Außengerät steht nah am Nachbarhaus'),
    distanceItem.evidence[0]?.kind === 'map'
      ? bilingual('The map shows a neighbouring building about ' + map?.metres + ' m from this house. The outdoor unit may stand closer: measure on site and check the noise limits before the offer.', 'Laut Karte steht ein Nachbargebäude etwa ' + map?.metres + ' m vom Haus entfernt. Das Außengerät kann näher stehen: vor Ort messen und Schallgrenzwerte vor dem Angebot prüfen.')
      : bilingual('Less than 5 m to the neighbouring building. Check the noise limits and the exact position before the offer.', 'Weniger als 5 m zum Nachbargebäude. Schallgrenzwerte und genaue Position vor dem Angebot prüfen.'),
    { when: 'planner', icon: 'house', evidence: distanceItem.evidence[0] })
  const passage = (all.get('passage') || [])[0]
  const passageWidth = Number(String(passage?.values[0] || '').match(/(\d{2,3})\s*cm wide/)?.[1])
  if (passageWidth && passageWidth < 75) addAction('narrow-access', 4, bilingual('Narrow access to the boiler room','Enger Zugang zum Heizraum'),
    bilingual('The narrowest passage is ' + passage.values[0] + '. Check that the indoor unit and the storage tank fit through.', 'Die engste Stelle ist ' + passage.values[0].replace('wide', 'breit').replace('high', 'hoch') + '. Prüfen, ob Inneneinheit und Speicher durchpassen.'),
    { when: 'planner', icon: 'house', evidence: passage.evidence })
  for (const item of visible.filter(item => item.status === 'conflict')) {
    addAction(item.id, 2, bilingual('Resolve conflicting evidence','Widersprüchliche Angaben klären'), bilingual('“' + item.title + '”: the sources disagree. Pick the right one in the checklist.', '„' + fieldTitle(item, 'de') + '“: Die Quellen widersprechen sich. In der Checkliste die richtige Angabe wählen.'), { when: 'planner', icon: 'triangle-alert', level: 'high', evidence: item.evidence[0] })
  }
  return {
    items: visible, promises,
    actions: actions.filter(action => !confirmed.includes(action.id)).sort((a,b) => (b.cost || 0) - (a.cost || 0) || a.order - b.order),
    facts: {
      house: value('house'), customer: value('customer'), roof: value('material'), wallboxLocation: value('wallboxLocation'), buildYear,
      ...Object.fromEntries(['cabinet','tile','pitch','hotWater','desired','wallbox','timeline'].map(key => {
        const field = visible.find(item => titleToKey[item.title] === key)
        return [key, field?.status === 'conflict' ? { value: null, confidence: field.confidence } : {
          value: field?.values[0] ?? value(key), confidence: field?.confidence ?? all.get(key)?.[0]?.confidence,
        }]
      })),
    },
  }
}

// The filled checklist in the output format suggested in the challenge brief (CONTEXT.md, section 6):
// one entry per item with value, status, confidence, evidence and note, plus the flags.
// Every open item says why it is open, in one short sentence (the brief's "note").
function defaultNote(item) {
  if (item.type === 'Signature') return item.required === false ? 'Optional signature, left empty. A person signs if needed.' : 'Left empty. A person signs on the device before the section can be completed.'
  if (item.status === 'missing') return item.type === 'Image' ? 'Photo missing. Take it on site or ask the homeowner for one.' : 'Not mentioned in the conversation and not seen in a photo. Ask the customer.'
  if (item.status === 'needs human') return item.type === 'Image' ? 'A photo is in this slot, but a person has to confirm it fits.' : 'The answer is not certain enough to file on its own. Confirm it with the customer.'
  return ''
}

/** The counts in the export, the same numbers as Review, Overview and Checklist on screen.
 *  Rule: every checklist field counts once, signatures do not (a person signs, nothing is filled). Signatures are
 *  listed apart: the required ones are "needs human" items in `items`, but not "to check" on screen. */
function summary(result) {
  const fields = result.items.filter(item => item.type !== 'Signature')
  const signatures = result.items.filter(item => item.type === 'Signature')
  const of = status => fields.filter(item => item.status === status).length
  return {
    fields: fields.length, filled: of('filled'), to_check: of('conflict') + of('needs human'), conflicts: of('conflict'), needs_human: of('needs human'), still_open: of('missing'),
    signatures: signatures.length, signatures_required: signatures.filter(item => item.required !== false).length,
    rule: 'Counts are over checklist fields without signatures, as on screen. Signatures are never filled; a required one is exported as "needs human", an optional one as "missing".',
  }
}

export function exportChecklist(result, meta = {}) {
  const evidence = item => item.evidence.filter(source => !source.superseded).map(source =>
    source.kind === 'photo' || (source.kind === 'manual' && source.url) ? { type: 'photo', file: source.file || (source.url?.startsWith('data:') ? source.label.replace(/ · .*$/, '') : source.url), shows: source.label.replace(/ · .*$/, ''), ...(source.ai ? { read_by: 'vision model' } : {}), ...(/ · rule: /.test(source.label) ? { rule: source.label.split(' · rule: ')[1] } : {}), ...(source.kind === 'manual' ? { confirmed_by: 'consultant', despite: source.label.split(' · confirmed by you despite: ')[1] || null } : {}) }
      : source.kind === 'transcript' ? { type: 'transcript', segment: source.index, quote: source.quote, speaker: source.label }
        : source.kind === 'manual' ? { type: 'correction', by: 'consultant' } : { type: source.kind, text: source.label })
  return {
    visit: meta.name || null, generated_at: meta.time || new Date().toISOString(),
    items: Object.fromEntries(result.items.map(item => [item.id, {
      title: item.title, section: item.block + ' · ' + item.section, type: item.type,
      value: item.type === 'Signature' || item.status === 'conflict' ? null : item.type === 'Image' ? [...new Set(evidence(item).filter(source => source.type === 'photo').map(source => source.file))] : item.type === 'Checkbox' ? item.values : item.values[0] ?? null,
      ...(['Radio','Checkbox'].includes(item.type) && item.status !== 'conflict' && item.values.length ? { part_ids: (item.parts || []).filter(part => item.values.some(value => same(value, part.text ?? part.title ?? ''))).map(part => part.id) } : {}),
      ...(item.status === 'conflict' ? { candidates: (item.options || []).map(option => ({ value: item.type === 'Checkbox' ? option.values : option.values[0], confidence: Math.round(option.confidence * 100) / 100, source: option.evidence.label })) } : {}),
      status: item.status,
      ...(item.confidence != null && item.type !== 'Signature' && item.status !== 'conflict' && (item.type !== 'Image' || item.values.length) ? { confidence: Math.round(item.confidence * 100) / 100 } : {}),
      ...(item.evidence.length ? { evidence: evidence(item) } : {}),
      ...(item.note || defaultNote(item) ? { note: item.note || defaultNote(item) } : {}),
    }])),
    // The counts the screens show, by the same rule (home.mjs counts): every field once, signatures apart.
    summary: summary(result),
    // Refused photos stay in the record: what was uploaded, for which slot, and why it was refused.
    rejected_photos: (meta.photos || []).filter(image => image.status === 'rejected').map(image => ({
      file: image.file || image.name, for_slot: image.verdict?.slot || null, verdict: image.verdict?.action || 'retake',
      shows: image.verdict?.subject || null, reason: image.verdict?.message?.en || null, confidence: image.verdict?.confidence ?? null })),
    // Photos waiting for a person to name their slot: kept, filling nothing yet.
    pending_photos: (meta.photos || []).filter(image => image.status === 'pending').map(image => ({
      file: image.file || image.name, for_slot: image.verdict?.slot || null, suggested_slot: image.verdict?.suggested || null,
      shows: image.verdict?.subject || null, reason: image.verdict?.message?.en || null, confidence: image.verdict?.confidence ?? null })),
    flags: result.actions.map(action => ({ id: action.id, level: action.level || 'medium', text: action.title.en + ': ' + action.description.en, for: action.when === 'now' ? 'consultant' : 'planner', ...(action.cost ? { quoted_cost_eur: action.cost } : {}) })),
    // The guided Talk step: questions the consultant marked (the customer will send it, not applicable), and the follow-ups.
    ...(meta.marks && Object.keys(meta.marks).length ? { marked: Object.entries(meta.marks).map(([key, mark]) => ({ question: key.replace(/^fu:/, 'follow-up: '), mark: mark === 'na' ? 'not applicable' : 'customer will send' })) } : {}),
    ...(meta.segments ? { follow_ups: followUps(meta.segments, { result, answers: meta.followUpAnswers || {}, marks: meta.marks || {}, model: meta.extracted?.followUps }).map(item => ({
      id: item.id, tier: item.tier, question: item.question.en, reason: item.reason.en, heard: item.quote, segment: item.index, state: item.state, ...(item.answer ? { answer: item.answer } : {}), source: item.source })) } : {}),
  }
}

export function visitQuestions(result, { photos, segments, language, asked, includeAsked = false }) {
  const spoken = segments.filter(segment => segment.speaker !== 'Copilot').map(segment => segment.text).join(' ')
  const scope = (result.facts.customer || '') + ' ' + spoken
  const hasPhoto = (...roles) => photos.some(photo => photo.status !== 'rejected' && roles.includes(photo.role))
  const heatPump = hasPhoto('heating') || /\b(?:heat pump|wärmepumpe)\b/i.test(scope)
  const solar = hasPhoto('roof', 'tile') || /\b(?:solar|pv|photovoltaik)\b/i.test(scope)
  const missing = title => result.items.some(item => item.title === title && item.status === 'missing')
  const questions = [
    ['timeline', 'When should the project be carried out?', result.actions.some(item => item.id === 'timeline'),
      'When would you like the installation completed?', 'Wann soll die Anlage fertig installiert sein?'],
    ['hot-water', 'How is hot water supplied?', heatPump && !result.facts.hotWater.value,
      'Is your hot water supplied by a storage tank, an instantaneous water heater, or another system?', 'Kommt Ihr Warmwasser aus einem Speicher, einem Durchlauferhitzer oder einem anderen System?'],
    ['pitch', 'Roof pitch', solar && !result.facts.pitch.value,
      'What roof pitch in degrees is shown on the building plan or was measured on site?', 'Welche Dachneigung in Grad steht im Bauplan oder wurde vor Ort gemessen?'],
    ['existing-pv', 'Existing PV system (incl. balcony solar)', solar,
      'Is there already a photovoltaic system at this property, including a plug-in balcony system?', 'Ist an diesem Gebäude bereits eine Photovoltaikanlage oder ein Balkonkraftwerk installiert?'],
  ]
  return questions.filter(([id, field, eligible]) => eligible && missing(field) && (includeAsked || !asked.has(id)))
    .map(([id, field, , en, de]) => ({ id, field, text: language === 'de' ? de : en }))
}

// ---- The guided Talk step: what to ask, how costly it is to miss, and what to ask next. ----
// Questions come from two places, both deterministic and offline:
//   1. the checklist itself (flattenChecklist): every Radio, Checkbox, Freetext and Image field, grouped by title,
//      with a tier (1 costly if missed, 2 important, 3 nice to have), the reason and the exact question in plain words;
//   2. follow-up rules on what was said (followUps): a topic heard in the conversation proposes the question a
//      senior consultant would ask next (old meter cabinet, roof material, heat pump outdoor unit, wallbox, battery…).
// A model, when configured, may add follow-ups through the transcript extraction (extracted.followUps); the rules alone work offline.

/** Tier names, used by the UI through t('talk.tier' + n). */
export const TIERS = [1, 2, 3]

// Checklist fields of the Reonic example, by title: [tier, scope, question EN, question DE, why EN, why DE].
// scope: the field matters only when that topic is part of the visit (heatPump); outside it the tier drops to 3.
// Any other checklist works too: an unknown field is tier 3 and its title is the question.
const FIELD_GUIDE = {
  'Meter cabinet replacement': [1, null, 'Can I see the meter cabinet with the door open? Is there free space for a new meter, and how old is it?', 'Kann ich den Zählerschrank offen sehen? Ist Platz für einen neuen Zähler, und wie alt ist er?', 'A new cabinet costs thousands of euros. It is the most expensive surprise on installation day.', 'Ein neuer Zählerschrank kostet mehrere tausend Euro. Er ist die teuerste Überraschung am Montagetag.'],
  'Is the building listed (heritage protection)?': [1, null, 'Is the building listed, or part of a protected ensemble?', 'Steht das Gebäude unter Denkmalschutz oder in einem geschützten Ensemble?', 'Solar on a listed building needs a permit first. Finding out later stops the project.', 'PV auf einem Denkmal braucht vorher eine Erlaubnis. Wer das spät erfährt, stoppt das Projekt.'],
  'Can scaffolding be put up?': [1, null, 'Is there room for scaffolding along the eaves? Is it your ground or the public pavement?', 'Ist entlang der Traufe Platz für ein Gerüst? Ist das Ihr Grundstück oder der Gehweg?', 'Without space for a scaffold you need a lift or a permit. Both cost extra and delay the installation.', 'Ohne Platz für ein Gerüst braucht es eine Hebebühne oder eine Genehmigung. Beides kostet extra und verzögert die Montage.'],
  'Tile type': [1, null, 'Which roof tiles are these? Is there a spare tile I can look at?', 'Welche Dachziegel sind das? Gibt es einen Ersatzziegel, den ich ansehen kann?', 'The tile decides the roof hooks and their price. A wrong guess means the wrong parts on installation day.', 'Der Ziegel bestimmt die Dachhaken und ihren Preis. Falsch geschätzt heißt falsche Teile am Montagetag.'],
  'How is hot water supplied?': [1, 'heatPump', 'Is your hot water from a storage tank or from an instantaneous water heater?', 'Kommt Ihr Warmwasser aus einem Speicher oder aus einem Durchlauferhitzer?', 'Without a tank a heat pump needs a new one. That is space and cost in the offer.', 'Ohne Speicher braucht eine Wärmepumpe einen neuen. Das kostet Platz und Geld im Angebot.'],
  "How far is the heat pump's location from neighbouring buildings?": [1, 'heatPump', 'Where would the outdoor unit stand, and how far is that from the nearest neighbouring building?', 'Wo würde das Außengerät stehen, und wie weit ist es bis zum nächsten Nachbargebäude?', 'Under 5 m the noise limits can rule the spot out.', 'Unter 5 m können die Schallgrenzwerte den Standort ausschließen.'],
  "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?": [1, 'heatPump', 'On the way to the boiler room, how wide is the narrowest door and how high is the lowest point, in cm?', 'Wie breit ist auf dem Weg zum Heizraum die engste Tür und wie hoch die niedrigste Stelle, in cm?', 'If the indoor unit or the tank does not fit through, the installation fails on the day.', 'Passen Inneneinheit oder Speicher nicht durch, scheitert die Montage am Tag selbst.'],
  'Photos of the meter cabinet': [1, null, 'Take a photo of the whole meter cabinet with the door open.', 'Fotografieren Sie den ganzen Zählerschrank mit offener Tür.', 'The planner decides on a new cabinet from this photo. Without it, someone comes back.', 'Die Planung entscheidet anhand dieses Fotos über einen neuen Zählerschrank. Ohne Foto muss jemand wiederkommen.'],
  'Photo of the service connection box': [1, null, 'Take a photo of the service connection box with its rating label. Do not open sealed covers.', 'Fotografieren Sie den Hausanschlusskasten mit seinem Typenschild. Plombierte Abdeckungen nicht öffnen.', 'The main fuse decides whether a heat pump and a wallbox fit on the grid connection.', 'Die Hauptsicherung entscheidet, ob Wärmepumpe und Wallbox an den Netzanschluss passen.'],
  'Photo of meter 1.8.0 (readable meter number and reading)': [1, null, 'Take a photo of the meter with the meter number and the 1.8.0 reading in one frame.', 'Fotografieren Sie den Zähler mit Zählernummer und Zählerstand 1.8.0 in einem Bild.', 'The grid registration needs both. A missing photo delays it by weeks.', 'Die Netzanmeldung braucht beides. Ein fehlendes Foto verzögert sie um Wochen.'],
  'Roof pitch': [2, null, 'What is the roof pitch in degrees? Is it from the building plan or measured?', 'Wie groß ist die Dachneigung in Grad? Steht sie im Bauplan oder wurde sie gemessen?', 'It decides the mounting system and the yield in the offer.', 'Sie bestimmt das Montagesystem und den Ertrag im Angebot.'],
  'When should the project be carried out?': [2, null, 'When should the installation be finished: as soon as possible, in 2-3, 4-6 or 6-12 months?', 'Wann soll die Anlage fertig sein: so schnell wie möglich, in 2-3, 4-6 oder 6-12 Monaten?', 'It sets the planning queue and the subsidy deadlines.', 'Er bestimmt die Planung und die Fristen der Förderung.'],
  'Desired system size in kWp': [2, null, 'How big should the solar system be, in kWp? Or as much as the roof allows?', 'Wie groß soll die PV-Anlage sein, in kWp? Oder so viel, wie aufs Dach passt?', 'It sets the number of modules, the inverter and the price.', 'Sie bestimmt Modulzahl, Wechselrichter und Preis.'],
  'Ownership': [2, null, 'Do you own the house, and do you live here yourself?', 'Gehört Ihnen das Haus, und wohnen Sie selbst hier?', 'Only the owner can sign the contract. It also changes the subsidy.', 'Nur der Eigentümer kann unterschreiben. Es verändert auch die Förderung.'],
  'Existing PV system (incl. balcony solar)': [2, null, 'Is there already a solar system here, even a plug-in balcony kit?', 'Gibt es hier schon eine PV-Anlage, auch ein Balkonkraftwerk?', 'Existing systems must be named in the grid registration.', 'Bestehende Anlagen müssen in der Netzanmeldung stehen.'],
  'Is there a solar thermal system?': [2, null, 'Is there a solar thermal system on the roof, and does it stay?', 'Gibt es eine Solarthermieanlage auf dem Dach, und bleibt sie?', 'Collectors take roof area and tie into the hot water tank.', 'Kollektoren belegen Dachfläche und hängen am Warmwasserspeicher.'],
  'Meter number': [2, null, 'Can I read the meter number off the meter?', 'Kann ich die Zählernummer am Zähler ablesen?', 'The grid registration needs it. A wrong number delays it.', 'Die Netzanmeldung braucht sie. Eine falsche Nummer verzögert sie.'],
  'Meters need merging?': [2, null, 'Are there several electricity meters in the house? Should they be merged?', 'Gibt es im Haus mehrere Stromzähler? Sollen sie zusammengelegt werden?', 'A second meter changes the cabinet work and the registration.', 'Ein zweiter Zähler verändert die Arbeit am Zählerschrank und die Anmeldung.'],
  'Meter change needed?': [2, null, 'Is it still an old meter with a rotating disc?', 'Ist es noch ein alter Zähler mit Drehscheibe?', 'Old meters are swapped when PV or a heat pump is registered.', 'Alte Zähler werden bei der Anmeldung von PV oder Wärmepumpe getauscht.'],
  'Photos of the roof surfaces': [2, null, 'Take a photo of each roof surface from a safe spot.', 'Fotografieren Sie jede Dachfläche von einem sicheren Standort.', 'The planner lays out the modules from these photos.', 'Die Planung legt die Module anhand dieser Fotos aus.'],
  'Photo of a roof tile': [2, null, 'Take a close-up of a roof tile with its profile.', 'Fotografieren Sie einen Dachziegel aus der Nähe mit seinem Profil.', 'The profile decides the roof hook.', 'Das Profil bestimmt den Dachhaken.'],
  'Photos of the current heating system': [2, 'heatPump', 'Take a photo of the current heating system and its nameplate.', 'Fotografieren Sie die jetzige Heizung und ihr Typenschild.', 'The planner sizes the heat pump and plans the removal from it.', 'Die Planung legt danach die Wärmepumpe und den Rückbau aus.'],
  'Heat pump location outdoors': [2, 'heatPump', 'Take a photo of the spot for the outdoor unit.', 'Fotografieren Sie den Standort für das Außengerät.', 'The planner checks space, distance and the pipe run.', 'Die Planung prüft Platz, Abstand und Leitungsweg.'],
  'Does the customer want smart energy management?': [3, null, 'Would you like an energy manager that runs the heat pump, battery and car on your own solar power?', 'Möchten Sie ein Energiemanagement, das Wärmepumpe, Speicher und Auto mit Ihrem Solarstrom steuert?', 'It changes the components in the offer.', 'Es verändert die Komponenten im Angebot.'],
  'Competing offer received?': [3, null, 'Have you already received another offer?', 'Haben Sie schon ein anderes Angebot bekommen?', 'It helps the planner price the offer.', 'Es hilft der Planung beim Preis.'],
  'Other customer wishes': [3, null, 'Is there anything else we should plan for?', 'Gibt es noch etwas, das wir einplanen sollen?', 'Wishes that are not written down get lost before the offer.', 'Wünsche, die nicht notiert sind, gehen vor dem Angebot verloren.'],
  'Property type': [3, null, 'Is this a single-family, semi-detached or multi-family house?', 'Ist das ein Einfamilien-, Doppel- oder Mehrfamilienhaus?', 'The grid registration asks for it.', 'Die Netzanmeldung fragt danach.'],
  "Customer's date of birth": [3, null, 'What is the date of birth of the person whose name is on the electricity contract?', 'Wie ist das Geburtsdatum der Person, auf die der Stromvertrag läuft?', 'The grid registration needs it. A person always confirms it.', 'Die Netzanmeldung braucht es. Eine Person bestätigt es immer.'],
  'Option for reduced grid fees (§ 14a EnWG)': [3, null, 'Module 1 (a flat discount) or Module 2 (a reduced rate, needs its own meter)?', 'Modul 1 (Pauschale) oder Modul 2 (reduzierter Arbeitspreis, eigener Zähler nötig)?', 'Module 2 needs a second meter in the cabinet.', 'Modul 2 braucht einen zweiten Zähler im Schrank.'],
  'Connection to the control box': [3, null, 'Should the heat pump connect to the control box digitally (EEBUS) or by relay?', 'Soll die Wärmepumpe digital (EEBUS) oder per Relais an die Steuerbox?', 'It decides the wiring in the cabinet.', 'Es bestimmt die Verdrahtung im Schrank.'],
  'Details of the existing system (kWp, inverter type, year installed)': [3, null, 'How big is the existing system, which inverter does it have, and from which year is it?', 'Wie groß ist die bestehende Anlage, welcher Wechselrichter, und aus welchem Jahr?', 'The grid operator asks for it.', 'Der Netzbetreiber fragt danach.'],
  'Meter location': [3, null, 'Where is the meter: basement, hallway or outside?', 'Wo ist der Zähler: Keller, Flur oder außen?', 'The registration asks for it.', 'Die Anmeldung fragt danach.'],
}
// Titles that are not questions to the customer.
const notAsked = /^photo quality check$/i

const spokenText = segments => segments.filter(segment => segment.speaker !== 'Copilot')

/** What the visit is about, from what was said and the photos: only these topics raise their fields to their full tier. */
export function talkScope(segments = [], photos = []) {
  const text = spokenText(segments).map(segment => segment.text).join(' ')
  return {
    talked: text.trim().length > 0,
    heatPump: photos.some(photo => photo.role === 'heating' && photo.status !== 'rejected') || /\bheat ?pumps?\b|wärmepumpe/i.test(text),
  }
}

const quoteOf = item => item.evidence?.find(source => source.kind === 'transcript' && source.quote)?.quote || null

/**
 * The checklist as questions, one per field title (a title in two blocks is one question), with its tier and state.
 * kinds: 'talk' (what a conversation can answer) or 'all' (photos too). marks: { [title]: 'customer' | 'na' }.
 * state: 'answered' (any field of the title has an answer), 'customer', 'na', or 'open'.
 */
export function missedItems(result, { segments = [], photos = [], marks = {}, kinds = 'talk' } = {}) {
  const scope = talkScope(segments, photos)
  const groups = new Map()
  for (const item of result.items) {
    if (!['Radio', 'Checkbox', 'Freetext', 'Image'].includes(item.type) || notAsked.test(item.title)) continue
    if (kinds === 'talk' && item.type === 'Image') continue
    const group = groups.get(item.title) || { key: item.title, title: item.title, type: item.type, items: [] }
    group.items.push(item)
    groups.set(item.title, group)
  }
  const list = [...groups.values()].map((group, order) => {
    const entry = FIELD_GUIDE[group.title]
    const outOfScope = entry?.[1] && scope.talked && !scope[entry[1]]
    const tier = !entry ? 3 : outOfScope ? 3 : entry[0]
    const answered = group.items.find(item => item.status !== 'missing')
    const state = answered ? 'answered' : marks[group.key] || 'open'
    const fallback = group.type === 'Image' ? bilingual('Take a photo: ' + group.title + '.', 'Foto aufnehmen: ' + group.title + '.') : bilingual(group.title.replace(/\?*$/, '?'), group.title.replace(/\?*$/, '?'))
    return {
      key: group.key, title: group.title, type: group.type, ids: group.items.map(item => item.id), field: group.items[0], order, tier,
      state, question: entry ? bilingual(entry[2], entry[3]) : fallback,
      why: entry ? bilingual(entry[4], entry[5]) : bilingual('It is part of your checklist.', 'Es steht in Ihrer Checkliste.'),
      outOfScope: Boolean(outOfScope),
      answer: answered ? { values: answered.values, quote: quoteOf(answered), manual: answered.evidence?.[0]?.kind === 'manual' } : null,
    }
  })
  return list.sort((a, b) => a.tier - b.tier || a.order - b.order)
}

// Follow-up rules. A rule fires on the first spoken segment where its cue matches and its topic was mentioned in the
// same segment or within `window` segments before it. It stays open until `done` is heard from the trigger on, or its
// checklist field is answered. `not` skips a mention that is negated ("No balcony module either?", "We don't have an electric car").
const NEG = /\b(no|not|don't|do not|never|nope|without)\b|\bkein\w*|\bnicht\b|\bnein\b/i
// The clause with the mention is negated, or the next line answers "No".
const negated = (text, cue, next) => NEG.test(String(text).split(/[.?!;]/).find(part => cue.test(part)) || '') || /^\s*(no|nope|nein)\b/i.test(next || '')
const FOLLOW_UPS = [
  { id: 'old-cabinet', tier: 1, window: 8, topic: /meter cabinet|\bcabinet\b|zählerschrank|sicherungskasten/i,
    cue: /\b(old|older|outdated|ancient|wooden|screw[- ]?in|has to go|replac\w*)\b|\balte[nrs]?\b|veraltet|tausch|holzbrett|schraubsicherung/i,
    done: [/\b(photo\w*|picture|pictures)\b|\bfoto/i, /\b(room|space|years?|stays|has to go|free)\b|\b(19|20)\d\d\b|platz|jahre|bleibt|\bfrei\b/i],
    field: 'Meter cabinet replacement',
    title: bilingual('Old meter cabinet', 'Alter Zählerschrank'),
    question: bilingual('How old is the meter cabinet, is there free space for a new meter, and can I photograph it with the door open?', 'Wie alt ist der Zählerschrank, ist Platz für einen neuen Zähler, und darf ich ihn mit offener Tür fotografieren?'),
    reason: bilingual('An old cabinet (wooden board, screw-in fuses, no free space) usually has to be replaced before PV or a heat pump. It is one of the most expensive surprises.', 'Ein alter Schrank (Holzbrett, Schraubsicherungen, kein freier Platz) muss vor PV oder Wärmepumpe meist ersetzt werden. Das ist eine der teuersten Überraschungen.') },
  { id: 'roof-material', tier: text => /corrugat|fib(re|er) cement|eternit|asbest|wellplatt|faserzement/i.test(text) ? 1 : 2, window: 0,
    topic: /\broof\b|\bdach|eternit|corrugat|fib(re|er) cement|wellplatt|faserzement/i,
    cue: /\b(old|corrugated|wavy|sheets?|eternit|asbestos)\b|fib(re|er) cement|wellplatt|faserzement|asbest|\balte[nrs]?\b/i,
    done: [/\b(tiles?|clay|concrete|slate|metal|fibre cement|fiber cement)\b|ziegel|beton|schiefer|blech/i, /\b(19|20)\d\d\b|\byears?\b|jahre/i],
    title: bilingual('Roof material and age', 'Dachmaterial und Alter'),
    question: bilingual('What is the roof covering made of, and when was it laid? Is it fibre cement from before 1993?', 'Woraus ist die Dacheindeckung, und wann wurde sie verlegt? Ist es Faserzement von vor 1993?'),
    reason: bilingual('Corrugated fibre cement from before 1993 can contain asbestos. Removing it needs a specialist and changes the price and the timeline.', 'Wellfaserzement von vor 1993 kann Asbest enthalten. Der Rückbau braucht eine Fachfirma und verändert Preis und Zeitplan.') },
  { id: 'heat-pump-outdoor', tier: 1, window: 0, topic: /\bheat ?pumps?\b|wärmepumpe/i, cue: /\bheat ?pumps?\b|wärmepumpe/i,
    done: [/\b(neighbou?rs?|neighbou?ring)\b[^.?!]{0,80}(\d|\bmetres?\b|\bmeters?\b)|(\d|\bmetres?\b|\bmeters?\b)[^.?!]{0,80}\bneighbou?r|nachbar[^.?!]{0,80}(\d|meter)/i],
    field: "How far is the heat pump's location from neighbouring buildings?",
    title: bilingual('Heat pump outdoor unit', 'Außengerät der Wärmepumpe'),
    question: bilingual('Where would the outdoor unit stand? How far is that from the neighbours\' house and windows, and is noise a concern there?', 'Wo würde das Außengerät stehen? Wie weit ist es bis zum Nachbarhaus und seinen Fenstern, und ist Lärm dort ein Thema?'),
    reason: bilingual('The outdoor unit makes noise. Under 5 m to the neighbours the noise limits can rule the spot out, and the pipe run changes the price.', 'Das Außengerät ist hörbar. Unter 5 m zum Nachbarn können die Schallgrenzwerte den Standort ausschließen, und der Leitungsweg verändert den Preis.') },
  { id: 'hot-water-tank', tier: 1, window: 0, topic: /instantaneous|tankless|combi boiler|no (hot water )?tank|durchlauferhitzer|kombitherme|kein(en)? speicher/i,
    cue: /instantaneous|tankless|combi boiler|no (hot water )?tank|durchlauferhitzer|kombitherme|kein(en)? speicher/i,
    done: [/\b(space|room|fits|square metres?)\b|platz|passt/i],
    title: bilingual('Room for a hot water tank', 'Platz für einen Warmwasserspeicher'),
    question: bilingual('Where could a hot water tank stand? Is there about one square metre of floor and enough height?', 'Wo könnte ein Warmwasserspeicher stehen? Gibt es etwa einen Quadratmeter Fläche und genug Höhe?'),
    reason: bilingual('A heat pump needs a hot water tank. Without the space for one, the system has to change.', 'Eine Wärmepumpe braucht einen Warmwasserspeicher. Ohne Platz dafür muss das System anders geplant werden.') },
  { id: 'access', tier: 1, window: 2, topic: /\b(stairs?|doors?|passage|hallway|basement)\b|treppe|\btür|durchgang|keller/i,
    cue: /\b(narrow|tight|low ceiling|steep|mind your head|watch your head)\b|\beng\b|niedrig|steil|kopf/i,
    done: [/\d+\s*(cm|centimet\w*)|\b(wide|clear|high)\b|\bbreit\b|\bhoch\b/i],
    field: "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?",
    title: bilingual('Narrow or low way in', 'Enger oder niedriger Zugang'),
    question: bilingual('Let me measure the narrowest door and the lowest point on the way to the boiler room: width and height in cm.', 'Ich messe die engste Tür und die niedrigste Stelle auf dem Weg zum Heizraum: Breite und Höhe in cm.'),
    reason: bilingual('If the indoor unit or the tank does not fit through, installation day fails.', 'Passen Inneneinheit oder Speicher nicht durch, scheitert der Montagetag.') },
  { id: 'main-fuse', tier: 1, window: 0, topic: /main fuse|fuse box|connection box|hausanschluss|hauptsicherung/i, cue: /main fuse|fuse box|connection box|hausanschluss|hauptsicherung/i,
    done: [/\b\d{2,3}\s*(a|amps?|ampere)\b|\b(thirty-five|fifty|sixty-three|thirty five)\s*(a|amps?|ampere)\b|\d{2,3}\s*ampere/i],
    title: bilingual('Main fuse rating', 'Wert der Hauptsicherung'),
    question: bilingual('What is the main fuse rating? It is on the label of the service connection box, for example 3 x 35 A. Do not open sealed covers.', 'Wie hoch ist die Hauptsicherung? Das steht auf dem Schild am Hausanschlusskasten, zum Beispiel 3 x 35 A. Plombierte Abdeckungen nicht öffnen.'),
    reason: bilingual('A heat pump and a wallbox draw a lot of current. A main fuse that is too small means a grid upgrade.', 'Wärmepumpe und Wallbox ziehen viel Strom. Ist die Hauptsicherung zu klein, braucht es eine Netzverstärkung.') },
  { id: 'heritage', tier: 1, window: 0, topic: /\b(heritage|listed building|is the house listed|listed\b|monument|protected ensemble)\b|denkmal/i, cue: /\b(heritage|listed|monument|ensemble)\b|denkmal/i,
    done: [/\b(not listed|isn't listed|is not listed|no heritage)\b|kein denkmal|nicht denkmal|nicht unter denkmalschutz/i],
    field: 'Is the building listed (heritage protection)?',
    title: bilingual('Heritage protection', 'Denkmalschutz'),
    question: bilingual('Is the building or the street under heritage protection? Is there a letter from the monument authority?', 'Steht das Gebäude oder die Straße unter Denkmalschutz? Gibt es ein Schreiben der Denkmalbehörde?'),
    reason: bilingual('Solar on a listed building needs a permit first. Without it the project stops.', 'PV auf einem Denkmal braucht vorher eine Erlaubnis. Ohne sie steht das Projekt.') },
  { id: 'wallbox', tier: 2, window: 0, topic: /wall ?box|\bcharger\b|charging point|electric car|\bev\b|e-?auto|elektroauto|ladestation|ladepunkt/i,
    cue: /wall ?box|\bcharger\b|charging point|electric car|\bev\b|e-?auto|elektroauto|ladestation|ladepunkt/i, not: true,
    done: [/\b(garage|carport|driveway|parking|park it|parks)\b|stellplatz|einfahrt|parkt|garage/i, /\d+\s*(m|metres?|meters?)\b|\b(metres?|meters?)\b/i],
    title: bilingual('Wallbox and parking', 'Wallbox und Stellplatz'),
    question: bilingual('Where do you park, and how long is the cable run from the meter cabinet to that spot?', 'Wo parken Sie, und wie lang ist der Kabelweg vom Zählerschrank bis dorthin?'),
    reason: bilingual('The cable length and route decide the wallbox price, and a wallbox adds load on the main fuse.', 'Kabellänge und Leitungsweg bestimmen den Preis der Wallbox, und eine Wallbox belastet die Hauptsicherung.') },
  { id: 'battery', tier: 2, window: 0, topic: /\bbatter(y|ies)\b|batteriespeicher|stromspeicher|\bbatterie\b|heimspeicher/i, cue: /\bbatter(y|ies)\b|batteriespeicher|stromspeicher|\bbatterie\b|heimspeicher/i, not: true,
    done: [/(batter(y|ies)|batterie|speicher)[^.?!]{0,60}\b(basement|cellar|utility|garage|room)\b|\b(basement|cellar|utility room|garage)\b[^.?!]{0,60}batter|(batterie|speicher)[^.?!]{0,60}(keller|raum|garage)/i],
    title: bilingual('Battery location', 'Ort für den Batteriespeicher'),
    question: bilingual('Where would the battery go: basement, utility room or garage? Is it dry and frost-free, and how far from the meter cabinet?', 'Wo soll der Speicher hin: Keller, Hauswirtschaftsraum oder Garage? Ist es dort trocken und frostfrei, und wie weit ist es bis zum Zählerschrank?'),
    reason: bilingual('A battery needs a dry, frost-free place with space and a short cable to the cabinet. The location changes the installation cost.', 'Ein Speicher braucht einen trockenen, frostfreien Platz und einen kurzen Weg zum Zählerschrank. Der Ort verändert die Montagekosten.') },
  { id: 'existing-pv', tier: 2, window: 0, topic: /balcony (module|kit|solar)|plug-in|balkonkraftwerk|steckersolar|existing (pv|solar)|already (have|got) (solar|pv|panels)/i,
    cue: /balcony (module|kit|solar)|plug-in|balkonkraftwerk|steckersolar|existing (pv|solar)|already (have|got) (solar|pv|panels)/i, not: true,
    done: [/\d+\s*(w|watts?|kwp|kw)\b|\b(watts?|kilowatts?)\b/i],
    field: 'Details of the existing system (kWp, inverter type, year installed)',
    title: bilingual('Existing solar system', 'Bestehende PV-Anlage'),
    question: bilingual('How big is the existing system (watts or kWp), which inverter does it use, and from which year is it?', 'Wie groß ist die bestehende Anlage (Watt oder kWp), welcher Wechselrichter, und aus welchem Jahr?'),
    reason: bilingual('Existing systems, even a balcony kit, must be named in the grid registration and count towards the feed-in.', 'Bestehende Anlagen, auch ein Balkonkraftwerk, müssen in die Netzanmeldung und zählen zur Einspeisung.') },
  { id: 'solar-thermal', tier: 2, window: 0, topic: /solar thermal|solarthermie|\bcollectors?\b|kollektor/i, cue: /solar thermal|solarthermie|\bcollectors?\b|kollektor/i,
    done: [/(solar thermal|collectors?|solarthermie|kollektor)[^.?!]{0,60}\b(stays?|comes? off|removed?|goes)\b|\b(stays?|comes? off|removed?)\b[^.?!]{0,40}(solar thermal|collectors?)|(solarthermie|kollektor)[^.?!]{0,60}(bleibt|kommt weg|abbauen)/i],
    title: bilingual('Solar thermal on the roof', 'Solarthermie auf dem Dach'),
    question: bilingual('Is there a solar thermal system now? If so, does it stay or come off, and where is its tank?', 'Gibt es jetzt eine Solarthermie? Wenn ja, bleibt sie oder kommt sie weg, und wo steht ihr Speicher?'),
    reason: bilingual('Collectors take roof area and tie into the hot water tank. Removing them changes the module layout and the tank plan.', 'Kollektoren belegen Dachfläche und hängen am Warmwasserspeicher. Ein Rückbau verändert die Modulbelegung und die Speicherplanung.') },
]
// A number said with a hedge ("about four thousand kilowatt hours", "ten, twelve metres", "so ungefähr 4000 kWh").
const HEDGE = /\b(about|around|roughly|maybe|probably|i think|i guess|something like( that)?|or so)\b|ungefähr|\betwa\b|circa|\bca\.|vielleicht|\bglaube\b|schätz/i
const NUMBER_WORD = '\\d[\\d.,]*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|hundred|thousand'
const AMOUNT = new RegExp('(?:' + NUMBER_WORD + ')(?:[\\s-]+(?:' + NUMBER_WORD + '))*\\s*(?:kwh|kilowatt[\\s-]?hours?|kwp|kilowatt peak|kw\\b|kilowatts?|m\\b|metres?|meters?|cm\\b|centimet\\w*|degrees?|grad|years? old|jahre|litres?|liter)', 'i')
const ROUGH_PAIR = new RegExp('\\b(?:' + NUMBER_WORD + '),\\s*(?:' + NUMBER_WORD + ')\\s+(?:kwh|kwp|metres?|meters?|degrees?|kilowatt\\w*)', 'i')

/**
 * Follow-up questions proposed from what was said, most costly first. Deterministic, English and German.
 * answers: { [id]: typed answer }, marks: { ['fu:' + id]: 'customer' | 'na' }, model: extracted.followUps from the model (optional).
 * Each: { id, tier, title, question, reason (all { en, de }), quote, index, state: 'open'|'answered'|'customer'|'na', source: 'rule'|'model' }.
 */
export function followUps(segments = [], { result, answers = {}, marks = {}, model = [] } = {}) {
  const spoken = segments.map((segment, index) => ({ ...segment, index })).filter(segment => segment.speaker !== 'Copilot' && segment.text)
  const fieldAnswered = title => Boolean(title && result?.items.some(item => item.title === title && item.status !== 'missing'))
  const list = []
  for (const rule of FOLLOW_UPS) {
    const at = spoken.findIndex((segment, position) => rule.cue.test(segment.text) &&
      spoken.slice(Math.max(0, position - rule.window), position + 1).some(other => rule.topic.test(other.text)) &&
      !(rule.not && negated(segment.text, rule.cue, spoken[position + 1]?.text)))
    if (at < 0) continue
    const trigger = spoken[at]
    const after = spoken.slice(at).map(segment => segment.text).join(' \n ')
    const heard = rule.done.every(pattern => spoken.slice(at).some(segment => pattern.test(segment.text)))
    const typed = answers[rule.id]
    const state = typed ? 'answered' : heard || fieldAnswered(rule.field) ? 'answered' : marks['fu:' + rule.id] || 'open'
    list.push({ id: rule.id, tier: typeof rule.tier === 'function' ? rule.tier(after) : rule.tier, title: rule.title, question: rule.question, reason: rule.reason,
      quote: trigger.text, index: trigger.index, timeSeconds: trigger.timeSeconds ?? null, state, answer: typed || null, source: 'rule' })
  }
  // Numbers said with a hedge: confirm them from a bill, a plan or a measurement. At most three, the earliest first.
  let rough = 0
  for (const segment of spoken) {
    if (rough >= 3) break
    if (!((HEDGE.test(segment.text) && AMOUNT.test(segment.text)) || ROUGH_PAIR.test(segment.text))) continue
    if (/€|euro|cents?|percent|prozent|thousand (euros?|of heat)/i.test(segment.text)) continue
    rough++
    const id = 'confirm-number-' + segment.index
    // The quote ends without its own full stop, so the sentence around it does not read “…problem.”.
    const quote = (segment.text.length > 110 ? segment.text.slice(0, 107) + '…' : segment.text).replace(/[.!]+$/, '')
    list.push({ id, tier: 2, title: bilingual('Unclear number', 'Unklare Zahl'),
      question: bilingual('You heard “' + quote + '”. Can we confirm the exact figure from a bill, a plan or a measurement?', 'Gehört: „' + quote + '“. Können wir die genaue Zahl mit Rechnung, Plan oder Messung bestätigen?'),
      reason: bilingual('A guess in the offer becomes a wrong part or a wrong price. The planner needs a measured or documented number.', 'Eine Schätzung im Angebot wird zum falschen Teil oder falschen Preis. Die Planung braucht eine gemessene oder belegte Zahl.'),
      quote: segment.text, index: segment.index, timeSeconds: segment.timeSeconds ?? null, state: answers[id] ? 'answered' : marks['fu:' + id] || 'open', answer: answers[id] || null, source: 'rule' })
  }
  // The model may add follow-ups the rules do not know. They are suggestions like the rules', never answers.
  for (const [position, item] of (Array.isArray(model) ? model : []).entries()) {
    if (!item?.question || list.some(other => normalized(other.question.en) === normalized(item.question))) continue
    const id = 'model-' + position
    const segment = segments[item.segment]
    list.push({ id, tier: [1, 2, 3].includes(item.tier) ? item.tier : 2, title: bilingual(item.topic || 'Follow-up', item.topic || 'Nachfrage'),
      question: bilingual(item.question, item.question_de || item.question), reason: bilingual(item.reason || '', item.reason_de || item.reason || ''),
      quote: segment?.text || null, index: segment ? item.segment : null, timeSeconds: segment?.timeSeconds ?? null,
      state: answers[id] ? 'answered' : marks['fu:' + id] || 'open', answer: answers[id] || null, source: 'model' })
  }
  return list.sort((a, b) => a.tier - b.tier || (a.index ?? 1e9) - (b.index ?? 1e9))
}

/**
 * The one gate of the guided visit. Talk: a transcript exists and every tier 1 question the conversation can answer is
 * answered or marked (the customer will send it, or not applicable). Finish: the same, with the tier 1 photos.
 */
export function talkGate(result, { segments = [], photos = [], marks = {}, phase = 'talk' } = {}) {
  const transcript = spokenText(segments).some(segment => segment.text?.trim())
  const open = missedItems(result, { segments, photos, marks, kinds: phase === 'talk' ? 'talk' : 'all' }).filter(item => item.tier === 1 && item.state === 'open')
  return { ok: transcript && !open.length, transcript, open }
}

export const handWritten = [
  {
    id: 'manual-1', truth: { cabinet: 'Yes', tile: 'Beaver tail', hotWater: 'Instantaneous water heater', wallbox: 'Yes', timeline: null },
    photos: [oldCabinet, beaverTile, badMeter],
    segments: parseTranscript('Homeowner: We would like solar with a wallbox. Can I get you a coffee?\nConsultant: Thanks! Where do you get your hot water?\nHomeowner: There is an instantaneous heater in the bathroom.'),
  },
  {
    id: 'manual-2', truth: { cabinet: 'No', tile: 'Frankfurt pan tile', hotWater: 'Hot water storage tank', wallbox: 'No', timeline: 'In 4-6 months' },
    photos: [newerCabinet, panTile],
    segments: parseTranscript('Homeowner: Sorry about the alarm. There is a hot water tank downstairs.\nConsultant: Is a charge point in scope?\nHomeowner: We’re sticking with the petrol car. You can leave the charger off the quote. Can we do the installation in 4-6 months?'),
  },
  {
    id: 'manual-3', truth: { cabinet: 'Yes', tile: null, hotWater: 'Hot water storage tank', wallbox: 'No', timeline: 'As soon as possible' },
    photos: [oldCabinet, suspectRoof],
    segments: parseTranscript('Homeowner: My son visits on Saturdays. We can skip the wallbox.\nConsultant: How about hot water?\nHomeowner: Still using the hot water tank. We are ready as soon as possible.'),
  },
  {
    id: 'manual-4', truth: { cabinet: 'No', tile: null, hotWater: 'Instantaneous water heater', wallbox: 'Yes', timeline: 'In 2-3 months' },
    photos: [newerCabinet, beaverTile],
    segments: parseTranscript('Consultant: The booking window is helpful.\nHomeowner: In 2-3 months would be good. We want a wallbox, plus solar.\nConsultant: Anything else?\nHomeowner: It is an instantaneous water heater, and the roof has Frankfurt pan tiles, I think.'),
  },
]

export function simulatedVisits() {
  return Array.from({ length: 24 }, (_, index) => {
    const truth = {
      cabinet: index % 2 ? 'Yes' : 'No',
      tile: index & 2 ? 'Beaver tail' : 'Frankfurt pan tile',
      hotWater: index & 4 ? 'Instantaneous water heater' : 'Hot water storage tank',
      wallbox: index & 8 ? 'Yes' : 'No',
      timeline: [null, 'In 2-3 months', 'In 4-6 months'][Math.floor(index / 8)],
    }
    const segments = parseTranscript([
      ['Homeowner: The dog is in the kitchen.', 'Homeowner: Come through the side door.', 'Homeowner: Parking is usually easier here.'][index % 3],
      'Consultant: Let’s talk about hot water first.',
      'Homeowner: We use ' + (truth.hotWater === 'Hot water storage tank' ? 'a hot water tank.' : 'an instantaneous water heater.'),
      truth.wallbox === 'Yes' ? 'Homeowner: We would like solar and a wallbox.' : 'Homeowner: No wallbox for now.',
      'Consultant: And timing?',
      truth.timeline ? 'Homeowner: ' + truth.timeline + ' would work.' : 'Homeowner: I need to check our schedule first.',
    ].join('\n'))
    return { id: 'sim-' + (index + 1), truth, segments, photos: [truth.cabinet === 'Yes' ? oldCabinet : newerCabinet, truth.tile === 'Beaver tail' ? beaverTile : panTile] }
  })
}

// Field-by-field checks of one visit with a `truth` map (scripted and hand-written visits).
export function visitChecks(fields, visit) {
  const { facts } = review(fields, visit)
  return Object.entries(visit.truth).map(([field, expected]) => ({
    field, visit: visit.id, expected, actual: facts[field]?.value ?? null,
    correct: same(facts[field]?.value ?? '', expected ?? ''), confidence: facts[field]?.value == null ? null : facts[field]?.confidence,
  }))
}

function score(fields, visits) {
  return summarize(visits.length, visits.flatMap(visit => visitChecks(fields, visit)))
}

function summarize(visitCount, checks) {
  const bins = Array.from({ length: 5 }, (_, i) => ({ min: i / 5, max: (i+1) / 5, count: 0, correct: 0, predicted: 0 }))
  for (const check of checks) {
    if (check.confidence == null) continue
    const bin = bins[Math.min(bins.length - 1, Math.floor(check.confidence * bins.length))]
    bin.count++
    bin.correct += Number(check.correct)
    bin.predicted += check.confidence
  }
  return {
    visits: visitCount, fields: checks.length, correct: checks.filter(check => check.correct).length,
    misses: checks.filter(check => !check.correct),
    calibration: bins.filter(bin => bin.count).map(bin => ({ ...bin, observed: bin.correct / bin.count, predicted: bin.predicted / bin.count })),
  }
}

// Real Reonic conversations with our photo picks and hand-checked answer keys. The server adds the
// transcript segments. Each expected answer names the segments or photo it comes from, and the
// traps the conversation sets (a guess that is corrected later, a forgotten meter, a changed timeline).
//   value: the single expected answer · values: the expected set (checkbox) · contains: text the answer must include
//   status: the expected status when it matters (for example "needs human")
export const reonicCases = [{
  id: 'reonic-transcript-1', transcript: 'transcript-1.json',
  // old cabinet, rotating-disc meter close-up, 1.8.0 display, 3 × 35 A box, Frankfurt pan tiles,
  // boiler with tank, outside wall, garden location, a photo spoiled by a finger and glare
  photos: [19, 29, 2, 20, 41, 39, 12, 13, 3],
  expected: {
    'Does the customer want smart energy management?': { value: 'Yes', why: 'seg 236–237 (energy manager yes, dynamic tariff no)' },
    'Desired system size in kWp': { value: '10-15 kWp', why: 'seg 222, 225: 10.8 kWp, "ten, eleven is plenty"' },
    'When should the project be carried out?': { value: 'In 4-6 months', why: 'trap: "as soon as possible" (seg 12) becomes "four, five, six months from now. Not before." (seg 294)' },
    'Existing PV system (incl. balcony solar)': { value: 'No', why: 'seg 228–229' },
    'Property type': { value: 'Single-family house', why: 'trap: former three flats, now one house (seg 143–144)' },
    'Meters need merging?': { value: 'Yes', why: 'trap: the homeowner forgot the second active meter (seg 147–150)' },
    'Meter change needed?': { value: 'Yes', why: 'seg 158 + photo 19 (rotating-disc meter)' },
    'Option for reduced grid fees (§ 14a EnWG)': { value: 'Module 1', why: 'seg 163–166' },
    'Apply for a meter?': { value: 'No', why: 'seg 167: no separate meter for the heat pump' },
    'Meter cabinet replacement': { value: 'Yes', why: 'seg 156 + photo 19 (wooden board, screw-in fuses)' },
    'Meter number': { contains: ['1ESY1161204937'], why: 'seg 151, spelled out digit by digit' },
    'If meters are merged: both meter numbers': { contains: ['1ESY1161204937', '1EMH0015882306'], why: 'seg 151, 155' },
    'Meter location': { contains: ['hallway'], why: 'seg 136' },
    'Tile type': { value: 'Frankfurt pan tile', why: 'trap: the homeowner guesses beaver tails (seg 211), the consultant corrects (seg 212); photo 41' },
    'Roof pitch': { contains: ['28'], why: 'trap: guessed at about 25 (seg 208), the drone measures 28 (seg 210)' },
    'How is hot water supplied?': { values: ['Hot water storage tank', 'Instantaneous water heater'], why: 'seg 113 tank, seg 116 attic heater; photo 39' },
    'Can scaffolding be put up?': { value: 'Yes', why: 'seg 187–192' },
    "How far is the heat pump's location from neighbouring buildings?": { value: '10-20 m', why: 'seg 180: paced out at about 14 m' },
    "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?": { contains: ['72', '192'], why: 'seg 100: the door at the bottom, 72 wide and 192 high' },
    "Customer's date of birth": { contains: ['March'], status: 'needs human', why: 'trap: the contract is in the wife\'s name, so her date counts (seg 313–317)' },
  },
  // Flags that must appear, and flags that would be false alarms for this house.
  actions: ['cabinet', 'meter-mismatch', 'person', 'narrow-access'],
  noActions: ['roofRisk', 'heritage', 'hot-water-tank'],
}, {
  id: 'reonic-transcript-2', transcript: 'transcript-2.json',
  // modern cabinet, oil boiler with tanks, solar thermal collectors, concrete pan tiles, connection box
  // without a readable rating, garden strip for the outdoor unit, outside wall, street view
  photos: [16, 28, 38, 17, 42, 6, 12, 8],
  expected: {
    'Desired system size in kWp': { value: 'As much as possible', why: 'seg 77–78, 270: "I want the whole roof used"' },
    'Does the customer want smart energy management?': { value: 'Yes', why: 'seg 271, 276' },
    'When should the project be carried out?': { value: 'In 2-3 months', why: 'trap: "as soon as possible" (seg 312) becomes "two, three months from now" (seg 315, 318)' },
    'Is the building listed (heritage protection)?': { value: 'No', why: 'seg 16–17' },
    'Can scaffolding be put up?': { value: 'Yes', why: 'seg 92–96' },
    'Roof pitch': { contains: ['40'], why: 'seg 62: homeowner estimate for the main roof' },
    'Tile type': { value: 'Frankfurt pan tile', why: 'trap: beaver tails only on the dormers (seg 63–64); photo 17' },
    'Meter cabinet replacement': { value: 'No', why: 'seg 110–111: cabinet from 2000 with a free meter space; photo 16' },
    'How is hot water supplied?': { values: ['Hot water storage tank'], why: 'seg 154: solar tank and boiler tank' },
    'Is there a solar thermal system?': { value: 'Yes', why: 'seg 13, 51, 70; photo 38' },
    "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?": { contains: ['76', '185'], why: 'seg 169–171' },
    "How far is the heat pump's location from neighbouring buildings?": { value: '5-10 m', why: 'trap: the homeowner guesses 10 to 12 m (seg 200), the consultant measures 7.40 m (seg 202)' },
    'Option for reduced grid fees (§ 14a EnWG)': { value: 'Module 1', why: 'seg 134–135' },
    'Apply for a meter?': { value: 'No', why: 'seg 129–134: one meter for the whole house' },
    'Existing PV system (incl. balcony solar)': { value: 'Yes', why: 'trap: "no, nothing" (seg 82) is corrected by the son\'s balcony kit (seg 83–86)' },
    'Details of the existing system (kWp, inverter type, year installed)': { contains: ['800', '2024'], why: 'seg 86–90: two 400 W panels, 800 W micro inverter, installed 2024' },
    'Meter number': { contains: ['1ESY1161842907'], why: 'seg 118' },
    'If meters are merged: both meter numbers': { contains: ['1ESY1161842907', '1EBZ0104472318'], why: 'seg 118, 121' },
    'Meter location': { contains: ['basement'], why: 'seg 106–107' },
    'Property type': { value: 'Single-family house', why: 'trap: three generations live there, but on paper it is one house (seg 27–36)' },
    'Meters need merging?': { value: 'Yes', why: 'seg 115' },
    'Meter change needed?': { value: 'Yes', why: 'seg 126–128: digital, but not smart' },
  },
  actions: ['existing-systems', 'fuse-rating'],
  noActions: ['cabinet', 'roofRisk', 'heritage', 'meter-mismatch', 'hot-water-tank'],
}, {
  id: 'reonic-transcript-3', transcript: 'transcript-3.json',
  // original cabinet on a wooden board, rotating-disc meter, oil boiler with tanks, collectors on the roof,
  // under-sink water heater, inside wall corner (poor photo), side path for the outdoor unit, rear roof view
  photos: [30, 29, 28, 43, 31, 21, 1, 15],
  expected: {
    'Can scaffolding be put up?': { value: 'Yes', why: 'seg 190–191' },
    'Roof pitch': { contains: ['35'], why: 'trap: "the roofer said forty, I think" (seg 187) is replaced by the invoice, 35 degrees (seg 285)' },
    'Tile type': { value: 'Pantile', why: 'seg 189: clay pantiles' },
    'Meter cabinet replacement': { value: 'Yes', status: 'needs human', why: 'the consultant "can\'t say" (seg 119); photo 30 shows a wooden board and screw-in fuses, so replacement is likely but a person decides' },
    'How is hot water supplied?': { values: ['Hot water storage tank', 'Instantaneous water heater'], why: 'seg 26, 80 tank; seg 142–143 heater under the attic washbasin; photo 31' },
    'Is there a solar thermal system?': { value: 'Yes', why: 'seg 32, 183; photo 43' },
    "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?": { contains: ['71', '185'], why: 'seg 68 door 71 wide; seg 63, 70 the lowest point is the beam at 185' },
    "How far is the heat pump's location from neighbouring buildings?": { value: '< 5 m', why: 'trap: "six metres at least" (seg 167), measured 3.60 m (seg 169)' },
    "Customer's date of birth": { contains: ['February'], status: 'needs human', why: 'seg 253' },
    'Option for reduced grid fees (§ 14a EnWG)': { value: 'Module 1', why: 'seg 255–259: no second meter' },
    'Connection to the control box': { value: 'EEBUS (digital)', why: 'seg 259' },
    'Apply for a meter?': { value: 'No', why: 'seg 256–259' },
    'Meter number': { contains: ['1ITR0057214869'], why: 'seg 126' },
    'Meter location': { contains: ['hall'], why: 'seg 113' },
    'Meters need merging?': { value: 'No', why: 'seg 128–129: only one meter' },
    'Meter change needed?': { value: 'Yes', why: 'seg 121–123: rotating-disc meter; photos 30, 29' },
  },
  actions: ['noise-distance', 'narrow-access', 'existing-systems', 'photo-tile'],
  noActions: ['roofRisk', 'heritage', 'hot-water-tank'],
}]

export function caseVisit(reonicCase, segments) {
  return { ...reonicCase, segments, photos: reonicCase.photos.map(labelledPhoto) }
}

const compact = value => normalized(value).replace(/[\s-]/g, '')
function matches(item, expected) {
  const values = item?.values || []
  if (expected.status && item?.status !== expected.status) return false
  if (expected.value) return values.length > 0 && same(values[0], expected.value)
  if (expected.values) return values.map(normalized).sort().join('|') === expected.values.map(normalized).sort().join('|')
  return expected.contains.every(part => values.some(v => compact(v).includes(compact(part))))
}

// Checks of one real Reonic case: expected answers, flags that must fire and flags that must not.
export function caseChecks(fields, visit) {
  const { items, actions } = review(fields, visit)
  const ids = new Set(actions.map(action => action.id))
  return [
    ...Object.entries(visit.expected).map(([title, expected]) => {
      const item = items.find(item => item.title === title && item.values.length) || items.find(item => item.title === title)
      const correct = matches(item, expected)
      return { field: title, visit: visit.id, expected: (expected.value ?? (expected.values || expected.contains).join(' + ')) + (expected.status ? ' [' + expected.status + ']' : ''),
        actual: item?.values.length ? item.values.join(', ') + (expected.status ? ' [' + item.status + ']' : '') : null, correct, why: expected.why, confidence: item?.values.length ? item.confidence : null }
    }),
    ...visit.actions.map(id => ({ field: 'flag ' + id, visit: visit.id, expected: 'raised', actual: ids.has(id) ? 'raised' : null, correct: ids.has(id), confidence: null })),
    ...visit.noActions.map(id => ({ field: 'no flag ' + id, visit: visit.id, expected: 'not raised', actual: ids.has(id) ? 'raised' : 'not raised', correct: !ids.has(id), confidence: null })),
  ]
}

export function scoreCases(fields, cases) {
  return summarize(visitsOf(cases), cases.flatMap(visit => caseChecks(fields, visit)))
}
const visitsOf = list => list.length

export async function runSuite(fields, simulated = simulatedVisits(), label = 'Scripted variants', runManual, realCases = []) {
  const manual = runManual ? await runManual(handWritten) : handWritten
  const suites = [{ label, ...score(fields, simulated) }, { label: 'Hand-written visits', ...score(fields, manual) }]
  if (realCases.length) suites.unshift({ label: realCases.length === 1 ? 'Reonic transcript (real conversation, our photo picks and answer key)' : 'Reonic transcripts 1 to ' + realCases.length + ' (real conversations, our photo picks and answer keys)', real: true, ...scoreCases(fields, realCases) })
  return { suites, sample: simulated[0].segments }
}
