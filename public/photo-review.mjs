const message = (en, de) => ({ en, de })
// What a photo reading names (photo-labels.mjs facts, describePhoto codes), as the German photo card says it.
const FACTS_DE = {
  'Beaver tail': 'Biberschwanz', 'Frankfurt pan tile': 'Frankfurter Pfanne', 'Digital': 'Digital', 'Circuit breakers': 'Leitungsschutzschalter',
  'Gas': 'Gas', 'Oil': 'Öl', 'Hot water storage tank': 'Warmwasserspeicher', 'Instantaneous water heater': 'Durchlauferhitzer',
  'Plastic or metal': 'Kunststoff oder Metall', 'Screw-in fuses': 'Schraubsicherungen', 'Screw-in fuses and circuit breakers': 'Schraubsicherungen und Leitungsschutzschalter',
  'Wooden board': 'Holzbrett', 'Ferraris (rotating disc)': 'Ferraris (Drehscheibe)', 'Yes': 'Ja', 'No': 'Nein',
  'Possible fibre cement': 'möglicher Faserzement', 'Clay appearance': 'Tonoptik', 'Concrete appearance': 'Betonoptik',
}
/** A photo fact as the German screens show it (the data keeps the English code). */
export const factDe = value => FACTS_DE[value] || (/^\d+(\.\d+)?$/.test(String(value)) ? Number(value).toLocaleString('de-DE') : String(value))

export const photoRequirements = {
  cabinet: ['cabinet_layout', 'installed_meter', 'breaker_or_fuse_layout'],
  fuse: ['separate_service_enclosure', 'explicit_service_connection_label'],
  meter: ['electricity_meter', 'consumption_180_and_value', 'separately_readable_meter_serial'],
  tile: ['tile_covering', 'tile_edges_or_profile'],
  roof: ['roof_plane', 'roof_boundaries_and_context'],
  heating: ['heating_appliance', 'space_heating_context', 'heating_connections_or_nameplate'],
}

export const photoRoles = [...Object.keys(photoRequirements), 'unknown']
export const photoMarkers = [...new Set(Object.values(photoRequirements).flat())]

const qualityQuestions = {
  blur: message('Can you retake a sharp photo with the subject in focus?', 'Können Sie das Motiv erneut scharf fotografieren?'),
  dark: message('Can you add light and retake the photo so the important details are visible?', 'Können Sie das Motiv besser beleuchten und erneut fotografieren?'),
  glare: message('Can you shift the camera angle to remove the glare and retake the photo?', 'Können Sie den Kamerawinkel ändern und das Foto ohne Spiegelung wiederholen?'),
  occluded: message('Can you retake the photo with the subject unobstructed?', 'Können Sie das Motiv unverdeckt erneut fotografieren?'),
  cropped: message('Can you widen the shot to show the whole subject and its important details?', 'Können Sie den Bildausschnitt vergrößern, damit Motiv und Details sichtbar sind?'),
}

export const photoQualityCodes = Object.keys(qualityQuestions)

// Pipeline step 1b: what the photo step reads from a photo. The model answers with fixed codes only
// (no free-form conclusions); this table turns the codes into the facts the cross-check works with.
export const findingCodes = {
  fuses: ['screw_in', 'circuit_breakers', 'mixed', 'not_visible'],
  meter_board: ['wooden', 'modern', 'not_visible'],
  meter: ['ferraris', 'digital', 'not_visible'],
  register: ['1.8.0', '2.8.0', 'not_visible'],
  roof_covering: ['beaver_tail', 'flat_tile', 'pantile', 'frankfurt_pan', 'corrugated_sheets', 'other', 'not_visible'],
  roof_features: ['chimney', 'skylight', 'dormer', 'satellite_dish', 'solar_thermal_collectors', 'pv_modules', 'tree_shading'],
  building: ['half_timbered', 'other', 'not_visible'],
  heating: ['gas', 'oil', 'heat_pump', 'other', 'not_visible'],
  hot_water: ['storage_tank', 'instantaneous_heater', 'not_visible'],
  issues: ['blur', 'dark', 'glare', 'finger', 'cropped'],
}
const findingFacts = {
  fuses: { screw_in: ['fuseType', 'Screw-in fuses'], circuit_breakers: ['fuseType', 'Circuit breakers'], mixed: ['fuseType', 'Screw-in fuses and circuit breakers'] },
  meter_board: { wooden: ['board', 'Wooden board'], modern: ['board', 'Plastic or metal'] },
  meter: { ferraris: ['meterType', 'Ferraris (rotating disc)'], digital: ['meterType', 'Digital'] },
  roof_covering: { beaver_tail: ['tile', 'Beaver tail'], flat_tile: ['tile', 'Flat tile'], pantile: ['tile', 'Pantile'], frankfurt_pan: ['tile', 'Frankfurt pan tile'], other: ['tile', 'Other'], corrugated_sheets: ['tile', 'Other'] },
  building: { half_timbered: ['halfTimbered', 'Yes'] },
  heating: { gas: ['heating', 'Gas'], oil: ['heating', 'Oil'], heat_pump: ['heating', 'Heat pump'] },
  hot_water: { storage_tank: ['hotWater', 'Hot water storage tank'], instantaneous_heater: ['hotWater', 'Instantaneous water heater'] },
}
const findingIssues = {
  ...qualityQuestions,
  finger: message('A finger or another object covers part of the photo. Can you retake it with a clear lens?', 'Ein Finger oder Gegenstand verdeckt einen Teil des Fotos. Können Sie es mit freier Linse wiederholen?'),
}

