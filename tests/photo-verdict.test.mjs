// The verdict on one photo: what it shows, whether it is what the slot asks for, what is wrong with it,
// how sure we are and what happens next. Offline it rests on our hand labels and the image measures;
// these tests use the labels of the real challenge photos and the real example checklist.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'
import { imageMeasures, labelObservation, measuredIssues, measureLimits, modelObservation, photoVerdict, reviewedPhotoSlots, photoReviewReason, slotName, uncheckedPhoto, verdictStatus } from '../public/photo-review.mjs'
import { photoLabels } from '../public/photo-labels.mjs'
import { flattenChecklist, guide, review, exportChecklist } from '../public/visit.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const data = new AdmZip(root + '2026_12_11_munich_csse_Hackathon/data_reonic_.zip')
const fields = flattenChecklist(JSON.parse(data.readAsText('data_reonic_big_hack/checklist.example.en.json')))
const slots = [...new Set(fields.filter(field => field.type === 'Image').map(field => field.title))].map(title => ({
  title, ids: fields.filter(field => field.type === 'Image' && field.title === title).map(field => field.id),
  role: Object.keys(guide).find(role => guide[role].field === title) || '',
}))
const slotFor = role => slots.find(slot => slot.role === role)
const label = index => labelObservation(photoLabels[index])
// A photo as addPhoto stores it after the verdict.
const stored = (index, verdict, extra = {}) => ({ id: 'p' + index, name: guide[photoLabels[index].role]?.title || 'Site photo', file: photoLabels[index].file, url: '/photo/' + index,
  role: photoLabels[index].role, facts: photoLabels[index].facts, slotTitles: photoLabels[index].slots, quality: photoLabels[index].quality, sample: true, labelled: true,
  verdict, status: verdictStatus(verdict), ...extra })
const item = (result, title) => result.items.find(entry => entry.title === title)

test('wrong subject: a roof photo for the meter slot says what it is and fills nothing', () => {
  const verdict = photoVerdict(label(15), slotFor('meter'), slots)
  assert.equal(verdict.action, 'wrong')
  assert.equal(verdict.subject, 'a roof')
  assert.equal(verdict.subjectMatchesSlot, false)
  assert.equal(verdict.confidence, .9)
  assert.equal(verdict.message.en, 'This looks like a roof, not the electricity meter (confidence 90 %). It fits “Roof overview”.')
  assert.equal(verdict.message.de, 'Das ist vermutlich ein Dach, nicht der Stromzähler (Sicherheit 90 %). Es passt zu „Dachübersicht“.')
  assert.equal(verdict.suggested, guide.roof.field)
  assert.equal(verdictStatus(verdict), 'rejected')
  const result = review(fields, { photos: [stored(15, verdict)] })
  assert.equal(item(result, guide.meter.field).status, 'missing')
  assert.equal(item(result, guide.roof.field).status, 'missing')
  // An outdoor spot for the meter cabinet: no guide subject, named from its slot.
  assert.match(photoVerdict(label(1), slotFor('cabinet'), slots).message.en, /^This looks like an outdoor spot beside the house, not the meter cabinet \(confidence 90 %\)\. It fits “Heat pump location outdoors”\.$/)
})

test('right subject, poor photo: says what is right and what is wrong, and asks for a retake', () => {
  const tilted = photoVerdict({ ...label(19), issues: ['tilted', 'cropped'] }, slotFor('cabinet'), slots)
  assert.equal(tilted.action, 'retake')
  assert.equal(tilted.subjectMatchesSlot, true)
  assert.deepEqual(tilted.quality.map(issue => issue.code), ['tilted', 'cropped'])
  assert.equal(tilted.message.en, 'This is the meter cabinet, good, but it is tilted and part of it is cut off. Please take it again.')
  // The glare on our label of photo 35 (meter) works the same way, also for a free photo.
  const glare = photoVerdict(label(35), null, slots)
  assert.equal(glare.action, 'retake')
  assert.equal(glare.slot, guide.meter.field)
  assert.equal(glare.message.en, 'This is the electricity meter, good, but glare hides part of it. Please take it again.')
  // Tilt is ignored where a photo is not taken straight on (a roof), so a roof photo is not refused for it.
  assert.equal(photoVerdict({ ...label(15), issues: ['tilted'] }, slotFor('roof'), slots).action, 'accept')
})

