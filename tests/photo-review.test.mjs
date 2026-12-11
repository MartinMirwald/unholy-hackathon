import assert from 'node:assert/strict'
import { test } from 'node:test'
import { finishPhotoReview, photoRequirements, planPhotoReview } from '../public/photo-review.mjs'
import { review } from '../public/visit.mjs'

const visible = (role, markers = photoRequirements[role]) => ({ role, clarity: 'clear', issues: [], markers })
const meter = { id: 'pv-meter', title: 'Photo of meter 1.8.0 (readable meter number and reading)', type: 'Image' }
const cabinet = { id: 'pv-cabinet-photo', title: 'Photos of the meter cabinet', type: 'Image' }
const meterNumber = { id: 'meter-number', title: 'Meter number', type: 'Freetext' }

test('visible consumption with a missing serial number stays out of the checklist', () => {
  const plan = planPhotoReview(visible('meter', ['electricity_meter', 'consumption_180_and_value']), 'meter')
  assert.equal(plan.status, 'retake')
  assert.deepEqual(plan.slots, [])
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
