import test from 'node:test'
import assert from 'node:assert/strict'
import { fuseRating, meterReading, parseNumber, parseSpokenNumber, sameReading } from '../public/numbers.mjs'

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

test('fuseRating reads phases and amps from written and spoken ratings', () => {
  const cases = [
    ['3x35A', 3, 35],
    ['3 × 35 A', 3, 35],
    ['3 X 63 A', 3, 63],
    ['3*50A', 3, 50],
    ['drei mal fünfunddreißig Ampere', 3, 35],
    ['dreimal fünfunddreißig Ampere', 3, 35],
    ['drei mal fünfunddreissig Ampere', 3, 35],
    ['3 mal 35 Ampere', 3, 35],
    ['Die Hauptsicherung ist 3x63A, das reicht.', 3, 63],
    ['three by sixty-three amps', 3, 63],
    ['three times fifty amps', 3, 50],
    ['Main fuse is 3 x 35 amps.', 3, 35],
    ['1x40A', 1, 40],
    ['ein mal vierzig Ampere', 1, 40],
    ['3x35A und 3x63A', 3, 35],
    ['3malfünfunddreißig Ampere', 3, 35],
    ['Ich war schon drei mal da, die Hauptsicherung ist 3x35A', 3, 35],
    ['Einmal ja, 3 x 63 A', 3, 63],
    ['three by a hundred amps', 3, 100],
  ]
  for (const [text, phases, amps] of cases) assert.deepEqual(fuseRating(text), { phases, amps }, text)
})

test('fuseRating returns null for anything that is not clearly a fuse rating', () => {
  const misses = [
    '35 A', '3x35', 'NYY 4x35 mm²', '5x10 mm²', '3x35 kW', '3 x 35 kWh', '2x35A', '4x35A',
    '3x35,5A', 'I called three times. 35 amps.', '3x0A', '', null, undefined, 42,
    'The meter is in the hallway.', '1,3x35A', '1.3x35A', 'drei mal da',
  ]
  for (const text of misses) assert.equal(fuseRating(text), null, String(text))
})

test('readings match despite a dropped decimal', () => {
  assert.ok(sameReading(48312.7, 48312))
  assert.ok(!sameReading(48312.7, 37906))
})
