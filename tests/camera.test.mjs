import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cameraSupported, frameBox, frameFor, levelState, liveHint, nextSubject, neededList, PITCH_LIMIT, ROLL_LIMIT, SUBJECT_FRAMES, subjectOfSlot, tiltFrom } from '../public/camera.mjs'
import { guide } from '../public/visit.mjs'
import { t } from '../public/i18n.mjs'

test('every guide subject and the heat pump spot has a frame, an instruction line in EN and DE, and a title', () => {
  for (const role of [...Object.keys(guide), 'heatpump']) {
    assert.ok(SUBJECT_FRAMES[role], role)
    for (const lang of ['en', 'de']) {
      assert.notEqual(t('cam.line.' + role, {}, lang), 'cam.line.' + role)
      assert.notEqual(t('cam.subject.' + role, {}, lang), 'cam.subject.' + role)
    }
    assert.notEqual(t('cam.line.' + role, {}, 'en'), t('cam.line.' + role, {}, 'de'))
  }
  assert.equal(frameFor('unknown'), SUBJECT_FRAMES.other)
})

test('frame shapes: cabinet and heating portrait, meter a small landscape box, roof and heat pump wide with a horizon', () => {
  const phone = [390, 660]
  const box = role => frameBox(role, ...phone)
  for (const role of ['cabinet', 'heating']) assert.ok(box(role).height > box(role).width, role + ' portrait')
  assert.ok(box('meter').width > box('meter').height * 1.4, 'meter landscape')
  assert.ok(box('meter').width * box('meter').height < box('cabinet').width * box('cabinet').height, 'meter smaller than cabinet')
  for (const role of ['roof', 'heatpump']) {
    assert.ok(box(role).width > box(role).height, role + ' wide')
    assert.equal(frameFor(role).horizon, true)
  }
  assert.ok(!frameFor('cabinet').horizon)
  // Always inside the view, in portrait and landscape.
  for (const [w, h] of [[360, 560], [390, 660], [1366, 700], [844, 300]]) for (const role of Object.keys(SUBJECT_FRAMES)) {
    const b = frameBox(role, w, h)
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= w && b.y + b.height <= h, role + ' in ' + w + 'x' + h)
    assert.ok(Math.abs(b.width / b.height - frameFor(role).aspect) < 0.02, role + ' keeps its aspect')
  }
})

test('checklist slots map to their subject', () => {
  assert.equal(subjectOfSlot('Photos of the meter cabinet'), 'cabinet')
  assert.equal(subjectOfSlot('Photo of meter 1.8.0 (readable meter number and reading)'), 'meter')
  assert.equal(subjectOfSlot('Photos of the roof surfaces'), 'roof')
  assert.equal(subjectOfSlot('Photo of a roof tile'), 'tile')
  assert.equal(subjectOfSlot('Photos of the current heating system'), 'heating')
  assert.equal(subjectOfSlot('Heat pump location outdoors'), 'heatpump')
  assert.equal(subjectOfSlot('Photo of the service connection box'), 'fuse')
  assert.equal(subjectOfSlot('Scaffolding area'), 'other')
})

test('tilt math: upright portrait is level, a sideways lean is roll, leaning back is pitch, flat is flat', () => {
  const close = (a, b) => assert.ok(Math.abs(a - b) < 0.5, a + ' ≈ ' + b)
  const upright = tiltFrom(90, 0)
  close(upright.roll, 0); close(upright.pitch, 0); assert.equal(upright.flat, false)
  // Upright and turned 10 degrees in the screen's own plane: the sensor reports beta 80 with gamma at -90 (or +90
  // the other way). Near upright a small gamma is a turn around the vertical, not a lean, so it is still level.
  close(tiltFrom(80, -89.9).roll, 10)
  close(tiltFrom(80, 89.9).roll, -10)
  assert.ok(Math.abs(tiltFrom(88, 30).roll) < 2, 'a small gamma near upright is no lean')
  // Leaning the top away (beta 70): the camera points 20 degrees down; beta 110: 20 degrees up.
  close(tiltFrom(70, 0).pitch, -20)
  close(tiltFrom(110, 0).pitch, 20)
  close(tiltFrom(70, 0).roll, 0)
  // Flat on a table.
  assert.equal(tiltFrom(0, 0).flat, true)
  // Landscape: held sideways (gamma -90 with the screen angle 90) is level.
  close(Math.abs(tiltFrom(0, -90, 90).roll) % 180, 0)
  assert.equal(tiltFrom(undefined, 3), null)
})

