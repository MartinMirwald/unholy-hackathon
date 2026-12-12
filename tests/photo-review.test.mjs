import assert from 'node:assert/strict'
import { test } from 'node:test'
import { confirmedPhotoReadings, finishPhotoReview, photoReadings, photoReadingSuggestions, photoRequirements, planPhotoReview, readingValue } from '../public/photo-review.mjs'
import { review } from '../public/visit.mjs'

const visible = (role, markers = photoRequirements[role]) => ({ role, clarity: 'clear', issues: [], markers })
const meter = { id: 'pv-meter', title: 'Photo of meter 1.8.0 (readable meter number and reading)', type: 'Image' }
const cabinet = { id: 'pv-cabinet-photo', title: 'Photos of the meter cabinet', type: 'Image' }
const meterNumber = { id: 'meter-number', title: 'Meter number', type: 'Freetext' }

test('visible consumption with a missing serial keeps the display close-up and leaves the slot open', () => {
  const plan = planPhotoReview(visible('meter', ['electricity_meter', 'consumption_180_and_value']), 'meter')
  assert.equal(plan.status, 'retake')
  assert.deepEqual(plan.slots, [])
  assert.match(plan.quality[0].en, /reading is visible.*Keep this close-up/)
  assert.match(plan.quality[0].en, /serial number.*1\.8\.0/)
})

test('an unlabeled fuse enclosure stays unassigned regardless of its printed rating', () => {
  const plan = planPhotoReview(visible('fuse', ['separate_service_enclosure']))
  assert.equal(plan.status, 'confirm')
  assert.deepEqual(plan.slots, [])
  assert.match(plan.quality[0].en, /label or documentation/)
})

test('a point-of-use water heater does not document the main space-heating system', () => {
  const plan = planPhotoReview(visible('heating', ['heating_appliance', 'heating_connections_or_nameplate']), 'heating')
  assert.equal(plan.status, 'retake')
  assert.deepEqual(plan.slots, [])
  assert.match(plan.quality[0].en, /main space-heating system/)
})

test('poor quality and a mismatch with a requested capture produce a useful question', () => {
  const glare = planPhotoReview({ ...visible('meter'), issues: ['glare'] })
  assert.equal(glare.status, 'retake')
  assert.match(glare.quality[0].en, /glare/)
  const mismatch = planPhotoReview(visible('cabinet'), 'meter')
  assert.equal(mismatch.status, 'confirm')
  assert.deepEqual(mismatch.slots, [])
})

test('auto-assignment requires agreement and every required marker on both passes', () => {
  const plan = planPhotoReview(visible('meter'))
  assert.equal(plan.status, 'verify')
  assert.deepEqual(plan.slots, [])
  assert.equal(finishPhotoReview(plan, visible('cabinet'), [meter.id]).status, 'confirm')
  assert.equal(finishPhotoReview(plan, visible('meter', ['electricity_meter']), [meter.id]).status, 'retake')
  assert.equal(finishPhotoReview(plan, undefined, [meter.id]).status, 'confirm')
  assert.deepEqual(finishPhotoReview(plan, visible('meter'), [meter.id]).slots, [meter.id])
})

test('legacy AI assignments and generated facts do not carry over to new checklist reviews', () => {
  const photo = {
    id: 'legacy', role: 'meter', name: 'meter.jpg', url: '/photo/2',
    slots: [meter.id], observations: [{ id: meterNumber.id, values: ['invented'], confidence: 1 }],
  }
  const legacy = review([meter, meterNumber], { photos: [photo] })
  assert.deepEqual(legacy.items.map(item => item.status), ['missing', 'missing'])
  const confirmed = review([meter, meterNumber], { photos: [{ ...photo, confirmedSlots: [meter.id] }] })
  assert.deepEqual(confirmed.items.map(item => item.status), ['filled', 'missing'])
  assert.match(confirmed.items[0].evidence[0].label, /Consultant confirmed/)
})

