// The homeowner's live voice call: the session the server asks OpenAI for. No key or network needed.
import assert from 'node:assert/strict'
import test from 'node:test'
import { customerCallSession } from '../customer-session.mjs'

const agenda = [
  { id: 'q1', kind: 'question', title: 'Desired system size in kWp', type: 'Radio', options: ['< 5 kWp', '5-7 kWp'], labels: ['unter 5 kWp', '5-7 kWp'], question: 'Wie groß soll die Solaranlage ungefähr werden?', help: 'Das ist die Größe der Solaranlage.' },
  { id: 'p1', kind: 'photo', title: 'Photos of the roof surfaces', words: 'Ihr Dach' },
]

test('the call session is strict about answers: quote and confidence are required, fillers are named as non-answers', () => {
  const session = customerCallSession({ language: 'en', agenda, customer: 'Huber' }, { model: 'gpt-transcribe', language: 'en' }, 'test-model')
  const record = session.tools.find(tool => tool.name === 'record_answer')
  assert.deepEqual(record.parameters.required, ['item_id', 'values', 'quote', 'confidence'])
  assert.deepEqual(record.parameters.properties.confidence.enum, ['high', 'medium', 'low'])
  assert.equal(record.parameters.additionalProperties, false)
  assert.match(session.instructions, /"okay", "ok", "hm"/)
  assert.match(session.instructions, /I could not catch an answer, could you tell me again\?/)
  assert.match(session.instructions, /At most two repeats/)
  assert.match(session.instructions, /read the answer back/)
  // Never invent, one question at a time, silent on noise, and the read-back wording the screen matches.
  assert.match(session.instructions, /Never invent an answer/)
  assert.match(session.instructions, /one question at a time/)
  assert.match(session.instructions, /stay silent and keep waiting: do not reply to background noise/)
  assert.match(session.instructions, /You said \.\.\., is that right\?/)
  assert.match(session.instructions, /Never say that you are filling in a form/)
  assert.match(session.instructions, /rude remarks/)
  assert.match(session.instructions, /Always speak English/)
  assert.doesNotMatch(session.instructions, /—/)
  assert.deepEqual(session.tools.map(tool => tool.name), ['record_answer', 'skip_item', 'request_photo', 'finish'])
})

test('audio: a fixed language, domain words for the recogniser, and turn detection that waits for slow speakers', () => {
  const session = customerCallSession({ language: 'de', agenda }, { model: 'gpt-transcribe', language: 'de' }, 'test-model')
  const input = session.audio.input
  assert.equal(input.transcription.language, 'de')
  assert.ok(input.transcription.keywords.includes('Zählerschrank') && input.transcription.keywords.includes('Wärmepumpe') && input.transcription.keywords.includes('Dachziegel'))
  assert.equal(input.noise_reduction.type, 'near_field')
  assert.equal(input.turn_detection.type, 'server_vad')
  // Room noise: a higher threshold, more audio before speech, a full second of silence to end a turn, and the app (not the
  // server) decides whether a turn is answered or may cut the assistant off.
  assert.ok(input.turn_detection.threshold >= .6)
  assert.ok(input.turn_detection.silence_duration_ms >= 900 && input.turn_detection.silence_duration_ms <= 1200)
  assert.ok(input.turn_detection.prefix_padding_ms >= 500)
  assert.equal(input.turn_detection.create_response, false)
  assert.equal(input.turn_detection.interrupt_response, false)
  assert.match(session.instructions, /Always speak German/)
  assert.match(session.instructions, /Das habe ich leider nicht verstanden\. Können Sie es bitte noch einmal sagen\?/)
  // The German wording reaches the model next to the English option values it must file.
  assert.match(session.instructions, /"say_options_as":\["unter 5 kWp"/)
  assert.match(session.instructions, /"options":\["< 5 kWp"/)
  // keywords is only sent to the model that documents it.
  assert.equal(customerCallSession({ language: 'en', agenda }, { model: 'whisper-1', language: 'en' }, 'm').audio.input.transcription.keywords, undefined)
})

test('a reconnected call does not start over', () => {
  assert.match(customerCallSession({ language: 'en', agenda, resumed: true }, { model: 'gpt-transcribe' }, 'm').instructions, /welcome back, do not repeat the introduction/)
  assert.match(customerCallSession({ language: 'en', agenda }, { model: 'gpt-transcribe' }, 'm').instructions, /Start with a short hello/)
})
