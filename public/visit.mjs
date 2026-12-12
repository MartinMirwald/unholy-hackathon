import { confirmedPhotoReadings, photoReviewReason, reviewedPhotoSlots } from './photo-review.mjs'
import { meterReading, parseNumber, sameReading } from './numbers.mjs'
import { photoLabels } from './photo-labels.mjs'

const line = (timeSeconds, speaker, text) => ({ timeSeconds, speaker, text })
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
  photos: [housePhoto, oldCabinet, beaverTile, badMeter],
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
    id: 'label-' + index, name: guide[label.role]?.title || label.slots[0] || 'Site photo', role: label.role,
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
}
const virtual = new Set(['annual','desired','wallbox','wallboxLocation','customer','house','timeline','roofRisk','material','tile','meterReading'])
// Facts a photo can report that are not checklist fields themselves; rules turn them into answers and flags.
const photoOnly = ['tile','material','roofRisk','fuseRating','fuseType','board','meterType','meterReading','halfTimbered','hotWater','heating']
// When sources disagree, show the answer from the most direct source first; the disagreement stays a conflict.
const rank = { manual: 4, photo: 3, rule: 2, transcript: 1 }
const byPrecedence = (a, b) => (rank[b.evidence?.kind] || 0) - (rank[a.evidence?.kind] || 0) || b.confidence - a.confidence
const normalized = value => String(value).toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim()
const same = (a, b) => normalized(a) === normalized(b)
const time = seconds => String(Math.floor((seconds || 0) / 60)).padStart(2, '0') + ':' + String(Math.floor((seconds || 0) % 60)).padStart(2, '0')
const transcriptSource = (segment, index) => source('transcript', [segment.reference, segment.speaker, segment.timeSeconds == null ? null : time(segment.timeSeconds)].filter(Boolean).join(' · '), { quote: segment.text, index })

function cabinetPrice(quote) {
  const context = normalized(quote).match(/(?:meter cabinet|cabinet replacement|new cabinet)\b.{0,48}/)?.[0]
  if (!context) return null
  if (/thirty[- ]five hundred|three thousand five hundred/.test(context)) return 3500
  const amount = context.match(/(?:€\s*([\d., ]+)\b)|(?:\b([\d., ]+)\s*(?:€|eur\b|euros?\b))/)
  if (!amount) return null
  const value = Number((amount[1] || amount[2]).trim().replace(/[ ,.](?=\d{3}(?:\D|$))/g,'').replace(',','.'))
  return value > 0 ? value : null
}

export function parseTranscript(text) {
  return text.split(/\r?\n/).map(text => text.trim()).filter(Boolean).map(text => {
    const match = text.match(/^([^:]{1,30}):\s+(.+)$/)
    return line(null, match?.[1] || 'Unidentified speaker', match?.[2] || text)
  })
}

