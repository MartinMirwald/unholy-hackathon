import test from 'node:test'
import assert from 'node:assert/strict'
import { meterReading, parseNumber, parseSpokenNumber, sameReading } from '../public/numbers.mjs'

test('German and English written numbers', () => {
  assert.equal(parseNumber('48.312,7'), 48312.7)
  assert.equal(parseNumber('48,312.7'), 48312.7)
  assert.equal(parseNumber('48312.7'), 48312.7)
  assert.equal(parseNumber('1.234.567'), 1234567)
  assert.equal(parseNumber('12,5'), 12.5)
  assert.equal(parseNumber('€3,500'), 3500)
})

test('a single thousands group follows the locale', () => {
  assert.equal(parseNumber('2.700', 'de'), 2700)
  assert.equal(parseNumber('2,700', 'en'), 2700)
  assert.equal(parseNumber('2,700', 'de'), 2.7)
})

test('spoken English and German numbers', () => {
  assert.equal(parseSpokenNumber('thirty-seven thousand nine hundred six.'), 37906)
  assert.equal(parseSpokenNumber('thirty-five hundred'), 3500)
  assert.equal(parseSpokenNumber('siebenunddreißigtausendneunhundertsechs'), 37906)
  assert.equal(parseSpokenNumber('dreitausendfünfhundert Euro'), 3500)
  assert.equal(parseSpokenNumber('nothing to see'), null)
})

test('meter readings skip the register name', () => {
  // transcript-1, segment 153
  assert.deepEqual(meterReading('Display says one point eight point zero, thirty-seven thousand nine hundred six. Photo, so the number and the reading are both on there.'), { register: '1.8.0', value: 37906 })
  assert.deepEqual(meterReading('Zählerstand eins komma acht komma null: achtundvierzigtausenddreihundertzwölf'), { register: '1.8.0', value: 48312 })
  assert.deepEqual(meterReading('1.8.0 48.312,7 kWh'), { register: '1.8.0', value: 48312.7 })
  assert.equal(meterReading('The meter is in the hallway.'), null)
})

test('readings match despite a dropped decimal', () => {
  assert.ok(sameReading(48312.7, 48312))
  assert.ok(!sameReading(48312.7, 37906))
})