test('good photo: accepted with what was read; a free photo goes to the open slot it matches', () => {
  const good = photoVerdict(label(19), null, slots)
  assert.equal(good.action, 'accept')
  assert.equal(good.slot, guide.cabinet.field)
  assert.deepEqual(good.slotIds, slotFor('cabinet').ids)
  assert.equal(good.message.en, 'Meter cabinet, accepted. Read: Screw-in fuses, Wooden board, Ferraris (rotating disc).')
  const result = review(fields, { photos: [stored(19, good)] })
  assert.equal(item(result, guide.cabinet.field).status, 'filled')
  assert.deepEqual(item(result, 'Meter cabinet replacement').values, ['Yes'])
})

test('unsure: never assigned silently, the person names the slot', () => {
  const unknown = photoVerdict({}, null, slots)
  assert.equal(unknown.action, 'confirm')
  // The move form asks "Which photo is it?"; the message does not repeat it.
  assert.equal(unknown.message.en, 'Not sure what this photo shows.')
  const unmatched = photoVerdict(label(36), null, slots)
  assert.equal(unmatched.action, 'confirm')
  assert.match(unmatched.message.en, /^A garage with wallbox and car: no needed photo matches it/)
  const low = photoVerdict({ subject: 'a door', confidence: .5, source: 'model' }, slotFor('meter'), slots)
  assert.equal(low.action, 'confirm')
  assert.equal(low.message.en, 'This may be a door, not the electricity meter (confidence 50 %). Is it the electricity meter?')
  // A model reading the strict check did not verify twice is a suggestion for a free photo.
  const unverified = photoVerdict({ role: 'cabinet', subject: 'a meter cabinet', confidence: .9, verified: false }, null, slots)
  assert.equal(unverified.action, 'confirm')
  for (const verdict of [unknown, unmatched, low, unverified]) {
    assert.equal(verdictStatus(verdict), 'pending')
    assert.deepEqual(reviewedPhotoSlots({ verdict, status: 'pending' }), [])
  }
  const result = review(fields, { photos: [stored(19, unverified)] })
  assert.equal(item(result, guide.cabinet.field).status, 'missing')
  assert.equal(item(result, 'Meter cabinet replacement').status, 'missing')
  // A slot the person chose, without any check: added, and the message says it was not checked.
  const chosen = photoVerdict({}, slotFor('tile'), slots)
  assert.equal(chosen.action, 'accept')
  assert.equal(chosen.checked, false)
  assert.equal(chosen.message.en, 'Roof tile: added as you chose. It could not be checked automatically.')
})

test('use anyway: a person overrides the retake, the slot fills with the marker and manual precedence', () => {
  const verdict = photoVerdict({ ...label(19), issues: ['tilted'] }, slotFor('cabinet'), slots)
  const photo = stored(19, verdict, { status: 'accepted', confirmedSlots: verdict.slotIds, override: { despite: 'it is tilted', action: 'retake' } })
  const result = review(fields, { photos: [photo] })
  const slot = item(result, guide.cabinet.field)
  assert.equal(slot.status, 'filled')
  assert.equal(slot.evidence[0].kind, 'manual')
  assert.equal(slot.evidence[0].label, 'Meter cabinet · confirmed by you despite: it is tilted')
  assert.equal(photoReviewReason(photo), null)
  const exported = exportChecklist(result, { photos: [photo] }).items[slot.id]
  assert.deepEqual(exported.evidence[0], { type: 'photo', file: photo.file, shows: 'Meter cabinet', confirmed_by: 'consultant', despite: 'it is tilted' })
})