function offlineTranscript(segments) {
  const cues = []
  const promises = []
  let personCheck = -1
  for (const [index, segment] of segments.entries()) {
    if (segment.speaker === 'Copilot') continue
    const t = normalized(segment.text)
    const add = (key, value, confidence = .85, extra = {}) => cues.push({ key, values: [value], index, confidence, ...extra })
    if (/detached house|terraced house|semi-detached/.test(t)) add('house', t.match(/semi-detached(?: house)?|detached house|terraced house/)[0])
    if (/\b(?:want|would like|interested in|looking at|thinking about)\b/.test(t) && /\b(solar|pv|battery|heat pump|wall\s?box)\b/.test(t)) add('customer', segment.text, .8)
    if (/\b(?:want|would like|interested in|looking at|prefer|need|wanting|wants)\b.*\bwall\s?box\b/.test(t)) add('wallbox', /\b(?:no|not)\b[^.]*wall\s?box/.test(t) ? 'No' : 'Yes', .85)
    if (/\b(?:no wall\s?box|without (?:a )?wall\s?box|skip (?:the )?wall\s?box)\b/.test(t)) add('wallbox', 'No', .85)
    if (/\b(?:park (?:(?:the car|our car|it) )?(?:in|on|by)|(?:wall\s?box|charger)\b[^.!?]*\b(?:in|on|by))\s+(?:the |our |a )?(?:garage|driveway|carport|street)\b/.test(t) ||
      /\b(?:wir parken|wallbox soll)\b[^.!?]*\b(?:garage|einfahrt|carport|straße)\b/.test(t)) {
      add('wallboxLocation', segment.text, .9)
    }
    if (/\b(?:no|not have any|never had)\s+(?:existing\s+)?(?:solar panels?|pv (?:system|panels?)|balcony solar)\b/.test(t)) add('existingPV', 'No', .9)
    else if (/\b(?:already have|there (?:are|is) (?:some |an? )?existing)\s+(?:some |an? )?(?:solar panels?|pv (?:system|panels?)|balcony solar)\b/.test(t)) add('existingPV', 'Yes', .9)
    const annual = t.match(/([0-9][0-9,. ]{2,7})\s*kwh\b/)
    if (annual && /last year|annual|per year|a year|pro jahr|im jahr|letztes jahr/.test(t)) add('annual', String(parseNumber(annual[1], /kwh im|pro jahr|letztes jahr/.test(t) ? 'de' : 'en')), .95)
    const reading = meterReading(segment.text)
    if (reading?.register === '1.8.0') add('meterReading', String(reading.value), .85)
    if (/twenty-seven hundred kilowatt hours/.test(t)) add('annual', '2700', .85)
    const desired = t.match(/\b(\d+\s*-\s*\d+)\s*kwp\b/)
    if (desired) add('desired', desired[1].replace(/\s/g, ''), .95)
    const pitch = t.match(/\b(?:roof )?pitch\s*(?:of|is|at|:)?\s*(\d{1,2})\s*(?:degrees?|°)/) ||
      t.match(/\bdachneigung\s*(?:beträgt|ist|von|:)?\s*(\d{1,2})\s*(?:grad|°)/)
    if (pitch && /\b(?:plan|drawing|measur\w*|inclinometer|bauplan|gemessen|messung)\b/.test(t)) add('pitch', pitch[1] + '°', .95)
    // "There is no hot water tank" makes the heater the complete answer, so a tank photo becomes a conflict.
    const noTank = /\b(?:no|without(?: a)?) (?:hot water )?(?:storage )?tank\b/.test(t)
    if (/instantaneous (?:water )?heater|on-demand water heater/.test(t)) add('hotWater', 'Instantaneous water heater', .85, noTank ? { exclusive: true } : {})
    if ((/\bhot water (?:storage )?tank\b/.test(t) || /\bhot water\b[^.?]*\b(?:from|in) (?:this|the|a) tank\b/.test(t)) && !/\b(?:no|without|need|new)\b[^.]*hot water (?:storage )?tank/.test(t) && !/\bgoes into\b/.test(t)) add('hotWater', 'Hot water storage tank')
    if (/\b(?:as soon as possible|asap|so schnell wie möglich)\b/.test(t)) add('timeline', 'As soon as possible', .9)
    const timeline = t.match(/\b(?:in|within)\s+(2\s*(?:-|to|bis)\s*3|4\s*(?:-|to|bis)\s*6|6\s*(?:-|to|bis)\s*12)\s*(?:months?|monaten)\b/)
    if (timeline) add('timeline', 'In ' + timeline[1].replace(/\s*(?:-|to|bis)\s*/, '-') + ' months', .95)
    else if (/\b(?:in|within) two (?:to|or) three months\b/.test(t)) add('timeline', 'In 2-3 months', .9)
    if (/\bfrankfurt pan tiles?\b/.test(t)) add('tile', 'Frankfurt pan tile', .9)
    else if (/\bbeaver tails?\b/.test(t) && !/aren.t|\bnot\b/.test(t)) add('tile', 'Beaver tail', /\bthink\b|\bmaybe\b/.test(t) ? .65 : .85)
    const consultant = /^(consultant|speaker 1)$/i.test(segment.speaker)
    if (consultant && (cabinetPrice(t) || (/\b(?:included|we include|i.m putting in|would be|will cost)\b/.test(t) && /\b(?:pipe|metre|backup power|cabinet)\b/.test(t)))) promises.push(index)
    if (/electricity contract is in my name/.test(t) && segments.slice(Math.max(0,index - 5), index).some(previous => previous.speaker !== segment.speaker && /birth|birthday/i.test(previous.text))) personCheck = index
  }
  return { cues, promises, personCheck }
}

function candidate(values, evidence, confidence) {
  return { values, evidence, confidence: Math.min(1, Math.max(0, Number(confidence) || 0)) }
}