test('level state: amber past the limits, green within them, no level for the roof tile', () => {
  assert.equal(levelState(null, 'cabinet'), 'unknown')
  assert.equal(levelState({ roll: 0, pitch: 0, flat: false }, 'cabinet'), 'level')
  assert.equal(levelState({ roll: ROLL_LIMIT - 1, pitch: 0, flat: false }, 'meter'), 'level')
  assert.equal(levelState({ roll: ROLL_LIMIT + 1, pitch: 0, flat: false }, 'meter'), 'tilted')
  assert.equal(levelState({ roll: -(ROLL_LIMIT + 1), pitch: 0, flat: false }, 'roof'), 'tilted')
  // Pitch counts only where the photo must be straight on: the roof is shot upwards from the street.
  assert.equal(levelState({ roll: 0, pitch: PITCH_LIMIT + 5, flat: false }, 'cabinet'), 'tilted')
  assert.equal(levelState({ roll: 0, pitch: 30, flat: false }, 'roof'), 'level')
  assert.equal(levelState({ roll: 40, pitch: -80, flat: true }, 'tile'), 'free')
  assert.equal(levelState({ roll: 0, pitch: -80, flat: true }, 'meter'), 'tilted')
  // From real sensor values: an upright phone leaning 7 degrees sideways is amber.
  assert.equal(levelState(tiltFrom(83, -89.9), 'cabinet'), 'tilted')
  assert.equal(levelState(tiltFrom(87, -89.9), 'cabinet'), 'level')
  assert.equal(levelState(tiltFrom(89, 2), 'cabinet'), 'level')
})

test('next subject: the next one still needed after the current, wrapping around; none when all are done', () => {
  const list = [{ id: 'a', done: true }, { id: 'b', done: false }, { id: 'c', done: true }, { id: 'd', done: false }]
  assert.equal(nextSubject(list, 'b'), 'd')
  assert.equal(nextSubject(list, 'd'), 'b')
  assert.equal(nextSubject(list.map(item => ({ ...item, done: item.id !== 'b' })), 'b'), null)
})

test('camera support: needs getUserMedia on a secure page', () => {
  assert.equal(cameraSupported({ isSecureContext: true, navigator: { mediaDevices: { getUserMedia() {} } } }), true)
  assert.equal(cameraSupported({ isSecureContext: false, navigator: { mediaDevices: { getUserMedia() {} } } }), false)
  assert.equal(cameraSupported({ isSecureContext: true, navigator: {} }), false)
})

test('the needed list is status only: no capture buttons, one row per photo, escaped', () => {
  const html = neededList([{ title: 'Meter <cabinet>', note: 'Done', state: 'done', image: 19, attrs: 'data-action="guide" data-role="cabinet"' }, { title: 'Roof', note: 'Whole roof', state: 'now' }],
    { icon: name => '[' + name + ']', escape: value => String(value).replace(/</g, '&lt;').replace(/>/g, '&gt;'), label: 'Photos still needed' })
  assert.equal((html.match(/<li /g) || []).length, 2)
  assert.ok(!/data-action="photo"/.test(html))
  assert.match(html, /Meter &lt;cabinet&gt;/)
  assert.match(html, /\[circle-check\]/)
  assert.match(html, /class="need now"/)
})

test('live hint: dark, glare, shaking and flat frames each get their hint in EN and DE; a good frame gets none', () => {
  const W = 96, H = 72
  const make = fn => { const data = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = fn(x, y); return { width: W, height: H, data } }
  const textured = make((x, y) => ((x >> 1) + (y >> 1)) % 2 ? 160 : 100)
  assert.equal(liveHint(make(() => 20), null), 'cam.hint.dark')
  assert.equal(liveHint(make(() => 255), null), 'cam.hint.glare')
  assert.equal(liveHint(make(() => 128), null), 'cam.hint.focus')
  assert.equal(liveHint(textured, null), '')
  assert.equal(liveHint(textured, textured), '')
  const shifted = make((x, y) => ((x >> 1) + (y >> 1)) % 2 ? 100 : 160)
  assert.equal(liveHint(shifted, textured), 'cam.hint.steady')
  assert.equal(liveHint(null, null), '')
  for (const key of ['cam.hint.dark', 'cam.hint.glare', 'cam.hint.steady', 'cam.hint.focus']) {
    assert.notEqual(t(key, {}, 'en'), key)
    assert.notEqual(t(key, {}, 'de'), key)
    assert.notEqual(t(key, {}, 'en'), t(key, {}, 'de'))
  }
})