test('a verified retake resolves the meter reminder without inventing the meter number', () => {
  const first = planPhotoReview(visible('meter', ['electricity_meter']))
  const second = finishPhotoReview(planPhotoReview(visible('meter')), visible('meter'), [meter.id])
  const photos = [{ id: 'retake', role: 'meter', name: 'clear.jpg', review: second }, { id: 'first', role: 'meter', name: 'cropped.jpg', review: first }]
  const result = review([meter, meterNumber], { photos })
  assert.equal(result.items[0].status, 'filled')
  assert.equal(result.items[1].status, 'missing')
  assert.equal(result.actions.some(action => action.id === 'photo-meter'), false)
})

test('a consultant correction replaces the automatic slot', () => {
  const photo = { id: 'reviewed', role: 'meter', name: 'photo.jpg', review: finishPhotoReview(planPhotoReview(visible('meter')), visible('meter'), [meter.id]), confirmedSlots: [cabinet.id] }
  assert.deepEqual(review([meter, cabinet], { photos: [photo] }).items.map(item => item.status), ['missing', 'filled'])
})

// Fuse type, board material and the 1.8.0 reading from live uploads.
const reading = (value, confidence) => ({ value, confidence })
const observed = (role, readings) => ({ ...visible(role), readings: { fuseType: reading(null, 0), board: reading(null, 0), meterReading: reading(null, 0), ...readings } })
const cabinetField = { id: 'cabinet', title: 'Meter cabinet replacement', type: 'Radio', parts: [{ text: 'Yes' }, { text: 'No' }, { text: 'Not sure' }] }
const spoken = [{ speaker: 'Consultant', text: 'The 1.8.0 reading is 37906 kilowatt hours.' }]
const livePhoto = (role, readings, extra = {}) => ({ id: 'live-' + role, role, name: role + '.jpg', url: 'data:image/jpeg;base64,AA', review: { status: 'accepted', role, slots: [], quality: [], readings }, ...extra })

test('confident readings are suggested and pre-filled but stay unconfirmed', () => {
  const first = observed('cabinet', { fuseType: reading('Screw-in fuses', .92), board: reading('Wooden board', .85) })
  const readings = photoReadings(first, observed('cabinet', { fuseType: reading('Screw-in fuses', .9), board: reading('Wooden board', .8) }))
  assert.deepEqual(readings.fuseType, { value: 'Screw-in fuses', confidence: .9, level: 'confident', confirmed: false })
  assert.equal(readings.board.confidence, .8)
  assert.equal(readings.meterReading, undefined)
  const suggestions = photoReadingSuggestions(livePhoto('cabinet', readings))
  assert.deepEqual(suggestions.map(item => [item.key, item.prefill]), [['fuseType', 'Screw-in fuses'], ['board', 'Wooden board']])
})

test('unconfirmed readings never fire the cabinet or meter rules', () => {
  const readings = photoReadings(observed('meter', { fuseType: reading('Screw-in fuses', .95), meterReading: reading('48312.7', .95) }))
  const result = review([cabinetField], { segments: spoken, photos: [livePhoto('meter', readings)] })
  assert.equal(result.items[0].status, 'missing')
  assert.equal(result.actions.some(action => action.id === 'meter-mismatch'), false)
  assert.deepEqual(confirmedPhotoReadings(livePhoto('meter', readings)), {})
})