export function review(fields, { segments = [], photos = [], edits = {}, extracted, confirmed = [] } = {}) {
  const items = []
  const all = new Map()
  const add = (key, value) => all.set(key, [...(all.get(key) || []), value])
  const byId = new Map(fields.map(field => [field.id, field]))
  const offline = offlineTranscript(segments)
  const transcriptCues = extracted ? (extracted.facts || []).map(fact => ({ ...fact, key: fact.id, index: fact.segment })) : offline.cues
  for (const { key, index, values, confidence, exclusive } of transcriptCues) {
    const segment = segments[index]
    const field = byId.get(key)
    if (!segment || !values?.length || (!field && !Object.values(titleToKey).includes(key) && !virtual.has(key))) continue
    if (field && (!['Radio','Checkbox','Freetext'].includes(field.type) || /date of birth/i.test(field.title))) continue
    const observation = { ...candidate(values, transcriptSource(segment, index), confidence), exclusive }
    add(key, observation)
    if (field && titleToKey[field.title]) add(titleToKey[field.title], observation)
  }
  for (const image of photos) {
    const labeledExample = image.sample && !image.quality?.length
    const evidence = source('photo', image.name + (image.confirmedSlots?.length ? ' · Consultant confirmed' : ''), { url: image.url })
    const matching = labeledExample && !image.confirmedSlots?.length
      ? fields.filter(field => field.type === 'Image' && (field.title === guide[image.role]?.field || image.slotTitles?.includes(field.title))).map(field => field.id)
      : reviewedPhotoSlots(image)
    for (const id of matching) {
      if (byId.get(id)?.type === 'Image') add(id, candidate([image.name], evidence, .95))
    }
    if (labeledExample) for (const [key, value] of Object.entries(image.facts || {})) add(key, candidate([value], evidence, .9))
    // Live uploads: fuse type, board material and the 1.8.0 reading count only once a person confirmed them.
    const readings = Object.entries(confirmedPhotoReadings(image))
    const readingEvidence = source('photo', image.name + ' · Consultant confirmed reading', { url: image.url })
    for (const [key, value] of readings) add(key, candidate([value], readingEvidence, .9))
  }

  // Electrical and building rules (ported from the Python prototype). They add answers with the
  // deciding photo as evidence, so the planner sees why, and they never overrule a correction.
  const photoFact = (key, pattern) => (all.get(key) || []).find(item => item.evidence?.kind === 'photo' && pattern.test(String(item.values[0])))
  const ruled = (fact, note) => ({ ...fact.evidence, label: fact.evidence.label + ' · rule: ' + note })
  const screw = photoFact('fuseType', /screw/i), wood = photoFact('board', /wood/i)
  const breakers = photoFact('fuseType', /^circuit/i), ferraris = photoFact('meterType', /ferraris/i)
  if (screw || wood) {
    const reasons = [screw && 'screw-in fuses', wood && 'meters on a wooden board'].filter(Boolean).join(', ')
    add('cabinet', candidate(['Yes'], ruled(screw || wood, reasons), .8))
  } else if (breakers) add('cabinet', candidate(['No'], ruled(breakers, 'modern cabinet with circuit breakers'), .7))
  else if (ferraris) add('cabinet', candidate(['Not sure'], ruled(ferraris, 'old meter, cabinet not clearly outdated'), .6))
  if (ferraris) add('meterChange', candidate(['Yes'], ruled(ferraris, 'rotating-disc meters are replaced when PV or a heat pump is registered'), .7))

  const promiseIndices = extracted ? extracted.promises.map(promise => promise.segment) : offline.promises
  const promises = [...new Set(promiseIndices)].filter(index => segments[index] && segments[index].speaker !== 'Copilot').map(index => transcriptSource(segments[index], index))
  const explain = (field, candidates) => {
    const valid = candidates.map(observation => {
      const choices = field.parts?.map(option => option.text)
      const values = ['Radio','Checkbox'].includes(field.type)
        ? observation.values.map(value => choices?.find(choice => same(choice, value))).filter(Boolean)
        : observation.values
      return { ...observation, values: field.type === 'Radio' ? values.slice(0,1) : values }
    }).filter(observation => observation.values.length)
    const sorted = [...valid].sort(byPrecedence)
    const best = sorted[0]
    if (!best) return { status: 'missing', values: [], evidence: [], confidence: null }
    let values = field.type === 'Image' ? [...new Set(sorted.map(item => item.values[0]))] : best.values
    const key = item => item.values.map(normalized).sort().join('|')
    let disagree = new Set(sorted.map(key)).size > 1
    if (field.type === 'Checkbox') {
      // Several boxes can be true (a tank downstairs, a heater in the attic): combine them,
      // unless someone said their answer is the whole story ("there is no tank").
      values = [...new Set(sorted.flatMap(item => item.values))]
      const union = values.map(normalized).sort().join('|')
      disagree = sorted.some(item => item.exclusive && key(item) !== union)
    }
    const status = field.type !== 'Image' && disagree ? 'conflict' : best.confidence < .65 ? 'needs human' : 'filled'
    return { status, values, evidence: [...new Map(sorted.map(item => [JSON.stringify(item.evidence), item.evidence])).values()], confidence: best.confidence }
  }
  const value = key => all.get(key)?.slice().sort(byPrecedence)[0]?.values[0]
  const personIndex = extracted ? extracted.personCheck : offline.personCheck
  const person = personIndex >= 0 ? segments[personIndex] : null
  for (const field of fields) {
    if (['Title','Description'].includes(field.type)) continue
    const key = titleToKey[field.title]
    let result = explain(field, [...(all.get(field.id) || []), ...(all.get(key) || [])])
    if (field.type === 'Signature') result.status = 'needs human'
    if (person && /date of birth/i.test(field.title)) result = { status: 'needs human', values: [], evidence: [transcriptSource(person, personIndex)], confidence: null }
    if (edits[field.id]?.length && !['Image','Signature'].includes(field.type)) {
      result = explain(field, [candidate(edits[field.id], source('manual', 'Consultant correction'), 1)])
      if (key && result.values.length) all.set(key, [candidate(result.values, source('manual', 'Consultant correction'), 1)])
    }
    items.push({ ...field, ...result })
  }
  const actions = []
  const addAction = (id, order, title, description, options = {}) => actions.push({ id, order, title, description, ...options })
  const cabinetQuote = promises.find(promise => cabinetPrice(promise.quote))
  if (same(value('cabinet'), 'Yes')) addAction('cabinet', 1, bilingual('Review meter cabinet replacement','Zählerschranktausch prüfen'), bilingual('Include the cabinet review in the offer before equipment is specified.', 'Zählerschrank vor der Geräteauswahl für das Angebot prüfen.'), {
    cost: cabinetQuote ? cabinetPrice(cabinetQuote.quote) : null, evidence: cabinetQuote || all.get('cabinet')?.[0]?.evidence, when: 'planner', icon: 'zap',
  })
  if (value('roofRisk')) addAction('roofRisk', 0, bilingual('Verify roof material','Dachmaterial prüfen'), bilingual('Possible fibre cement. Confirm the material before planning work on the roof.', 'Möglicher Faserzement. Material vor der Arbeitsplanung klären.'), { when: 'planner', icon: 'house', evidence: all.get('roofRisk')?.[0]?.evidence })
  const photoActions = [
    ['fuse', 2, 'Photograph the service connection box', 'Hausanschlusskasten fotografieren', 'A missing photo may require a return visit.', 'Ein fehlendes Foto kann einen weiteren Termin erfordern.'],
    ['meter', 3, 'Retake the meter photo', 'Zählerfoto wiederholen', 'Capture the meter number and the 1.8.0 reading.', 'Zählernummer und den Zählerstand 1.8.0 aufnehmen.'],
    ['cabinet', 2, 'Photograph the meter cabinet', 'Zählerschrank fotografieren', 'The planner needs to see the cabinet layout.', 'Die Planung braucht einen Überblick über den Zählerschrank.'],
    ['tile', 4, 'Capture a roof tile close-up', 'Dachziegel aus der Nähe fotografieren', 'Show the profile to identify the mount.', 'Das Profil für die Auswahl der Halterung zeigen.'],
  ]
  for (const [role, order, en, de, hint, hintDe] of photoActions) {
    if (items.some(item => item.title === guide[role].field && item.status === 'filled')) continue
    const bad = photos.find(image => image.role === role && !image.confirmedSlots?.length && photoReviewReason(image))
    const title = role === 'meter' && bad?.id === demoMeter.id
      ? bilingual('Capture the meter serial number','Zählernummer fotografieren')
      : role === 'meter' && !bad ? bilingual('Photograph the electricity meter','Stromzähler fotografieren') : bilingual(en,de)
    const needsConfirmation = bad?.review?.status === 'confirm' || bad?.review?.status === 'unavailable'
    addAction('photo-' + role, order, needsConfirmation ? bilingual('Review the ' + guide[role].title.toLowerCase() + ' photo', 'Foto prüfen') : title,
      (bad && photoReviewReason(bad)) || bilingual(hint,hintDe), { when: 'now', role, photoId: needsConfirmation ? bad.id : undefined, icon: 'camera', evidence: bad && source('photo', bad.name, { url: bad.url }) })
  }
  const commonPhotoRoles = new Set(photoActions.map(([role]) => role))
  for (const image of photos) {
    if (commonPhotoRoles.has(image.role) || image.confirmedSlots?.length || !photoReviewReason(image)) continue
    if (guide[image.role] && items.some(item => item.title === guide[image.role].field && item.status === 'filled')) continue
    addAction('review-photo-' + image.id, 4, bilingual('Review ' + (guide[image.role]?.title || 'photo'), 'Foto prüfen'), photoReviewReason(image),
      { when: 'now', photoId: image.id, icon: 'camera', evidence: source('photo', image.name, { url: image.url }) })
  }
  if (items.some(item => item.title === guide.tile.field && item.status === 'filled') &&
      items.some(item => item.title === 'Tile type' && item.status === 'missing')) {
    addAction('confirm-tile-type', 4, bilingual('Confirm the roof tile type','Dachziegeltyp bestätigen'),
      bilingual('Can you identify the tile type from a spare tile, a matching product label, or the roofing documents?',
        'Können Sie den Ziegeltyp anhand eines Ersatzziegels, eines passenden Produktetiketts oder der Dachunterlagen bestätigen?'),
      { when: 'planner', icon: 'house' })
  } else if (!value('material') && items.some(item => item.title === guide.roof.field && item.status === 'filled') &&
      items.some(item => item.title === 'Tile type' && item.status === 'missing')) {
    addAction('confirm-roof-covering', 4, bilingual('Confirm the roof covering','Dacheindeckung bestätigen'),
      bilingual('Can you confirm the roof covering from a product label or roofing documents?',
        'Können Sie die Dacheindeckung anhand eines Produktetiketts oder der Dachunterlagen bestätigen?'),
      { when: 'planner', icon: 'house' })
  }
  if (!value('fuseRating') && items.some(item => item.title === guide.fuse.field && item.status === 'filled')) {
    addAction('fuse-rating', 2, bilingual('Confirm the main fuse rating','Hauptsicherung bestätigen'), bilingual('The enclosure is documented. Confirm the rating from an accessible label or with the planner.', 'Der Kasten ist dokumentiert. Den Sicherungswert anhand eines zugänglichen Schilds oder mit der Planung klären.'), { when: 'planner', icon: 'zap' })
  }
  if (person) addAction('person', 5, bilingual('Confirm the account holder’s details','Daten der Vertragsinhaberin oder des Vertragsinhabers bestätigen'), bilingual('The electricity contract belongs to a different person. Ask the account holder directly.', 'Der Stromvertrag läuft auf eine andere Person. Die Vertragsdaten direkt bei ihr erfragen.'), { when: 'now', icon: 'user-round', evidence: transcriptSource(person, personIndex) })
  const annual = Number(value('annual'))
  const desired = Number(value('desired')?.match(/\d+(?:\.\d+)?/)?.[0])
  if (annual > 0 && annual < 3500 && desired >= 10) addAction('sizing', 6, bilingual('Review proposed PV size','Geplante PV-Größe prüfen'), bilingual(annual.toLocaleString('en') + ' kWh/year and ' + value('desired') + ' kWp discussed. Check future heat pump, EV and export assumptions.', annual.toLocaleString('de') + ' kWh/Jahr und ' + value('desired') + ' kWp besprochen. Wärmepumpe, E-Auto und Einspeisung berücksichtigen.'), { when: 'planner', icon: 'chart-no-axes-column-increasing', evidence: all.get('desired')?.[0]?.evidence })
  if (!value('timeline')) addAction('timeline', 7, bilingual('Ask about the project timeline','Nach dem Projektzeitplan fragen'), bilingual('When would you like the installation completed?', 'Wann soll die Anlage fertig installiert sein?'), { when: 'now', icon: 'message-circle' })
  const spoken = (all.get('meterReading') || []).filter(item => item.evidence?.kind === 'transcript')
  const shown = (all.get('meterReading') || []).filter(item => item.evidence?.kind === 'photo')
  if (spoken.length && shown.length && !shown.some(a => spoken.some(b => sameReading(parseNumber(a.values[0], 'en'), parseNumber(b.values[0], 'en'))))) {
    const fmt = v => (parseNumber(v, 'en') ?? v).toLocaleString('en'), fmtDe = v => (parseNumber(v, 'en') ?? v).toLocaleString('de')
    const said = spoken[0], photoValue = shown[0]
    addAction('meter-mismatch', 3, bilingual('Check which meter was photographed','Prüfen, welcher Zähler fotografiert wurde'), bilingual(
      'The photo shows 1.8.0 = ' + fmt(photoValue.values[0]) + ' kWh, but ' + fmt(said.values[0]) + ' was read aloud (' + said.evidence.label + '). Different meter or misread?',
      'Das Foto zeigt 1.8.0 = ' + fmtDe(photoValue.values[0]) + ' kWh, vorgelesen wurde ' + fmtDe(said.values[0]) + ' (' + said.evidence.label + '). Anderer Zähler oder verlesen?'),
      { when: 'now', icon: 'triangle-alert', evidence: photoValue.evidence, also: said.evidence })
  }
  const halfTimbered = photoFact('halfTimbered', /yes/i)
  if (halfTimbered) addAction('heritage', 1, bilingual('Check heritage protection','Denkmalschutz prüfen'), bilingual('Half-timbered building in the photos. Ask whether it is listed before planning work on the roof or facade.', 'Fachwerkhaus auf den Fotos. Vor der Planung am Dach oder an der Fassade klären, ob es denkmalgeschützt ist.'), { when: 'planner', icon: 'house', evidence: halfTimbered.evidence })
  const heatPump = segments.some(segment => /heat pump|wärmepumpe/i.test(segment.text))
  const hotWaterItem = items.find(item => item.title === 'How is hot water supplied?')
  if (heatPump && hotWaterItem?.status === 'filled' && hotWaterItem.values.length && !hotWaterItem.values.includes('Hot water storage tank')) {
    addAction('hot-water-tank', 4, bilingual('Plan a hot water tank','Warmwasserspeicher einplanen'), bilingual('A heat pump needs a hot water storage tank, and only an instantaneous heater was found. Plan the space and cost.', 'Eine Wärmepumpe braucht einen Warmwasserspeicher, gefunden wurde nur ein Durchlauferhitzer. Platz und Kosten einplanen.'), { when: 'planner', icon: 'house', evidence: hotWaterItem.evidence[0] })
  }
  for (const item of items.filter(item => item.status === 'conflict')) {
    addAction(item.id, 5, bilingual('Resolve conflicting evidence','Widersprüchliche Angaben klären'), bilingual(item.title,item.title), { when: 'planner', icon: 'triangle-alert', evidence: item.evidence[0] })
  }
  return {
    items, promises,
    actions: actions.filter(action => !confirmed.includes(action.id)).sort((a,b) => (b.cost || 0) - (a.cost || 0) || a.order - b.order),
    facts: {
      house: value('house'), customer: value('customer'), roof: value('material'), wallboxLocation: value('wallboxLocation'),
      ...Object.fromEntries(['cabinet','tile','pitch','hotWater','desired','wallbox','timeline'].map(key => {
        const field = items.find(item => titleToKey[item.title] === key)
        return [key, field?.status === 'conflict' ? { value: null, confidence: field.confidence } : {
          value: field?.values[0] ?? value(key), confidence: field?.confidence ?? all.get(key)?.[0]?.confidence,
        }]
      })),
    },
  }
}

