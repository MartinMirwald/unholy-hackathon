import assert from 'node:assert/strict'
import { test } from 'node:test'
import { demo, review, visitQuestions } from '../public/visit.mjs'

const radio = (id, title, ...options) => ({ id, title, type: 'Radio', parts: options.map(text => ({ text })) })
const fields = [
  radio('timing', 'When should the project be carried out?', 'As soon as possible', 'In 2-3 months'),
  radio('existingPV', 'Existing PV system (incl. balcony solar)', 'Yes', 'No'),
  { id: 'pitch', title: 'Roof pitch', type: 'Freetext' },
  { ...radio('hot-water', 'How is hot water supplied?', 'Instantaneous water heater'), type: 'Checkbox' },
]
const turn = (text, speaker = 'Unidentified speaker') => ({ text, speaker })
const screenshotTurn = turn('Let’s start with what you want for the house. Solar, the wall box. We’re getting an electric car next year.')

function questions(additional, options = {}) {
  const segments = [...demo.segments, ...additional]
  return visitQuestions(review(fields, { segments, photos: demo.photos, edits: options.edits }), {
    segments, photos: demo.photos, asked: options.asked || new Set(), includeAsked: options.includeAsked,
  })
}

test('the reported solar and wallbox conversation leaves installation timing open', () => {
  assert.equal(questions([screenshotTurn])[0].id, 'timeline')
})

test('a previously answered or asked timeline leaves a relevant wallbox follow-up', () => {
  assert.equal(questions([screenshotTurn], { edits: { timing: ['In 2-3 months'] } })[0].id, 'wallbox-location')
  assert.equal(questions([screenshotTurn], { asked: new Set(['timeline']) })[0].id, 'wallbox-location')
})

test('spoken timing and parking answers resolve their questions without closing existing solar', () => {
  const answers = [screenshotTurn, turn('Ideally in two to three months.'), turn('We park it in the driveway.')]
  assert.equal(questions(answers)[0].id, 'existing-pv')
  assert.deepEqual(questions([...answers, turn('We have no existing solar panels.')]), [])
})

test('an unanswered question may be repeated explicitly even after the copilot asks it', () => {
  const asked = new Set(['timeline'])
  assert.equal(questions([screenshotTurn], { asked, includeAsked: true })[0].id, 'timeline')
})
