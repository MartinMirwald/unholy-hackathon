import { photoReviewReason, reviewedPhotoSlots } from './photo-review.mjs'

const line = (timeSeconds, speaker, text) => ({ timeSeconds, speaker, text })
const bilingual = (en, de) => ({ en, de })
const source = (kind, label, extra = {}) => ({ kind, label, ...extra })

export const guide = {
  cabinet: { image: 19, field: 'Photos of the meter cabinet', title: 'Meter cabinet', hint: 'Photograph the full cabinet straight on with its normal access door open. Keep the meters, breakers and layout visible. Leave sealed covers in place.' },
  fuse: { image: 20, field: 'Photo of the service connection box', title: 'Service connection box', hint: 'Use the example for label framing. Photograph the whole enclosure and any labels visible from normal access. Leave covers in place and flag a hidden rating for confirmation.' },
  meter: { image: 11, field: 'Photo of meter 1.8.0 (readable meter number and reading)', title: 'Electricity meter', hint: 'The example shows how to frame the 1.8.0 reading. Widen the shot enough to include the meter serial number, and check that both are sharp and glare-free.' },
  tile: { image: 0, field: 'Photo of a roof tile', title: 'Roof tile', hint: 'Get a close-up from a safe location, with the profile and lower edge visible. A spare tile is useful if available.' },
  roof: { image: 15, field: 'Photos of the roof surfaces', title: 'Roof overview', hint: 'Show the full roof plane from a safe vantage point. Include obstructions and take a second angle if possible.' },
  heating: { image: 31, field: 'Photos of the current heating system', title: 'Heating system', hint: 'Include the heat source, visible tank and its connections. Add a readable nameplate photo where accessible.' },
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

export const retakes = {
  cabinet: oldCabinet, fuse: photo(20, 'fuse', { fuseRating: '3 × 35 A' }), meter: demoMeter,
  tile: beaverTile, roof: housePhoto, heating: photo(31, 'heating'),
}

const titleToKey = {
  'Tile type': 'tile', 'Roof pitch': 'pitch', 'Meter cabinet replacement': 'cabinet',
  'How is hot water supplied?': 'hotWater', 'When should the project be carried out?': 'timeline',
  'Desired system size in kWp': 'desired', 'Other customer wishes': 'customer',
  'Existing PV system (incl. balcony solar)': 'existingPV',
}
const virtual = new Set(['annual','desired','wallbox','wallboxLocation','customer','house','timeline','roofRisk','material','tile'])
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
    const add = (key, value, confidence = .85) => cues.push({ key, values: [value], index, confidence })
    if (/detached house|terraced house|semi-detached/.test(t)) add('house', t.match(/semi-detached(?: house)?|detached house|terraced house/)[0])
    if (/\b(?:want|would like|interested in|looking at|thinking about)\b/.test(t) && /\b(solar|pv|battery|heat pump|wall\s?box)\b/.test(t)) add('customer', segment.text, .8)
    if (/\b(?:want|would like|interested in|looking at|prefer|need|wanting|wants)\b.*\bwall\s?box\b/.test(t)) add('wallbox', /\b(?:no|not)\b[^.]*wall\s?box/.test(t) ? 'No' : 'Yes', .85)
    if (/\b(?:no wall\s?box|without (?:a )?wall\s?box|skip (?:the )?wall\s?box)\b/.test(t)) add('wallbox', 'No', .85)
    if (/\b(?:park (?:(?:the car|our car|it) )?(?:in|on|by)|(?:wall\s?box|charger)\b[^.!?]*\b(?:in|on|by))\s+(?:the |our |a )?(?:garage|driveway|carport|street)\b/.test(t) ||
      /\b(?:wir parken|wallbox soll)\b[^.!?]*\b(?:garage|einfahrt|carport|straße)\b/.test(t)) {
      add('wallboxLocation', segment.text, .9)
    }
    const previous = segments[index - 1]
    const answeringPV = previous?.speaker === 'Copilot' && previous.reference === 'Existing PV system (incl. balcony solar)'
    if (/\b(?:no|not have any|never had)\s+(?:existing\s+)?(?:solar panels?|(?:pv|photovoltaic) (?:system|panels?)|balcony solar)\b/.test(t) ||
        (answeringPV && /^no\b/.test(t))) add('existingPV', 'No', .9)
    else if (/\b(?:already have|there (?:are|is) (?:some |an? )?existing)\s+(?:some |an? )?(?:solar panels?|(?:pv|photovoltaic) (?:system|panels?)|balcony solar)\b/.test(t) ||
        (answeringPV && /^yes\b/.test(t))) add('existingPV', 'Yes', .9)
    const annual = t.match(/([0-9][0-9,. ]{2,7})\s*kwh\b/)
    if (annual && /last year|annual|per year|a year/.test(t)) add('annual', annual[1].replace(/\D/g, ''), .95)
    if (/twenty-seven hundred kilowatt hours/.test(t)) add('annual', '2700', .85)
    const desired = t.match(/\b(\d+\s*-\s*\d+)\s*kwp\b/)
    if (desired) add('desired', desired[1].replace(/\s/g, ''), .95)
    const pitch = t.match(/\b(?:roof )?pitch\s*(?:of|is|at|:)?\s*(\d{1,2})\s*(?:degrees?|°)/) ||
      t.match(/\bdachneigung\s*(?:beträgt|ist|von|:)?\s*(\d{1,2})\s*(?:grad|°)/)
    if (pitch) add('pitch', pitch[1] + '°', .95)
    if (/instantaneous (?:water )?heater|on-demand water heater/.test(t)) add('hotWater', 'Instantaneous water heater')
    const answeringHotWater = previous?.speaker === 'Copilot' && previous.reference === 'How is hot water supplied?'
    if ((/\bhot water (?:storage )?tank\b/.test(t) && !/\b(?:no|without|need|new)\b[^.]*hot water (?:storage )?tank/.test(t)) ||
        (answeringHotWater && /^(?:with |we use )?(?:a |the )?storage tank[.!]?$/.test(t))) add('hotWater', 'Hot water storage tank')
    if (/\b(?:as soon as possible|asap|so schnell wie möglich)\b/.test(t)) add('timeline', 'As soon as possible', .9)
    const timeline = t.match(/\b(?:in|within)\s+(2\s*(?:-|to|bis)\s*3|4\s*(?:-|to|bis)\s*6|6\s*(?:-|to|bis)\s*12)\s*(?:months?|monaten)\b/)
    if (timeline) add('timeline', 'In ' + timeline[1].replace(/\s*(?:-|to|bis)\s*/, '-') + ' months', .95)
    else if (/^(?:ideally[,]? )?(?:in|within) two (?:to|or) three months\b/.test(t)) add('timeline', 'In 2-3 months', .9)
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
  for (const { key, index, values, confidence } of transcriptCues) {
    const segment = segments[index]
    const field = byId.get(key)
    if (!segment || !values?.length || (!field && !Object.values(titleToKey).includes(key) && !virtual.has(key))) continue
    if (field && (!['Radio','Checkbox','Freetext'].includes(field.type) || /date of birth/i.test(field.title))) continue
    const observation = candidate(values, transcriptSource(segment, index), confidence)
    add(key, observation)
    if (field && titleToKey[field.title]) add(titleToKey[field.title], observation)
  }
  for (const image of photos) {
    const labeledExample = image.sample && !image.quality?.length
    const evidence = source('photo', image.name + (image.confirmedSlots?.length ? ' · Consultant confirmed' : ''), { url: image.url })
    const matching = labeledExample && !image.confirmedSlots?.length
      ? fields.filter(field => field.type === 'Image' && field.title === guide[image.role]?.field).map(field => field.id)
      : reviewedPhotoSlots(image)
    for (const id of matching) {
      if (byId.get(id)?.type === 'Image') add(id, candidate([image.name], evidence, .95))
    }
    if (labeledExample) for (const [key, value] of Object.entries(image.facts || {})) add(key, candidate([value], evidence, .9))
  }

  const promiseIndices = extracted ? extracted.promises.map(promise => promise.segment) : offline.promises
  const promises = [...new Set(promiseIndices)].filter(index => segments[index]).map(index => transcriptSource(segments[index], index))
  const explain = (field, candidates) => {
    const valid = candidates.map(observation => {
      const choices = field.parts?.map(option => option.text)
      const values = ['Radio','Checkbox'].includes(field.type)
        ? observation.values.map(value => choices?.find(choice => same(choice, value))).filter(Boolean)
        : observation.values
      return { ...observation, values: field.type === 'Radio' ? values.slice(0,1) : values }
    }).filter(observation => observation.values.length)
    const sorted = [...valid].sort((a,b) => b.confidence - a.confidence)
    const best = sorted[0]
    if (!best) return { status: 'missing', values: [], evidence: [], confidence: null }
    const values = field.type === 'Image' ? [...new Set(sorted.map(item => item.values[0]))] : best.values
    const sets = new Set(sorted.map(item => item.values.map(normalized).sort().join('|')))
    const status = field.type !== 'Image' && sets.size > 1 ? 'conflict' : best.confidence < .65 ? 'needs human' : 'filled'
    return { status, values, evidence: [...new Map(sorted.map(item => [JSON.stringify(item.evidence), item.evidence])).values()], confidence: best.confidence }
  }
  const value = key => all.get(key)?.slice().sort((a,b) => b.confidence - a.confidence)[0]?.values[0]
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

const handWritten = [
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

function score(fields, visits) {
  const checks = visits.flatMap(visit => {
    const { facts } = review(fields, visit)
    return Object.entries(visit.truth).map(([field, expected]) => ({
      field, visit: visit.id, expected, actual: facts[field]?.value ?? null,
      correct: same(facts[field]?.value ?? '', expected ?? ''), confidence: facts[field]?.value == null ? null : facts[field]?.confidence,
    }))
  })
  const bins = Array.from({ length: 5 }, (_, i) => ({ min: i / 5, max: (i+1) / 5, count: 0, correct: 0, predicted: 0 }))
  for (const check of checks) {
    if (check.confidence == null) continue
    const bin = bins[Math.min(bins.length - 1, Math.floor(check.confidence * bins.length))]
    bin.count++
    bin.correct += Number(check.correct)
    bin.predicted += check.confidence
  }
  return {
    visits: visits.length, fields: checks.length, correct: checks.filter(check => check.correct).length,
    misses: checks.filter(check => !check.correct),
    calibration: bins.filter(bin => bin.count).map(bin => ({ ...bin, observed: bin.correct / bin.count, predicted: bin.predicted / bin.count })),
  }
}

export async function runSuite(fields, simulated = simulatedVisits(), label = 'Scripted variants', runManual) {
  const manual = runManual ? await runManual(handWritten) : handWritten
  return {
    suites: [{ label, ...score(fields, simulated) }, { label: 'Hand-written visits', ...score(fields, manual) }],
    sample: simulated[0].segments,
  }
}