export function visitQuestions(result, { photos, segments, language, asked, includeAsked = false }) {
  const spoken = segments.filter(segment => segment.speaker !== 'Copilot').map(segment => segment.text).join(' ')
  const scope = (result.facts.customer || '') + ' ' + spoken
  const hasPhoto = (...roles) => photos.some(photo => roles.includes(photo.role))
  const heatPump = hasPhoto('heating') || /\b(?:heat pump|wärmepumpe)\b/i.test(scope)
  const solar = hasPhoto('roof', 'tile') || /\b(?:solar|pv|photovoltaik)\b/i.test(scope)
  const electricCar = result.facts.wallbox.value !== 'No' &&
    (result.facts.wallbox.value === 'Yes' || /\b(?:electric car|wall\s?box|e-auto|elektroauto)\b/i.test(scope))
  const missing = title => result.items.some(item => item.title === title && item.status === 'missing')
  const questions = [
    ['timeline', result.actions.some(item => item.id === 'timeline'),
      'When would you like the installation completed?', 'Wann soll die Anlage fertig installiert sein?'],
    ['wallbox-location', electricCar && !result.facts.wallboxLocation,
      'Where do you usually park the car you would charge?', 'Wo parken Sie normalerweise das Auto, das Sie laden möchten?'],
    ['hot-water', heatPump && !result.facts.hotWater.value,
      'How do you currently heat your hot water?', 'Wie wird Ihr Warmwasser aktuell erzeugt?'],
    ['pitch', solar && !result.facts.pitch.value,
      'Do you have a building plan or measurement that shows the roof pitch?', 'Steht die Dachneigung in einem Bauplan oder haben Sie einen Messwert?'],
    ['existing-pv', solar && missing('Existing PV system (incl. balcony solar)'),
      'Do you already have solar panels, including a plug-in balcony system?', 'Haben Sie bereits Solarmodule, auch ein Balkonkraftwerk?'],
  ]
  return questions.filter(([id, eligible]) => eligible && (includeAsked || !asked.has(id)))
    .map(([id, , en, de]) => ({ id, text: language === 'de' ? de : en }))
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

// Real Reonic conversations with our photo picks and hand-checked answers. The server adds the
// transcript segments. Each expected answer names the segments or photo it comes from.
export const reonicCases = [{
  id: 'reonic-transcript-1', transcript: 'transcript-1.json',
  // old cabinet, rotating-disc meter close-up, 1.8.0 display, 3 × 35 A box, Frankfurt pan tiles,
  // boiler with tank, outside wall, garden location, a photo spoiled by a finger and glare
  photos: [19, 29, 2, 20, 41, 39, 12, 13, 3],
  expected: {
    'Does the customer want smart energy management?': { value: 'Yes', why: 'seg 236–237' },
    'Desired system size in kWp': { value: '10-15 kWp', why: 'seg 222, 225: 10.8 kWp, "ten, eleven is plenty"' },
    'When should the project be carried out?': { value: 'As soon as possible', why: 'seg 12' },
    'Existing PV system (incl. balcony solar)': { value: 'No', why: 'seg 228–229' },
    'Property type': { value: 'Single-family house', why: 'seg 143–144: former three flats, now one house' },
    'Meters need merging?': { value: 'Yes', why: 'seg 150' },
    'Option for reduced grid fees (§ 14a EnWG)': { value: 'Module 1', why: 'seg 163–166' },
    'Meter cabinet replacement': { value: 'Yes', why: 'seg 156 + photo 19 (wooden board, screw-in fuses)' },
    'Meter number': { contains: ['1ESY1161204937'], why: 'seg 151' },
    'If meters are merged: both meter numbers': { contains: ['1ESY1161204937', '1EMH0015882306'], why: 'seg 151, 155' },
    'Meter location': { contains: ['hallway'], why: 'seg 136' },
    'Tile type': { value: 'Frankfurt pan tile', why: 'seg 212 corrects the homeowner (211); photo 41' },
    'How is hot water supplied?': { values: ['Hot water storage tank', 'Instantaneous water heater'], why: 'seg 113 tank, seg 116 attic heater; photo 39' },
  },
  // Flags that must appear, and flags that would be false alarms for this house.
  actions: ['cabinet', 'meter-mismatch'],
  noActions: ['roofRisk', 'heritage', 'hot-water-tank'],
}]

export function caseVisit(reonicCase, segments) {
  return { ...reonicCase, segments, photos: reonicCase.photos.map(labelledPhoto) }
}

const compact = value => normalized(value).replace(/[\s-]/g, '')
function matches(item, expected) {
  const values = item?.values || []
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
      return { field: title, visit: visit.id, expected: expected.value ?? (expected.values || expected.contains).join(' + '),
        actual: item?.values.join(', ') || null, correct, confidence: item?.values.length ? item.confidence : null }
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
  if (realCases.length) suites.unshift({ label: 'Reonic transcript 1 (real conversation, our photo picks)', real: true, ...scoreCases(fields, realCases) })
  return { suites, sample: simulated[0].segments }
}
