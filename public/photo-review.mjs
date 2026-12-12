const message = (en, de) => ({ en, de })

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
  if (image.review?.status !== 'accepted') return []
  return image.retakeSlot ? image.review.slots.filter(slot => slot === image.retakeSlot) : image.review.slots
}

export function photoReviewReason(image) {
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

// Values a person confirmed (or typed) for this photo. Only these feed the checklist rules.
export function confirmedPhotoReadings(image) {
  const confirmed = {}
  for (const key of photoReadingKeys) {
    const value = readingValue(key, image?.confirmedReadings?.[key])
    if (value) confirmed[key] = value
  }
  return confirmed
}