test('confirmed readings drive cabinet replacement and the 1.8.0 mismatch check', () => {
  const readings = photoReadings(observed('meter', { fuseType: reading('Screw-in fuses', .95), meterReading: reading('48312.7', .95) }))
  const photo = livePhoto('meter', readings, { confirmedReadings: { fuseType: 'Screw-in fuses', meterReading: '48312,7' } })
  assert.deepEqual(confirmedPhotoReadings(photo), { fuseType: 'Screw-in fuses', meterReading: '48312.7' })
  const result = review([cabinetField], { segments: spoken, photos: [photo] })
  assert.deepEqual(result.items[0].values, ['Yes'])
  assert.match(result.items[0].evidence[0].label, /Consultant confirmed reading · rule: screw-in fuses/)
  const mismatch = result.actions.find(action => action.id === 'meter-mismatch')
  assert.ok(mismatch)
  assert.match(mismatch.description.en, /photo shows 1\.8\.0 = 48,312\.7 kWh, but 37,906 was read aloud/)
  const agreeing = review([cabinetField], { segments: spoken, photos: [{ ...photo, confirmedReadings: { meterReading: '37906' } }] })
  assert.equal(agreeing.actions.some(action => action.id === 'meter-mismatch'), false)
  assert.equal(agreeing.items[0].status, 'missing')
  const modern = review([cabinetField], { photos: [{ ...photo, confirmedReadings: { fuseType: 'Circuit breakers', board: 'Plastic or metal' } }] })
  assert.deepEqual(modern.items[0].values, ['No'])
})

test('low-confidence readings are offered without a pre-filled value', () => {
  const readings = photoReadings(observed('meter', { meterReading: reading('48312.7', .4), board: reading('Wooden board', .55) }))
  assert.equal(readings.meterReading.level, 'low')
  assert.equal(readings.board.level, 'low')
  const suggestions = photoReadingSuggestions(livePhoto('meter', readings))
  assert.deepEqual(suggestions.map(item => [item.key, item.value, item.prefill]), [['board', 'Wooden board', ''], ['meterReading', '48312.7', '']])
  const verified = photoReadings(observed('meter', { meterReading: reading('48312.7', .95) }), observed('meter', { meterReading: reading('48312.7', .5) }))
  assert.equal(verified.meterReading.level, 'low')
})

test('missing, invalid, disputed or out-of-place readings are not suggested', () => {
  assert.deepEqual(photoReadings(visible('meter')), {})
  assert.deepEqual(photoReadings(observed('meter', {})), {})
  assert.deepEqual(photoReadings(observed('meter', { meterReading: reading('1ESY1161', .9), fuseType: reading('Rusty fuses', .9) })), {})
  assert.deepEqual(photoReadings(observed('meter', { meterReading: reading('48312.7', .9) }), observed('meter', { meterReading: reading('48312.1', .9) })), {})
  assert.deepEqual(photoReadings(observed('meter', { meterReading: reading('48312.7', .9) }), observed('meter', {})), {})
  assert.deepEqual(photoReadings(observed('fuse', { fuseType: reading('Screw-in fuses', .9) })), {})
  assert.deepEqual(photoReadings(observed('tile', { board: reading('Wooden board', .9) })), {})
  assert.deepEqual(photoReadingSuggestions({ review: { status: 'accepted', slots: [] } }), [])
  assert.deepEqual(confirmedPhotoReadings({ confirmedReadings: { meterReading: 'unreadable', board: 'Cardboard', serial: '1ESY1161' } }), {})
  assert.equal(readingValue('meterReading', '48.312,7'), '48312.7')
  assert.equal(readingValue('fuseType', 'screw-in fuses'), 'Screw-in fuses')
})

test('roof suggestions need a matching tile close-up and human confirmation; perspective pitch is ignored', () => {
  const observation = observed('tile', { tile: reading('Flat tile', .9), material: reading('Clay appearance', .85), pitch: reading('35', .99) })
  const readings = photoReadings(observation, observation)
  assert.deepEqual(Object.keys(readings), ['tile','material'])
  const photo = livePhoto('tile', readings)
  assert.deepEqual(confirmedPhotoReadings(photo), {})
  photo.confirmedReadings = { tile: 'Flat tile', material: 'Clay appearance' }
  assert.deepEqual(confirmedPhotoReadings(photo), photo.confirmedReadings)
  assert.deepEqual(photoReadings({ ...observation, role: 'roof' }), {})
  assert.deepEqual(photoReadings(observation, observed('tile', { tile: reading('Pantile', .9) })), {})
})