test('rejected photos stay in the record but never feed the checklist cross-check', () => {
  const verdict = photoVerdict({ ...label(19), issues: ['tilted'] }, slotFor('cabinet'), slots)
  const photo = stored(19, verdict)
  assert.equal(photo.status, 'rejected')
  const result = review(fields, { photos: [photo] })
  assert.equal(item(result, guide.cabinet.field).status, 'missing')
  // The old cabinet facts on its label (screw-in fuses, wooden board) do not reach the replacement rule.
  assert.equal(item(result, 'Meter cabinet replacement').status, 'missing')
  assert.ok(!result.actions.some(action => action.id === 'cabinet'))
  // The cabinet action names the reason, and the export lists the photo as rejected.
  assert.match(result.actions.find(action => action.id === 'photo-cabinet').description.en, /tilted/)
  const exported = exportChecklist(result, { photos: [photo] })
  assert.deepEqual(exported.rejected_photos, [{ file: photo.file, for_slot: guide.cabinet.field, verdict: 'retake', shows: 'a meter cabinet',
    reason: 'This is the meter cabinet, good, but it is tilted. Please take it again.', confidence: .9 }])
})

test('the model observation gives the same verdict shape; the strict role wins over the requested one', () => {
  const observation = modelObservation({ role: 'meter', status: 'confirm' }, { verdict: { subject: 'a front door', subjectMatchesSlot: false, quality: [], confidence: .9, action: 'wrong' } }, { role: 'unknown', issues: [] })
  assert.equal(observation.role, '')
  const verdict = photoVerdict(observation, slotFor('meter'), slots)
  assert.deepEqual(Object.keys(verdict).filter(key => ['subject', 'subjectMatchesSlot', 'quality', 'confidence', 'action'].includes(key)), ['subject', 'subjectMatchesSlot', 'quality', 'confidence', 'action'])
  assert.equal(verdict.action, 'wrong')
  assert.equal(verdict.source, 'model')
})

test('offline image measures: a rotated grid reads as tilted, an upright one does not', () => {
  const grid = degrees => {
    const width = 160, height = 120, gray = new Array(width * height)
    const r = degrees * Math.PI / 180
    // Large boxes with soft (supersampled) edges, like a cabinet front photographed at an angle.
    const tone = (x, y) => {
      const u = (x - 80) * Math.cos(r) + (y - 60) * Math.sin(r), v = -(x - 80) * Math.sin(r) + (y - 60) * Math.cos(r)
      return ((Math.floor(u / 25) + Math.floor(v / 25)) % 2 + 2) % 2 ? 200 : 60
    }
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let sum = 0
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) sum += tone(x + i / 4, y + j / 4)
      gray[y * width + x] = sum / 16
    }
    return imageMeasures(gray, width, height)
  }
  assert.deepEqual(measuredIssues(grid(0)), [])
  // Moderate tilt counts too, either way round: 8, 12 and 20 degrees.
  for (const degrees of [8, 12, 20, -8, -12, -20]) {
    assert.deepEqual(measuredIssues(grid(degrees)), ['tilted'], degrees + ' degrees')
    assert.ok(Math.abs(grid(degrees).tilt - degrees) <= 2, degrees + ' degrees reads ' + grid(degrees).tilt)
  }
  assert.ok(grid(12).straight >= measureLimits.straight)
  assert.deepEqual(measuredIssues({ mean: 20, detail: 100, tilt: 0, straight: 1 }), ['dark'])
  // Edges that agree on no direction (foliage, gravel) never read as tilted, whatever their mean angle.
  assert.deepEqual(measuredIssues({ mean: 120, detail: 100, tilt: 12, straight: .2 }), [])
})