/**
 * Turn the model's coded photo reading into facts, a suggested image slot and quality problems.
 * `slots` is the list the model chose from: [{ code, ids }] where ids are the checklist image items
 * that share that slot title. Anything unreadable stays out: a missing value is a gap, not a guess.
 */
export function photoFindings(raw, slots = []) {
  if (!raw || typeof raw !== 'object') return null
  const facts = {}
  for (const [name, table] of Object.entries(findingFacts)) {
    const hit = table[raw[name]]
    if (hit) facts[hit[0]] = hit[1]
  }
  if (raw.roof_covering === 'corrugated_sheets') facts.roofRisk = 'Possible fibre cement'
  const features = Array.isArray(raw.roof_features) ? raw.roof_features.filter(code => findingCodes.roof_features.includes(code)) : []
  if (features.includes('solar_thermal_collectors')) facts.solarThermal = 'Yes'
  if (features.includes('pv_modules')) facts.existingPV = 'Yes'
  const obstacles = features.filter(code => !['solar_thermal_collectors', 'pv_modules'].includes(code)).map(code => code.replace(/_/g, ' '))
  if (obstacles.length) facts.obstacles = obstacles.join(', ')
  if (raw.wallbox === true) facts.wallboxPresent = 'Yes'
  const reading = String(raw.reading ?? '').replace(/[^\d.,]/g, '')
  if (raw.register === '1.8.0' && /\d{3}/.test(reading)) facts.meterReading = reading
  if (raw.register === '2.8.0' && /\d/.test(reading)) facts.meterReading28 = reading
  const serial = String(raw.serial ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (serial.length >= 8 && /\d{4}/.test(serial)) facts.meterNumber = serial
  const rating = String(raw.fuse_rating ?? '').match(/(?:(\d)\s*[x×]\s*)?(\d{2,3})\s*A\b/i)
  if (rating) facts.fuseRating = (rating[1] ? rating[1] + ' × ' : '') + rating[2] + ' A'
  const slot = slots.find(item => item.code === raw.slot)
  const issues = (Array.isArray(raw.issues) ? raw.issues : []).filter(code => Object.hasOwn(findingIssues, code))
  return {
    caption: String(raw.caption ?? '').slice(0, 80).trim(),
    confidence: Math.min(1, Math.max(0, Number(raw.confidence) || 0)),
    facts, suggested: slot ? slot.ids : [], issues: issues.map(code => findingIssues[code]),
  }
}

const missingQuestions = {
  cabinet: message('Can you take a straight-on photo showing the full cabinet, the installed meter and the breaker layout? Leave sealed covers in place.', 'Können Sie den gesamten Zählerschrank mit eingebautem Zähler und Sicherungsanordnung frontal fotografieren? Versiegelte Abdeckungen geschlossen lassen.'),
  fuse: message('Is this the service connection box? Confirm it from a visible label or documentation. Leave covers in place.', 'Ist das der Hausanschlusskasten? Prüfen Sie die Bezeichnung am Kasten oder in den Unterlagen. Abdeckungen geschlossen lassen.'),
  meter: message('Can you retake the meter photo so both the serial number and the 1.8.0 register with its reading are readable in the same frame?', 'Können Sie den Stromzähler so fotografieren, dass Zählernummer, Register 1.8.0 und Zählerstand im selben Bild lesbar sind?'),
  tile: message('Can you photograph a spare tile or take a safe close-up that shows the tile edges and profile?', 'Können Sie einen Ersatzziegel oder die Ziegelkanten und das Profil aus sicherer Position fotografieren?'),
  roof: message('Can you take a wider photo showing the roof plane and its edges from a safe position?', 'Können Sie die Dachfläche mit ihren Rändern aus sicherer Position im Überblick fotografieren?'),
  heating: message('Can you photograph the main space-heating system, including its visible connections or nameplate?', 'Können Sie die Hauptheizung mit sichtbaren Anschlüssen oder Typenschild fotografieren?'),
}

const unknownSubject = message('What does this photo document? Choose its checklist slot, or take a clearer photo of the intended subject.', 'Was dokumentiert dieses Foto? Wählen Sie das passende Checklistenfeld oder fotografieren Sie das gewünschte Motiv deutlicher.')
const differingChecks = message('The photo checks disagree. Can you confirm what it shows or take another photo from a clearer angle?', 'Die Fotoprüfungen kommen zu unterschiedlichen Ergebnissen. Können Sie das Motiv bestätigen oder es aus einem deutlicheren Winkel fotografieren?')
const meterNumberMissing = message(
  'The 1.8.0 reading is visible. Keep this close-up and add a photo of the same meter with its serial number and 1.8.0 reading both visible.',
  'Der Zählerstand 1.8.0 ist sichtbar. Behalten Sie die Nahaufnahme und ergänzen Sie ein Foto desselben Zählers, auf dem Zählernummer und Zählerstand 1.8.0 lesbar sind.',
)
const expectedMismatch = message('The photo may show a different subject than requested. Can you confirm the checklist slot or retake the requested photo?', 'Das Foto zeigt möglicherweise ein anderes Motiv als angefragt. Können Sie das Checklistenfeld bestätigen oder das gewünschte Foto wiederholen?')

export const unavailablePhotoReview = message('Can you confirm which checklist slot this photo supports? Automatic photo review is unavailable.', 'Können Sie das passende Checklistenfeld bestätigen? Die automatische Fotoprüfung ist nicht verfügbar.')

function decision(status, role, reason, slots = []) {
  return { status, role, slots, quality: reason ? [reason] : [] }
}

export function planPhotoReview(first, expected = '') {
  const detected = Object.hasOwn(photoRequirements, first?.role) ? first.role : ''
  const role = Object.hasOwn(photoRequirements, expected) ? expected : detected
  if (detected && detected !== role) return decision('confirm', role, expectedMismatch)
  const issue = first?.issues?.find(code => Object.hasOwn(qualityQuestions, code))
  if (issue) {
    const reason = qualityQuestions[issue]
    return decision('retake', role, role === 'meter'
      ? message(reason.en + ' Show the serial number, register 1.8.0 and its reading in the same frame.',
        reason.de + ' Zählernummer, Register 1.8.0 und Zählerstand müssen im selben Bild lesbar sein.')
      : reason)
  }
  if (!detected) return decision(role ? 'retake' : 'confirm', role, missingQuestions[role] || unknownSubject)
  const visible = new Set(first.markers)
  if (photoRequirements[role].some(marker => !visible.has(marker))) {
    const displayOnly = role === 'meter' && first.clarity === 'clear' && visible.has('electricity_meter') && visible.has('consumption_180_and_value')
    return decision(role === 'fuse' ? 'confirm' : 'retake', role, displayOnly ? meterNumberMissing : missingQuestions[role])
  }
  if (first.clarity !== 'clear') return decision('confirm', role, unknownSubject)
  return decision('verify', role)
}

export function finishPhotoReview(plan, second, fieldIds) {
  if (plan.status !== 'verify') return plan
  if (!second) return decision('confirm', plan.role, unavailablePhotoReview)
  if (second.role !== plan.role) return decision('confirm', plan.role, differingChecks)
  const verified = planPhotoReview(second, plan.role)
  if (verified.status !== 'verify') return verified
  if (!fieldIds.length) return decision('confirm', plan.role, unknownSubject)
  return decision('accepted', plan.role, null, fieldIds)
}

export function reviewedPhotoSlots(image) {
  if (image.confirmedSlots?.length) return image.confirmedSlots
  // A retake keeps its original slot as the target (Deyan): it fills that slot only, never another one it happens to show.
  const target = slots => image.retakeSlot ? (slots.includes(image.retakeSlot) ? slots : []) : slots
  // A photo with a verdict fills its slot only when accepted. Rejected and unsure photos fill nothing.
  if (image.verdict) return image.status === 'accepted' && image.verdict.action === 'accept' ? target(image.verdict.slotIds || []) : []
  if (image.review?.status !== 'accepted') return []
  return image.retakeSlot ? image.review.slots.filter(slot => slot === image.retakeSlot) : image.review.slots
}

export function photoReviewReason(image) {
  if (image.verdict) return image.status === 'accepted' ? null : image.verdict.message
  if (image.review?.quality?.length) return image.review.quality[0]
  if (image.quality?.length) return image.quality[0]
  if (!image.sample && !image.review && !image.confirmedSlots?.length) {
    return message('Can you confirm the checklist slot? This photo was checked before the current evidence rules.', 'Können Sie das Checklistenfeld bestätigen? Dieses Foto wurde vor Einführung der aktuellen Prüfkriterien bewertet.')
  }
  return null
}

// The three technical values the photo model may report, besides the visibility markers above.
// Each one stays a suggestion until a person confirms it in the photo dialog; only confirmed values
// reach the checklist rules (cabinet replacement, spoken vs photographed 1.8.0 reading).
export const photoReadingChoices = {
  tile: ['Beaver tail', 'Frankfurt pan tile', 'Pantile', 'Flat tile'],
  material: ['Clay appearance', 'Concrete appearance'],
  fuseType: ['Screw-in fuses', 'Circuit breakers', 'Screw-in fuses and circuit breakers'],
  board: ['Wooden board', 'Plastic or metal'],
}
export const photoReadingKeys = ['fuseType', 'board', 'meterReading', 'tile', 'material']
// A reading only counts on a photo whose subject can show it, whatever the model returns.
const readingRoles = { fuseType: ['cabinet', 'meter'], board: ['cabinet', 'meter'], meterReading: ['meter', 'cabinet'], tile: ['tile'], material: ['tile'] }
export const photoReadingTitles = { fuseType: 'Fuse type', board: 'Board material', meterReading: 'Meter reading 1.8.0 (kWh)', tile: 'Suggested tile profile', material: 'Suggested material appearance' }
// Below this confidence a reading is shown as uncertain and is not pre-filled in the dialog.
export const confidentReading = 0.7

const clamp = value => Math.min(1, Math.max(0, Number(value) || 0))

// Normalises a suggested or typed value: a listed choice, or a 1.8.0 reading such as "48312,7" → "48312.7".
export function readingValue(key, raw) {
  if (raw == null) return null
  const text = String(raw).trim()
  if (!text) return null
  if (key === 'meterReading') {
    if (!/^\d[\d.,\s]*$/.test(text)) return null
    const value = parseReading(text)
    return value == null ? null : String(value)
  }
  return photoReadingChoices[key]?.find(choice => choice.toLowerCase() === text.toLowerCase()) || null
}

// Meter displays have no thousands grouping, so one separator is the decimal mark ("48312,7").
// With both kinds ("48.312,7"), the last one is the decimal mark.
function parseReading(text) {
  let s = text.replace(/\s/g, '')
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.')
  if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  else s = s.replace(',', '.')
  const value = Number(s)
  return Number.isFinite(value) && value >= 0 ? value : null
}

// Combine the first observation with the optional verification pass. A value the second pass does
// not repeat is dropped, so only readings both passes agree on (or a single pass, when no second ran)
// are suggested. Missing or invalid values are left out entirely.
export function photoReadings(first, second) {
  const readings = {}
  for (const key of photoReadingKeys) {
    if (!readingRoles[key].includes(first?.role)) continue
    const a = first?.readings?.[key]
    const value = readingValue(key, a?.value)
    if (!value) continue
    let confidence = clamp(a.confidence)
    if (second) {
      const b = second.readings?.[key]
      if (readingValue(key, b?.value) !== value) continue
      confidence = Math.min(confidence, clamp(b.confidence))
    }
    readings[key] = { value, confidence, level: confidence >= confidentReading ? 'confident' : 'low', confirmed: false }
  }
  return readings
}

// What the photo dialog offers: every suggested reading, pre-filled only when confident.
export function photoReadingSuggestions(image) {
  const readings = image?.review?.readings || {}
  return photoReadingKeys.filter(key => readings[key]?.value).map(key => {
    const reading = readings[key]
    const confirmed = image.confirmedReadings?.[key]
    return { key, title: photoReadingTitles[key], value: reading.value, confidence: reading.confidence, level: reading.level,
      prefill: confirmed ?? (reading.level === 'confident' ? reading.value : '') }
  })
}

// ---- The verdict on one photo: what it shows, whether that is what the slot asks for, what is wrong
// with it, how sure we are, and what happens next. Deterministic: the same observation gives the same
// verdict and the same words, whether the observation came from the vision model, from our hand labels
// (offline) or only from the image measures. The model only makes the observation better.
//   accept  right subject, usable photo: it fills the slot.
//   retake  right subject, poor photo: kept as rejected with the reason; a person takes it again or uses it anyway.
//   wrong   another subject than the slot asks for: kept as rejected; delete, take again or move it to its slot.
//   confirm unsure: nothing is filled until a person names the slot.
export const photoActions = ['accept', 'retake', 'confirm', 'wrong']
export const photoIssueCodes = ['tilted', 'cropped', 'blur', 'dark', 'glare', 'finger', 'unreadable', 'incomplete']
// Below this the subject is a guess: never a wrong-subject verdict, never an automatic slot.
export const sureSubject = 0.7
// Subjects photographed straight on, where a tilted frame hides or distorts labels and layout.
const straightOn = ['cabinet', 'fuse', 'meter']

const issueWords = {
  tilted: message('it is tilted', 'es ist schief aufgenommen'),
  cropped: message('part of it is cut off', 'ein Teil ist abgeschnitten'),
  blur: message('it is blurred', 'es ist unscharf'),
  dark: message('it is too dark', 'es ist zu dunkel'),
  glare: message('glare hides part of it', 'eine Spiegelung verdeckt einen Teil'),
  finger: message('a finger covers part of it', 'ein Finger verdeckt einen Teil'),
  unreadable: message('the label or display cannot be read', 'Typenschild oder Anzeige sind nicht lesbar'),
}
const incompleteWords = {
  cabinet: message('the meter and the breaker layout are not both visible', 'Zähler und Sicherungen sind nicht beide zu sehen'),
  fuse: message('no label shows that it is the service connection box', 'kein Schild zeigt, dass es der Hausanschlusskasten ist'),
  meter: message('the meter number and the 1.8.0 reading are not both readable', 'Zählernummer und Zählerstand 1.8.0 sind nicht beide lesbar'),
  tile: message('the tile edges and profile are not visible', 'Kanten und Profil des Ziegels sind nicht zu sehen'),
  roof: message('the roof edges are not in the picture', 'die Dachränder sind nicht im Bild'),
  heating: message('the heating connections or the nameplate are not visible', 'Anschlüsse oder Typenschild der Heizung sind nicht zu sehen'),
}
// What a subject is called in a sentence: "the meter cabinet" for the slot, "a meter cabinet" for what a photo shows.
export const subjectNames = {
  cabinet: { the: message('the meter cabinet', 'der Zählerschrank'), a: message('a meter cabinet', 'ein Zählerschrank'), title: message('Meter cabinet', 'Zählerschrank') },
  fuse: { the: message('the service connection box', 'der Hausanschlusskasten'), a: message('a service connection box', 'ein Hausanschlusskasten'), title: message('Service connection box', 'Hausanschlusskasten') },
  meter: { the: message('the electricity meter', 'der Stromzähler'), a: message('an electricity meter', 'ein Stromzähler'), title: message('Electricity meter', 'Stromzähler') },
  tile: { the: message('the roof tile', 'der Dachziegel'), a: message('a roof tile', 'ein Dachziegel'), title: message('Roof tile', 'Dachziegel') },
  roof: { the: message('the roof', 'das Dach'), a: message('a roof', 'ein Dach'), title: message('Roof overview', 'Dachübersicht') },
  heating: { the: message('the heating system', 'die Heizung'), a: message('a heating system', 'eine Heizung'), title: message('Heating system', 'Heizung') },
}
// Other upload slots of the example checklist, named by what their photo shows.
const slotSubjects = {
  'Heat pump location outdoors': { the: message('the outdoor heat pump location', 'der Aufstellort der Wärmepumpe'), a: message('an outdoor spot beside the house', 'ein Platz im Freien am Haus') },
  'Wall penetration, outside': { the: message('the wall penetration outside', 'die Wanddurchführung außen'), a: message('an outside wall', 'eine Außenwand') },
  'Wall penetration, inside': { the: message('the wall penetration inside', 'die Wanddurchführung innen'), a: message('an inside wall', 'eine Innenwand') },
  'Photos of the solar thermal system': { the: message('the solar thermal system', 'die Solarthermieanlage'), a: message('solar thermal collectors', 'Solarthermie-Kollektoren') },
}
// What a photo shows when only English words for it are known (a free model answer, a label note): German never repeats the English.
const otherSubject = message('another subject', 'ein anderes Motiv')
// The two label notes that name no guide subject and no known slot, in German.
const noteSubjects = { 'garage with wallbox and car': 'eine Garage mit Wallbox und Auto', 'basement corridor': 'ein Kellerflur' }
const cap = text => text.charAt(0).toUpperCase() + text.slice(1)
const percent = value => Math.round(value * 100) + ' %'
const joinWords = (list, and) => list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' ' + and + ' ' + list[list.length - 1]

/** How a slot is named: { the, title } in both languages. slot = { title, role, titleDe? } (titleDe: the checklist's German title). */
export function slotName(slot) {
  if (!slot) return null
  const known = subjectNames[slot.role] || slotSubjects[slot.title]
  const de = slot.titleDe || slot.title
  return { the: known?.the || message('the photo “' + slot.title + '”', 'das Foto „' + de + '“'), title: subjectNames[slot.role]?.title || message(slot.title, de) }
}

/** An accepted photo that nothing checked and no person confirmed: it shows in its slot, but a person still has to look. */
export function uncheckedPhoto(image) {
  return Boolean(image?.verdict && image.status === 'accepted' && !image.verdict.checked && !image.confirmedSlots?.length && !image.movedBy && !image.override)
}

/** The issue codes as words, joined: "it is tilted and part of it is cut off". */
export function issueText(codes, role) {
  const words = codes.map(code => code === 'incomplete' ? incompleteWords[role] || message('a required detail is not visible', 'ein nötiges Detail ist nicht zu sehen') : issueWords[code]).filter(Boolean)
  return message(joinWords(words.map(word => word.en), 'and'), joinWords(words.map(word => word.de), 'und'))
}

const fits = (observation, slot) => Boolean(slot) && ((observation.role && observation.role === slot.role) || (observation.slotTitles || []).includes(slot.title))

/**
 * observation: what is known about the photo, from any source:
 *   { role: one of photoRoles or '', subject: { en, de } | string | null (what it shows, in words),
 *     slotTitles: [checklist slot titles it documents], issues: [photoIssueCodes], confidence: 0..1,
 *     read: [values read from it], source: 'model' | 'labels' | 'measures',
 *     verified: false when the model's strict two-pass check did not confirm it (then a free photo is only suggested) }
 * target: the slot the person asked for ({ title, role, ids }), or null for a free photo.
 * slots: every upload slot of the checklist ({ title, role, ids }), best candidates first.
 * Returns { subject, subjectMatchesSlot, quality, confidence, action, slot, slotIds, suggested, message, checked, source }.
 */
export function photoVerdict(observation = {}, target = null, slots = []) {
  const obs = { role: '', slotTitles: [], issues: [], confidence: 0, read: [], ...observation }
  const known = Boolean(obs.role || obs.slotTitles.length || obs.subject)
  const confidence = known ? clamp(obs.confidence) : 0
  // The subject in words. English words alone (a model's answer, a label note) are not shown in German:
  // there the subject is named from its role or slot when one is known, else "ein anderes Motiv".
  const named = subjectNames[obs.role]?.a || slotSubjects[obs.slotTitles[0]]?.a || null
  const said = typeof obs.subject === 'string' ? { en: obs.subject } : obs.subject
  const subject = said?.en ? message(said.en, said.de && said.de !== said.en ? said.de : (named || otherSubject).de) : named
  const home = slots.find(slot => fits(obs, slot)) || null
  const slot = target || home
  // The strict role check wins; the model's own yes/no on the requested slot counts when no role fits.
  // A requested slot can only be judged where the source knows that kind of subject: a guide subject, a slot
  // our labels name, or a model that answered for this slot. Elsewhere (e.g. "Scaffolding area") the choice stands.
  const judgeable = Boolean(target && (target.role || slotSubjects[target.title] || obs.matchesTarget != null || (obs.slotTitles || []).includes(target.title)))
  const matches = target ? (known && judgeable ? fits(obs, target) || obs.matchesTarget === true : null) : (home ? true : null)
  const role = slot?.role || obs.role
  // Tilt only counts where the photo should be straight on; other issues always count.
  const codes = [...new Set(obs.issues.filter(code => photoIssueCodes.includes(code) && (code !== 'tilted' || straightOn.includes(role))))]
  const quality = codes.map(code => ({ code, ...issueText([code], role) }))
  const name = slotName(slot)
  const base = { subject: subject?.en || null, subjectText: subject, subjectMatchesSlot: matches, quality, confidence,
    slot: slot?.title || '', slotRole: slot?.role || '', slotIds: slot?.ids || [], suggested: '', checked: known, source: obs.source || (known ? 'labels' : 'measures'), read: obs.read }
  const result = (action, en, de, extra = {}) => ({ ...base, action, message: message(en, de), ...extra })
  const sure = '(confidence ' + percent(confidence) + ')', sicher = '(Sicherheit ' + percent(confidence) + ')'

  if (target && matches === false) {
    const other = home && home.title !== target.title ? home.title : ''
    const otherName = other ? slotName(home).title : null
    if (confidence < sureSubject) {
      return result('confirm', 'This may be ' + subject.en + ', not ' + name.the.en + ' ' + sure + '. Is it ' + name.the.en + '?',
        'Das ist vielleicht ' + subject.de + ', nicht ' + name.the.de + ' ' + sicher + '. Ist es ' + name.the.de + '?', { suggested: other })
    }
    return result('wrong', 'This looks like ' + subject.en + ', not ' + name.the.en + ' ' + sure + '.' + (other ? ' It fits “' + otherName.en + '”.' : ' Please take a photo of ' + name.the.en + '.'),
      'Das ist vermutlich ' + subject.de + ', nicht ' + name.the.de + ' ' + sicher + '.' + (other ? ' Es passt zu „' + otherName.de + '“.' : ' Bitte fotografieren Sie ' + name.the.de.replace(/^der /, 'den ') + '.'), { suggested: other })
  }
  if (codes.length) {
    const wrong = issueText(codes, role)
    if (!slot) {
      return result('retake', cap(wrong.en) + '. Please take it again.', cap(wrong.de) + '. Bitte noch einmal fotografieren.')
    }
    const lead = matches ? 'This is ' + name.the.en + ', good, but ' : 'This photo for ' + name.the.en + ' could not be checked: '
    const leadDe = matches ? 'Das ist ' + name.the.de + ', gut, aber ' : 'Das Foto für ' + name.the.de + ' ist nicht prüfbar: '
    return result('retake', lead + wrong.en + '. Please take it again.', leadDe + wrong.de + '. Bitte noch einmal fotografieren.')
  }
  if (!slot) {
    // The form under the message asks "Which photo is it?"; the message does not ask it again.
    if (!known) return result('confirm', 'Not sure what this photo shows.', 'Unklar, was dieses Foto zeigt.')
    return result('confirm', cap(subject?.en || 'this photo') + ': no needed photo matches it ' + sure + '. Choose where it belongs or delete it.',
      cap(subject?.de || 'dieses Foto') + ': kein benötigtes Foto passt dazu ' + sicher + '. Wählen Sie das passende Feld oder löschen Sie es.')
  }
  if (!known || matches === null) {
    // The person chose the slot and nothing contradicts it: added, and said plainly that it was not checked.
    return result('accept', name.title.en + ': added as you chose. It could not be checked automatically.',
      name.title.de + ': wie gewählt hinzugefügt. Es konnte nicht automatisch geprüft werden.')
  }
  // A free photo the model could not verify twice (see planPhotoReview) is suggested, not filed.
  if (confidence < sureSubject || (!target && obs.verified === false)) {
    return result('confirm', 'This may be ' + name.the.en + ' ' + sure + '. Please confirm.', 'Das ist vielleicht ' + name.the.de + ' ' + sicher + '. Bitte bestätigen.', { suggested: slot.title })
  }
  const read = obs.read.length ? ' Read: ' + obs.read.join(', ') + '.' : ''
  return result('accept', name.title.en + ', accepted.' + read, name.title.de + ', übernommen.' + (obs.read.length ? ' Gelesen: ' + obs.read.map(factDe).join(', ') + '.' : ''))
}

/** Map our hand labels' quality sentences to issue codes. */
export function issueCodesFromText(list = []) {
  const patterns = [['finger', /finger/i], ['glare', /glare|reflect/i], ['dark', /dark/i], ['blur', /blur|sharp|focus/i], ['tilted', /tilt/i], ['cropped', /widen|cut off|whole subject/i], ['unreadable', /unreadable|cannot be read/i]]
  return [...new Set(list.flatMap(item => patterns.filter(([, pattern]) => pattern.test(item?.en || item)).map(([code]) => code)))]
}

/** Offline observation from a hand label (photo-labels.mjs), matched by file name. */
export function labelObservation(label) {
  if (!label) return null
  const note = String(label.note || '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/:.*$/, '').trim()
  const subject = subjectNames[label.role]?.a || slotSubjects[label.slots?.[0]]?.a || (note ? { en: 'a ' + note.replace(/^(a|an|the) /i, ''), de: noteSubjects[note] } : null)
  // Our labels were written by people who looked at the photo, so the subject is sure; the score says so.
  return { role: label.role || '', subject, slotTitles: label.slots || [], issues: issueCodesFromText(label.quality), confidence: .9,
    read: Object.values(label.facts || {}), source: 'labels' }
}

/** Observation from the vision model's answer: the strict check's role plus the reading step's verdict. */
// `first` is the strict check's own observation: its role is what it saw, while review.role may be the requested one.
export function modelObservation(review = {}, described = null, first = null) {
  const verdict = described?.verdict || review.verdict || {}
  const seen = first ? first.role : review.role
  const role = Object.hasOwn(photoRequirements, seen) ? seen : ''
  const issues = [...(verdict.quality || []), ...(described?.issues || []), ...(first?.issues || [])].map(code => code === 'occluded' ? 'finger' : code)
  if (review.status === 'retake' && !issues.length) issues.push('incomplete')
  // The reading step names the subject in both languages (subject, subject_de); older answers only in English.
  const words = verdict.subject || review.findings?.caption || null
  return { role, subject: words && verdict.subject_de ? { en: words, de: verdict.subject_de } : words, slotTitles: review.slotTitles || [],
    issues, confidence: clamp(verdict.confidence ?? review.findings?.confidence ?? (role ? .8 : 0)), matchesTarget: verdict.subjectMatchesSlot ?? null, verified: review.status === 'accepted',
    read: Object.values(review.findings?.facts || {}), source: 'model' }
}

/** Where a photo stands for the checklist: accepted (fills its slot), pending (a person confirms), rejected. */
export function verdictStatus(verdict) {
  return verdict.action === 'accept' ? 'accepted' : verdict.action === 'confirm' ? 'pending' : 'rejected'
}

// ---- Offline image measures: brightness, detail and tilt, from a small grey-scale copy of the photo. ----
// They work on any photo without a model, but they only measure pixels: they cannot tell whether a label
// is readable or whether the subject is complete. Tilt is a guess from the dominant straight edges, so it
// is only applied to subjects that are photographed straight on (cabinet, connection box, meter).
// Tuned on the straight-on challenge photos (6 cabinets, 3 connection boxes, 4 meters), each also rotated by
// 8, 12 and 20 degrees: the originals read within 2.2 degrees of upright, every rotation of 8 or more reads 5.5 or more.
export const measureLimits = { dark: 35, detail: 16, tiltMin: 4, tiltMax: 35, straight: .35 }
/** The longest side of the grey copy the measures read. Bigger photos are shrunk first, so a panorama costs no more. */
export const measureSide = 256

/** gray: luminance values 0..255, row by row, width × height.
 *  Returns { mean, detail, tilt, straight }: tilt in degrees off upright (-45..45), straight 0..1 (how much the strong edges agree on one direction). */
export function imageMeasures(gray, width, height) {
  const n = width * height
  let sum = 0
  for (let i = 0; i < n; i++) sum += gray[i]
  const mean = n ? sum / n : 0
  let edges = 0
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x
    edges += (4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width]) ** 2
  }
  // A light blur first: on a small copy a thin line at a few degrees is a staircase, and the edge filter reads its steps as upright.
  const soft = Float64Array.from(gray)
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x
    soft[i] = (gray[i - width - 1] + 2 * gray[i - width] + gray[i - width + 1] + 2 * gray[i - 1] + 4 * gray[i] + 2 * gray[i + 1] + gray[i + width - 1] + 2 * gray[i + width] + gray[i + width + 1]) / 16
  }
  const magnitudes = []
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x
    const gx = soft[i - width + 1] + 2 * soft[i + 1] + soft[i + width + 1] - soft[i - width - 1] - 2 * soft[i - 1] - soft[i + width - 1]
    const gy = soft[i + width - 1] + 2 * soft[i + width] + soft[i + width + 1] - soft[i - width - 1] - 2 * soft[i - width] - soft[i - width + 1]
    magnitudes.push([Math.hypot(gx, gy), Math.atan2(gy, gx)])
  }
  // Only the strongest fifth of the edges vote: straight cabinet sides, label borders, door frames.
  // Upright and level edges are the same direction here (angles count modulo 90 degrees), so the vote is a mean of 4 × angle.
  const sorted = magnitudes.map(item => item[0]).sort((a, b) => a - b)
  const floor = Math.max(40, sorted[Math.floor(sorted.length * .8)] || 0)
  let c = 0, s = 0, total = 0
  for (const [magnitude, angle] of magnitudes) {
    if (magnitude < floor) continue
    c += magnitude * Math.cos(4 * angle)
    s += magnitude * Math.sin(4 * angle)
    total += magnitude
  }
  const tilt = total ? Math.round(Math.atan2(s, c) / 4 * 1800 / Math.PI) / 10 : 0
  return { mean, detail: n ? edges / n : 0, tilt, straight: total ? Math.hypot(c, s) / total : 0 }
}

/** The quality codes the offline measures can support. Tilt counts only for straight-on subjects. */
export function measuredIssues(measures) {
  if (!measures) return []
  if (measures.mean < measureLimits.dark) return ['dark']
  if (measures.detail < measureLimits.detail) return ['blur']
  const off = Math.abs(measures.tilt)
  return off >= measureLimits.tiltMin && off <= measureLimits.tiltMax && measures.straight >= measureLimits.straight ? ['tilted'] : []
}

// Values a person confirmed (or typed) for this photo. Only these feed the checklist rules.
export function confirmedPhotoReadings(image) {
  const confirmed = {}
  for (const key of photoReadingKeys) {
    const value = readingValue(key, image?.confirmedReadings?.[key])
    if (value) confirmed[key] = value
  }
  return confirmed
}
