import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyMeterText } from '../meter-ocr.mjs'
import { review } from '../public/visit.mjs'

const observation = { role: 'meter', clarity: 'clear', issues: [], markers: ['electricity_meter', 'consumption_180_and_value', 'separately_readable_meter_serial'] }
const readings = { meterReading: { value: '48312.7' } }
const line = text => ({ text, score: .98 })
const meterField = { id: 'meter-no', title: 'Meter number', type: 'Freetext' }

test('matching meter OCR preserves leading zero, punctuation and decimal position', () => {
  const meterText = verifyMeterText(observation, readings, '001ESY-AB9', [line('1.8.0 48312,7 kWh'), line('Serial: 001ESY-AB9')])
  assert.deepEqual(meterText, { meterReading: { value: '48312.7', status: 'verified' }, meterNumber: { value: '001ESY-AB9', status: 'verified' } })
  const result = review([meterField], { photos: [{ name: 'Meter', review: { status: 'retake', meterText } }] })
  assert.equal(result.items[0].status, 'filled')
  assert.deepEqual(result.items[0].values, ['001ESY-AB9'])
})

test('a different register, an ambiguous OCR result or a single reader never verifies a number', () => {
  const metering = verifyMeterText(observation, readings, '001ESY-AB9', [line('2.8.0 48312.7 kWh'), line('Serial: 001ESY-AB8')])
  assert.equal(metering.meterReading.status, 'review')
  assert.deepEqual(metering.meterNumber, { value: '001ESY-AB9', status: 'review', alternative: '001ESY-AB8' })
  assert.equal(verifyMeterText(observation, readings, null, [line('1.8.0 48312.7'), line('1.8.0 48312.9')]).meterReading.status, 'review')
  assert.equal(verifyMeterText(observation, readings, null, undefined).meterReading.status, 'review')
  assert.deepEqual(verifyMeterText({ ...observation, issues: ['glare'] }, readings, null, [line('1.8.0 48312.7')]), {})
})

test('meter proposals reach the checklist only on Yes and rejecting them cannot restore legacy suggestions', () => {
  const meterText = { meterNumber: { value: '001ESY-AB9', status: 'review' } }
  const photo = { name: 'Meter', review: { status: 'accepted', slots: [], meterText, findings: { facts: { meterNumber: '001ESYAB9' }, confidence: .99 } } }
  assert.equal(review([meterField], { photos: [photo] }).items[0].status, 'missing')
  assert.equal(review([meterField], { photos: [{ ...photo, meterTextReview: { meterNumber: 'yes' } }] }).items[0].status, 'filled')
  assert.equal(review([meterField], { photos: [{ ...photo, meterTextReview: { meterNumber: 'no' } }] }).items[0].status, 'missing')
})
