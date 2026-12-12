import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraHint } from '../public/guided-camera.mjs'

const frame = sample => ({ width: 96, height: 72, data: Uint8Array.from({ length: 96 * 72 }, (_, i) => sample(i % 96, Math.floor(i / 96))) })
const detail = frame((x, y) => (x + y) % 2 ? 80 : 155)

test('camera hints prioritize unusable exposure and movement over framing', () => {
  assert.equal(cameraHint(frame(() => 15), detail, { x: .2, y: .5 }), 'Add light to the subject.')
  assert.match(cameraHint(frame(() => 255), detail), /Bright areas/)
  assert.equal(cameraHint(detail, frame(() => 180)), 'Hold the phone steady.')
  assert.match(cameraHint(frame(() => 120)), /focus/)
})

test('camera arrows point toward an off-center tracked subject', () => {
  assert.match(cameraHint(detail, detail, { x: .2, y: .5 }), /Pan left/)
  assert.match(cameraHint(detail, detail, { x: .8, y: .5 }), /Pan right/)
  assert.match(cameraHint(detail, detail, { x: .5, y: .5 }), /Subject centered/)
  assert.equal(cameraHint(detail, detail), 'Align the subject with the guide.')
})
