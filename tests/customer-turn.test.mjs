// POST /api/customer-turn with a stand-in model that tries to file answers the homeowner never gave.
// The real server runs as a child process with OPENAI_BASE_URL pointed at the stand-in (as in pipeline.test.mjs).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const prompts = []
// The stand-in always claims the reply answers the question, which is exactly what the server must not trust.
const standIn = createServer(async (request, response) => {
  let raw = ''
  for await (const chunk of request) raw += chunk
  const body = JSON.parse(raw)
  const system = body.input.find(message => message.role === 'system' || message.role === 'developer')
  prompts.push(JSON.stringify(system?.content ?? body.instructions ?? ''))
  const user = JSON.parse([body.input.find(message => message.role === 'user').content].flat().map(part => part.text ?? part).join(''))
  const output = { intent: 'answer', values: [user.focus.options[0] || 'something'], say: 'Thanks.' }
  response.writeHead(200, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(output) }] }], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } }))
})

let app, base
test.before(async () => {
  await new Promise(resolve => standIn.listen(0, '127.0.0.1', resolve))
  const port = 4700 + Math.floor(Math.random() * 300)
  base = 'http://127.0.0.1:' + port
  app = spawn(process.execPath, ['server.mjs'], {
    cwd: root, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port), BIND_HOST: '127.0.0.1', OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: 'http://127.0.0.1:' + standIn.address().port + '/v1',
      OPENAI_MODEL: '', REONIC_VISION_API_KEY: '', REONIC_REALTIME_API_KEY: '', REONIC_WHISPER_PYTHON: '', LANGFUSE_PUBLIC_KEY: '', LANGFUSE_SECRET_KEY: '' },
  })
  await new Promise((resolve, reject) => {
    app.stdout.on('data', chunk => { if (String(chunk).includes('Site Visit Copilot')) resolve() })
    app.on('exit', code => reject(new Error('server exited with ' + code)))
  })
})
test.after(() => { app?.kill(); standIn.close() })

const turn = async body => (await fetch(base + '/api/customer-turn', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json()
const size = { kind: 'question', title: 'Desired system size in kWp', type: 'Radio', options: ['< 5 kWp', '5-7 kWp'], labels: ['unter 5 kWp', '5-7 kWp'], ask: 'Wie groß soll die Solaranlage ungefähr werden?' }

test('the server refuses a model "answer" when the reply was only a filler, in English and German', async () => {
  const english = await turn({ focus: size, next: null, message: 'okay', lang: 'en' })
  assert.equal(english.intent, 'clarify'); assert.deepEqual(english.values, [])
  assert.match(english.say, /^I could not catch an answer, could you tell me again\?/)
  const german = await turn({ focus: size, next: null, message: 'ja', lang: 'de' })
  assert.equal(german.intent, 'clarify')
  assert.match(german.say, /^Ich habe keine Antwort verstanden/)
  assert.match(prompts.at(-1), /German \(Sie form\)/)
  assert.match(prompts.at(-1), /are NOT answers/)
})

test('a reply that holds words is passed on with exact option values', async () => {
  const result = await turn({ focus: size, next: null, message: 'small, under five', lang: 'en' })
  assert.equal(result.intent, 'answer')
  assert.deepEqual(result.values, ['< 5 kWp'])
})