test('German never repeats English words for a subject: model words, label notes and slot titles', () => {
  // A model answer in English only: German names the subject from its role, else "ein anderes Motiv".
  const free = photoVerdict({ subject: 'a front door', confidence: .9, source: 'model' }, slotFor('meter'), slots)
  assert.equal(free.message.en, 'This looks like a front door, not the electricity meter (confidence 90 %). Please take a photo of the electricity meter.')
  assert.equal(free.message.de, 'Das ist vermutlich ein anderes Motiv, nicht der Stromzähler (Sicherheit 90 %). Bitte fotografieren Sie den Stromzähler.')
  const roof = photoVerdict({ role: 'roof', subject: 'a red tiled roof from the street', confidence: .9, source: 'model' }, slotFor('meter'), slots)
  assert.match(roof.message.en, /^This looks like a red tiled roof from the street, not/)
  assert.match(roof.message.de, /^Das ist vermutlich ein Dach, nicht der Stromzähler/)
  // The model's own German words (subject_de) are used as given.
  const both = modelObservation({ status: 'confirm' }, { verdict: { subject: 'a front door', subject_de: 'eine Haustür', confidence: .9 } }, { role: 'unknown', issues: [] })
  assert.deepEqual(both.subject, { en: 'a front door', de: 'eine Haustür' })
  assert.match(photoVerdict(both, slotFor('meter'), slots).message.de, /^Das ist vermutlich eine Haustür, nicht der Stromzähler/)
  // Our label notes: the two that name no guide subject have a German name.
  assert.match(photoVerdict(label(36), null, slots).message.de, /^Eine Garage mit Wallbox und Auto: kein benötigtes Foto passt dazu/)
  assert.match(photoVerdict(label(37), null, slots).message.de, /^Ein Kellerflur: kein benötigtes Foto passt dazu/)
  // A slot without a guide subject is named by its German checklist title when one is given.
  const scaffold = { title: 'Scaffolding area', titleDe: 'Stellfläche für das Gerüst', role: '', ids: ['x'] }
  assert.deepEqual(slotName(scaffold).title, { en: 'Scaffolding area', de: 'Stellfläche für das Gerüst' })
  assert.equal(slotName(scaffold).the.de, 'das Foto „Stellfläche für das Gerüst“')
})

test('a photo nothing checked (offline, no label) fills its slot only as "needs human" until a person confirms it', () => {
  const chosen = photoVerdict({}, slotFor('tile'), slots)
  const photo = { id: 'u1', name: 'IMG_0001.jpg', file: 'IMG_0001.jpg', url: 'data:image/jpeg;base64,AA', role: 'tile', verdict: chosen, status: verdictStatus(chosen) }
  assert.equal(photo.status, 'accepted')
  assert.equal(uncheckedPhoto(photo), true)
  const slot = item(review(fields, { photos: [photo] }), guide.tile.field)
  assert.equal(slot.status, 'needs human')
  assert.match(slot.evidence[0].label, /slot chosen by you, not checked/)
  // One confirmation by the person, and it counts.
  const confirmed = { ...photo, confirmedSlots: chosen.slotIds }
  assert.equal(uncheckedPhoto(confirmed), false)
  assert.equal(item(review(fields, { photos: [confirmed] }), guide.tile.field).status, 'filled')
  // A checked photo (our label) is not "unchecked".
  assert.equal(uncheckedPhoto(stored(19, photoVerdict(label(19), slotFor('cabinet'), slots))), false)
})

test('the export lists pending photos next to rejected ones', () => {
  const pending = stored(36, photoVerdict(label(36), null, slots))
  const wrong = stored(15, photoVerdict(label(15), slotFor('meter'), slots))
  assert.equal(pending.status, 'pending')
  const exported = exportChecklist(review(fields, { photos: [pending, wrong] }), { photos: [pending, wrong] })
  assert.equal(exported.rejected_photos.length, 1)
  assert.deepEqual(exported.pending_photos, [{ file: pending.file, for_slot: null, suggested_slot: null, shows: 'a garage with wallbox and car',
    reason: pending.verdict.message.en, confidence: .9 }])
})
