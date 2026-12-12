// Customer mode: the homeowner prepares the visit alone, on their own phone.
// An assistant walks through the checklist as a conversation: one question at a time, it explains when
// asked, accepts "I don't know" without inventing an answer, and then guides the photos.
// The conversation is stored as a transcript and every answer as a fact tied to the homeowner's own
// words, so the consultant gets the same checklist with status, evidence and confidence as on site.
//
// The agenda (what is still open, what comes next) is plain code. The model is only asked to understand
// one reply and to word the next sentence, through POST /api/customer-turn. Without a model key the
// local fallback below does both with simple rules.

import { realtimeVoice } from './realtime.mjs'

const EXPERT = /photo quality|14a|control box|merg|apply for|cabinet|meter change|scaffold|passage|fuse|date of birth|meter number|both meter|module|details of|pitch|more information|anything else noticeable/i
// The photos a homeowner can take safely, in a sensible order, each in words they understand.
const PHOTO_PLAN = [
  [/^Photos of the roof surfaces/i, 'your roof, taken from the garden or the street so the whole roof side is visible'],
  [/^Photos of the meter cabinet/i, 'your meter cabinet. Open the door if it opens by hand, and please do not touch anything inside'],
  [/^Photo of meter 1\.8\.0/i, 'your electricity meter, close up, so the numbers on the display and the meter number are readable'],
  [/^Photos of the current heating system/i, 'your heating system, the boiler, from the front'],
  [/^Heat pump location outdoors/i, 'the place outside where a heat pump could stand, with some of the surroundings'],
]
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase()
const options = item => (item.parts || []).map(part => part.text ?? part.title ?? '').filter(Boolean)

/** What the homeowner is asked, in order: questions first, then a handful of photos. Twin questions once. */
export function agenda(result) {
  const seen = new Set()
  const once = item => !seen.has(item.title) && seen.add(item.title)
  const questions = result.items.filter(item => ['Radio', 'Checkbox', 'Freetext'].includes(item.type) && !EXPERT.test(item.title) && once(item))
  const photos = PHOTO_PLAN.map(([pattern, words]) => { const item = result.items.find(entry => entry.type === 'Image' && pattern.test(entry.title)); return item && { ...item, words } }).filter(Boolean)
  return [...questions.map(item => ({ kind: 'question', id: item.id, title: item.title, type: item.type, options: options(item) })),
    ...photos.map(item => ({ kind: 'photo', id: item.id, title: item.title, words: item.words, options: [] }))]
}

const fresh = () => ({ messages: [], focus: null, answered: [], skipped: [], finished: false, voice: false, pendingPhoto: null })
const open = (state, list) => list.filter(item => !state.customer.answered.includes(item.id) && !state.customer.skipped.includes(item.id))

// A consultant's checklist wording, turned towards the person answering.
const PLAIN = [
  [/^Desired system size/i, 'Roughly how big should the solar system be'],
  [/^Competing offer/i, 'Have you already received an offer from another company'],
  [/^Other customer wishes/i, 'Is there anything else you would like us to plan for, for example a battery or a wallbox'],
  [/^Ownership/i, 'Do you own the house, and do you live in it yourself'],
  [/^Property type|^What type of property/i, 'What kind of building is it'],
  [/^Annual (electricity )?consumption/i, 'Roughly how much electricity do you use per year, in kWh'],
  [/^Tile type/i, 'Do you know what kind of roof tiles you have'],
  [/^How is hot water supplied/i, 'How do you get your hot water today'],
  [/^Year of construction|^Build(ing)? year/i, 'Do you know roughly when the house was built'],
  [/^Is there a solar thermal/i, 'Do you have solar thermal panels on the roof, the kind that heat water'],
  [/^How far is the heat pump/i, 'Roughly how far is it from where a heat pump could stand outside to the nearest neighbouring building'],
  [/^Existing PV/i, 'Do you already have solar panels, including a small balcony kit'],
  [/^Meter location/i, 'Where in the house is your electricity meter'],
  [/smart energy management/i, 'Would you like the system to manage your energy automatically, for example charge a car when the sun shines'],
  [/^Is the building listed/i, 'Is your house a listed building, under heritage protection'],
  [/^When should the project/i, 'When would you like the work to be done'],
]
const toYou = title => (PLAIN.find(([pattern]) => pattern.test(title))?.[1]) || title.replace(/^Does the customer want/i, 'Would you like').replace(/the customer's|customer's/gi, 'your').replace(/the customer/gi, 'you').replace(/^Is the building/i, 'Is your building')
const ask = item => {
  if (!item) return 'That was everything. Thank you! Tap “Send to my installer” and your consultant has it all.'
  if (item.kind === 'photo') return 'Now a photo, please: ' + (item.words || item.title) + '. Tap “Take photo” when you are ready.'
  const text = toYou(item.title)
  return /\?$/.test(text) ? text : text + '?'
}

/** Local stand-in for the model: understand one reply, then word the next sentence. */
export function localTurn({ focus, next, message }) {
  const text = message.trim().toLowerCase().replace(/[’‘]/g, "'")
  if (/\b(don'?t|do not) understand\b|what do you mean|what is that|what does that mean|\bexplain\b|^what\??$|^huh\??$/.test(text)) {
    return { intent: 'clarify', values: [], say: 'No problem. I am asking: ' + ask(focus) + (focus.options.length ? ' The choices are: ' + focus.options.join(', ') + '. Tap the one that fits best, or “I don’t know”.' : ' A short answer in your own words is fine.') }
  }
  if (/\b(don'?t|do not) know\b|no idea|not sure|\bskip\b|^pass$/.test(text)) return { intent: 'unknown', values: [], say: 'That is fine, your consultant will check it on site. ' + ask(next) }
  if (focus.options.length) {
    const yes = /^(yes|yeah|yep|sure|of course|correct|right|ja)\b/.test(text), no = /^(no|nope|nah|not really|nein)\b/.test(text)
    // An exact option (a tapped chip) wins, then an option named in full, then a distinctive word of exactly one option.
    const exact = focus.options.filter(option => same(option, text))
    const named = focus.options.filter(option => text.includes(option.toLowerCase()))
    const words = option => option.toLowerCase().split(/[^a-z0-9äöüß]+/).filter(word => word.length > 3)
    const hinted = focus.options.filter(option => words(option).some(word => text.includes(word) && focus.options.filter(other => words(other).includes(word)).length === 1))
    const direct = exact.length ? exact : named.length ? named : hinted
    const picked = direct.length ? direct : yes ? focus.options.filter(option => same(option, 'Yes')) : no ? focus.options.filter(option => same(option, 'No')) : []
    if (!picked.length || (focus.type === 'Radio' && picked.length > 1)) return { intent: 'clarify', values: [], say: 'Sorry, I did not catch which one fits. ' + ask(focus) + ' You can tap one of the choices below.' }
    return { intent: 'answer', values: picked, say: 'Thanks. ' + ask(next) }
  }
  if (text.length < 2) return { intent: 'clarify', values: [], say: 'Could you say a little more? ' + ask(focus) }
  return { intent: 'answer', values: [message.trim()], say: 'Thanks, noted. ' + ask(next) }
}

function speak(ctx, text) {
  const state = ctx.state()
  if (!state.customer.voice || !('speechSynthesis' in window)) return
  const voice = new SpeechSynthesisUtterance(text.replace(/[“”]/g, ''))
  voice.lang = 'en-US'
  // After the question is spoken the assistant listens, so it works like a call.
  voice.onend = () => { if (state.customer.voice && !state.customer.pendingPhoto && !state.customer.finished) listen(ctx) }
  speechSynthesis.cancel(); speechSynthesis.speak(voice)
}

function say(ctx, text, extra = {}) {
  const state = ctx.state()
  state.customer.messages.push({ from: 'copilot', text, ...extra })
  state.segments = [...state.segments, { timeSeconds: null, speaker: 'Copilot', text }]
  speak(ctx, text)
}

function advance(ctx) {
  const state = ctx.state()
  const next = open(state, agenda(ctx.result()))[0] || null
  state.customer.focus = next?.id || null
  state.customer.pendingPhoto = next?.kind === 'photo' ? next.id : null
  return next
}

function begin(ctx) {
  const state = ctx.state()
  if (!state.customer) state.customer = fresh()
  if (state.customer.messages.length) return
  state.mode = 'customer'
  state.extracted = state.extracted || { facts: [], speakers: [{ speaker: 'Homeowner', role: 'homeowner' }, { speaker: 'Copilot', role: 'consultant' }], promises: [], personCheck: -1, photoMentions: [] }
  const list = agenda(ctx.result())
  const first = advance(ctx)
  say(ctx, 'Hello' + (state.name && state.name !== 'New customer' ? ' ' + state.name : '') + '! I will help you prepare your installer’s visit. ' + list.filter(item => item.kind === 'question').length + ' short questions and ' + list.filter(item => item.kind === 'photo').length + ' photos, about ten minutes. If you do not know something, just say so. ' + ask(first))
  ctx.save()
}

async function reply(ctx, message) {
  const state = ctx.state()
  const customer = state.customer
  const list = agenda(ctx.result())
  const focus = list.find(item => item.id === customer.focus)
  customer.messages.push({ from: 'you', text: message })
  state.segments = [...state.segments, { timeSeconds: null, speaker: 'Homeowner', text: message, reference: 'Customer self-check' }]
  const segment = state.segments.length - 1
  if (!focus || focus.kind === 'photo') { say(ctx, focus ? 'Tap “Take photo” below, or “Skip” if you cannot take it right now.' : ask(null)); ctx.save(); return ctx.render() }
  const next = open(state, list).filter(item => item.id !== focus.id)[0] || null
  customer.thinking = true; ctx.render()
  let turn
  try {
    turn = await ctx.request('/api/customer-turn', { focus, next, message, history: customer.messages.slice(-7, -1), customer: state.name })
  } catch { turn = localTurn({ focus, next, message }) }
  customer.thinking = false
  let values = Array.isArray(turn.values) ? turn.values.map(String).filter(Boolean) : []
  if (focus.options.length) values = focus.options.filter(option => values.some(value => same(value, option)))
  if (turn.intent === 'answer' && !values.length) turn = { ...localTurn({ focus, next, message: 'what do you mean' }), intent: 'clarify' }
  if (turn.intent === 'answer') {
    // The answer is filed as a fact that points at the homeowner's own sentence: that is the evidence.
    state.extracted = { ...state.extracted, facts: [...state.extracted.facts, { id: focus.id, values, segment, confidence: .85, basis: 'stated' }] }
    customer.answered.push(focus.id)
    advance(ctx)
  } else if (turn.intent === 'unknown') { customer.skipped.push(focus.id); advance(ctx) }
  say(ctx, String(turn.say || ask(list.find(item => item.id === customer.focus))))
  ctx.save(); ctx.render()
}

async function photo(ctx, file) {
  const state = ctx.state()
  const customer = state.customer
  const slot = customer.pendingPhoto
  if (!slot || !file) return
  customer.thinking = true; ctx.render()
  const before = state.photos.length
  await ctx.addPhoto(file, '', slot, true)
  customer.thinking = false
  const image = ctx.state().photos.length > before ? ctx.state().photos[0] : null
  const problem = image && (image.review?.status === 'retake' ? (ctx.photoReason(image)?.en || 'it is hard to read') : null)
  customer.messages.push({ from: 'you', text: 'Photo taken', photo: image?.url })
  const live = call && customer.calling === 'live'
  if (!image) live ? tellCall('The photo file could not be opened. Ask them to try again with the camera.') : say(ctx, 'That file could not be opened. Please try again with the camera.')
  else if (problem && !customer.retried) {
    customer.retried = true
    live ? tellCall('The photo arrived but has a problem: ' + problem + ' Ask them kindly to take it once more, or to say so if that is not possible.') : say(ctx, 'Thank you. One thing: ' + problem.replace(/\.$/, '') + '. Could you take it once more? If it is not possible, tap “Skip”.')
  } else {
    customer.retried = false; customer.answered.push(slot)
    const next = advance(ctx)
    live ? tellCall('The photo arrived and is fine. ' + (next ? 'Continue with the next item: ' + JSON.stringify(brief(next)) : 'Nothing is open any more: thank them, tell them to tap “Send to my installer”, and call finish.')) : say(ctx, 'Perfect, thank you. ' + ask(next))
  }
  ctx.save(); ctx.render()
}

// ---- The voice call: OpenAI's live voice model leads the conversation and files answers through tools. ----
let call
const brief = item => item && ({ item_id: item.id, kind: item.kind, title: item.title, ...(item.options?.length ? { options: item.options } : {}), ...(item.words ? { how_to_ask: item.words } : {}) })
// A note from the app to the assistant, followed by its spoken reaction.
function tellCall(text) {
  call?.voice.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '[App, not the homeowner] ' + text }] } })
  call?.voice.send({ type: 'response.create' })
}

async function startCall(ctx) {
  const state = ctx.state()
  const customer = state.customer
  if (call) return
  let stream
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }) }
  catch { return ctx.notify('The call needs your microphone. Allow it in the browser and try again.') }
  window.speechSynthesis?.cancel(); customer.voice = false
  customer.calling = 'connecting'; ctx.render()
  const list = open(state, agenda(ctx.result()))
  call = { stream, used: -1 }
  call.voice = realtimeVoice({
    stream, language: 'en', visitId: state.id, speaks: true, extra: { mode: 'customer', customer: state.name, agenda: list.map(item => ({ id: item.id, kind: item.kind, title: item.title, type: item.type, options: item.options, words: item.words })) },
    onEvent: event => callEvent(ctx, event),
    onClose: reason => { for (const track of stream.getTracks()) track.stop(); call = null; const current = ctx.state().customer; if (current) { current.calling = null; if (reason && !current.finished && !current.callDone) ctx.notify(reason + ' You can continue by typing.') } ctx.save(); ctx.render() },
    onSpeakerBlocked: () => ctx.notify('Tap the screen once so the assistant can be heard.'),
  })
  await call.voice.connect()
}

function heard(ctx, text) {
  const state = ctx.state()
  const customer = state.customer
  // If an answer was filed before its transcript arrived, the placeholder takes the real words.
  const placeholder = customer.messages.findLast?.(message => message.from === 'you' && message.pending)
  if (placeholder) { placeholder.text = text; delete placeholder.pending; state.segments[placeholder.segment].text = text; state.segments = [...state.segments]; return }
  state.segments = [...state.segments, { timeSeconds: null, speaker: 'Homeowner', text, reference: 'Customer self-check' }]
  customer.messages.push({ from: 'you', text, segment: state.segments.length - 1 })
}

function callEvent(ctx, event) {
  const state = ctx.state()
  const customer = state.customer
  if (!customer || !call) return
  if (event.type === 'session.created') { customer.calling = 'live'; call.voice.send({ type: 'response.create' }); ctx.render() }
  else if (event.type === 'conversation.item.input_audio_transcription.completed') { const text = String(event.transcript || '').trim(); if (text) { heard(ctx, text); ctx.save(); ctx.render() } }
  else if (event.type === 'response.output_audio_transcript.done') {
    const text = String(event.transcript || '').trim()
    if (text) { customer.messages.push({ from: 'copilot', text }); state.segments = [...state.segments, { timeSeconds: null, speaker: 'Copilot', text }]; ctx.save(); ctx.render() }
  } else if (event.type === 'response.function_call_arguments.done') tool(ctx, event)
  else if (event.type === 'error') console.warn('Live voice:', event.error?.message || event.error?.code || 'error')
}

function tool(ctx, event) {
  const state = ctx.state()
  const customer = state.customer
  const list = agenda(ctx.result())
  let input = {}
  try { input = JSON.parse(event.arguments || '{}') } catch {}
  const item = list.find(entry => entry.id === input.item_id)
  let output
  if (event.name === 'finish') { customer.callDone = true; output = { ok: true }; setTimeout(() => call?.voice.close(), 9000) }
  else if (!item) output = { ok: false, error: 'Unknown item_id. Use an item_id from the agenda.', next: brief(open(state, list)[0] || null) }
  else if (event.name === 'request_photo') {
    customer.focus = item.id; customer.pendingPhoto = item.kind === 'photo' ? item.id : null
    output = item.kind === 'photo' ? { ok: true, note: 'The camera button is on the screen. Wait until the app tells you about the photo.' } : { ok: false, error: 'This item is a question, not a photo.' }
  } else if (event.name === 'skip_item') {
    if (!customer.skipped.includes(item.id) && !customer.answered.includes(item.id)) customer.skipped.push(item.id)
    output = { ok: true, next: brief(advance(ctx)), open: open(state, list).length }
  } else if (event.name === 'record_answer') {
    let values = (Array.isArray(input.values) ? input.values : []).map(String).filter(Boolean)
    if (item.options.length) values = item.options.filter(option => values.some(value => same(value, option)))
    if (item.kind !== 'question' || !values.length) output = { ok: false, error: item.options.length ? 'values must be exact option texts. Ask the homeowner again if unsure.' : 'An answer in the homeowner\'s words is required.', options: item.options }
    else {
      // The evidence is the homeowner's sentence. Its transcript may still be on the way: a placeholder holds its place.
      let segment = state.segments.findLastIndex?.((entry, index) => entry.speaker === 'Homeowner' && index > call.used) ?? -1
      if (segment < 0) {
        state.segments = [...state.segments, { timeSeconds: null, speaker: 'Homeowner', text: String(input.quote || values.join(', ')), reference: 'Customer self-check' }]
        segment = state.segments.length - 1
        customer.messages.push({ from: 'you', text: state.segments[segment].text, segment, pending: true })
      }
      call.used = segment
      state.extracted = { ...state.extracted, facts: [...state.extracted.facts.filter(fact => fact.id !== item.id), { id: item.id, values, segment, confidence: .85, basis: 'stated' }] }
      customer.skipped = customer.skipped.filter(id => id !== item.id)
      if (!customer.answered.includes(item.id)) customer.answered.push(item.id)
      output = { ok: true, next: brief(advance(ctx)), open: open(state, list).length }
    }
  } else output = { ok: false, error: 'Unknown tool.' }
  call.voice.send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: event.call_id, output: JSON.stringify(output) } })
  call.voice.send({ type: 'response.create' })
  ctx.save(); ctx.render()
}

let recognition
function listen(ctx) {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!Speech) return ctx.notify('This browser cannot listen. Please type your answer.')
  try { recognition?.abort() } catch {}
  recognition = new Speech()
  recognition.lang = 'en-US'; recognition.interimResults = false; recognition.maxAlternatives = 1
  recognition.onresult = event => { const heard = event.results[0]?.[0]?.transcript?.trim(); if (heard) reply(ctx, heard) }
  recognition.onerror = () => {}
  recognition.onend = () => { ctx.state().customer && (ctx.state().customer.listening = false); document.querySelector('.customer-mic')?.classList.remove('on') }
  ctx.state().customer.listening = true
  document.querySelector('.customer-mic')?.classList.add('on')
  recognition.start()
}

export function customerPage(ctx) {
  begin(ctx)
  const { icon, escape } = ctx
  const state = ctx.state()
  const customer = state.customer
  const list = agenda(ctx.result())
  const done = customer.answered.length + customer.skipped.length
  const bubble = message => '<div class="bubble ' + (message.from === 'you' ? 'you' : 'them') + '">' + (message.photo ? '<img src="' + escape(message.photo) + '" alt="Your photo">' : '') + '<p>' + escape(message.text) + '</p></div>'
  const focus = list.find(item => item.id === customer.focus)
  const chips = focus?.kind === 'question' && focus.options.length
    ? '<div class="customer-chips">' + focus.options.map(option => '<button type="button" class="btn outline" data-action="customer-chip" data-value="' + escape(option) + '">' + escape(option) + '</button>').join('') + '<button type="button" class="btn outline" data-action="customer-chip" data-value="I don’t know">I don’t know</button></div>' : ''
  const controls = customer.finished
    ? '<div class="customer-done">' + icon('circle-check') + '<div><b>Sent. Thank you!</b><p>Your installer has your answers and photos. ' + (customer.skipped.length ? customer.skipped.length + ' open point' + (customer.skipped.length === 1 ? '' : 's') + ' will be checked on site.' : 'Nothing is open.') + '</p></div></div>' + ctx.action('customer-open', 'Installer view: open the checklist', 'list-checks', 'outline')
    : !focus ? ctx.action('customer-finish', 'Send to my installer', 'send', 'primary customer-send')
      : customer.calling && !customer.pendingPhoto ? '<div class="customer-live">' + icon('audio-lines') + '<span>' + (customer.calling === 'live' ? 'On a call. Just talk, I am listening.' : 'Connecting the call…') + '</span></div>'
      : focus.kind === 'photo'
        ? '<div class="customer-photo"><label class="btn primary">' + icon('camera') + 'Take photo<input type="file" accept="image/*" capture="environment" id="customer-photo-input" hidden></label>' + ctx.action('customer-skip', 'Skip', 'skip-forward', 'outline') + '</div>'
        : chips + '<form id="customer-form" class="customer-input"><input name="message" autocomplete="off" placeholder="Type your answer" aria-label="Your answer">' +
          '<button type="button" class="btn outline customer-mic ' + (customer.listening ? 'on' : '') + '" data-action="customer-mic" aria-label="Speak your answer">' + icon('mic') + '</button><button class="btn primary" aria-label="Send">' + icon('send') + '</button></form>'
  return '<section class="customer"><header class="customer-head"><button type="button" class="btn outline customer-back" data-action="customer-back" aria-label="Pause and go back">' + icon('chevron-left') + '</button>' +
    '<div><b>' + escape(state.name) + '</b><small>Saved automatically</small></div>' +
    (customer.finished ? '' : customer.calling ? '<button type="button" class="btn outline customer-hangup" data-action="customer-hangup">' + icon('phone-off') + 'End call</button>'
      : ctx.realtime() ? '<button type="button" class="btn primary customer-call" data-action="customer-call">' + icon('phone') + 'Talk instead</button>'
        : '<button type="button" class="btn outline customer-voice ' + (customer.voice ? 'on' : '') + '" data-action="customer-voice">' + icon(customer.voice ? 'volume-2' : 'volume-x') + (customer.voice ? 'Voice on' : 'Voice off') + '</button>') + '</header>' +
    '<div class="customer-progress" role="progressbar" aria-valuemin="0" aria-valuemax="' + list.length + '" aria-valuenow="' + done + '"><i style="width:' + Math.round(100 * done / Math.max(1, list.length)) + '%"></i></div><small class="customer-count">' + done + ' of ' + list.length + ' done</small>' +
    '<div class="customer-chat" id="customer-chat">' + customer.messages.map(bubble).join('') + (customer.thinking ? '<div class="bubble them typing"><p>…</p></div>' : '') + '</div>' +
    '<div class="customer-controls">' + controls + '</div></section>'
}

/** Keeps the newest message in view after each render. */
export function customerShown() {
  const chat = document.querySelector('#customer-chat')
  if (chat) chat.scrollTop = chat.scrollHeight
  document.querySelector('#customer-form input')?.focus({ preventScroll: true })
}

export async function customerAction(kind, button, ctx) {
  const state = ctx.state()
  if (!kind.startsWith('customer-') || !state.customer) return false
  const customer = state.customer
  if (kind === 'customer-chip') await reply(ctx, button.dataset.value)
  if (kind === 'customer-mic') listen(ctx)
  if (kind === 'customer-call') await startCall(ctx)
  if (kind === 'customer-hangup') call?.voice.close()
  if (kind === 'customer-voice') {
    customer.voice = !customer.voice
    if (!customer.voice) { window.speechSynthesis?.cancel(); try { recognition?.abort() } catch {} }
    else { const last = [...customer.messages].reverse().find(message => message.from === 'copilot'); if (last) speak(ctx, last.text) }
    ctx.save(); ctx.render()
  }
  if (kind === 'customer-skip') {
    if (customer.focus) customer.skipped.push(customer.focus)
    customer.retried = false
    const next = advance(ctx)
    if (call && customer.calling === 'live') tellCall('The homeowner skipped this photo. ' + (next ? 'Continue with: ' + JSON.stringify(brief(next)) : 'Nothing is open any more: thank them, tell them to tap “Send to my installer”, and call finish.'))
    else say(ctx, 'No problem, your consultant will take care of it. ' + ask(next))
    ctx.save(); ctx.render()
  }
  if (kind === 'customer-finish') { customer.finished = true; state.done = true; window.speechSynthesis?.cancel(); call?.voice.close(); ctx.save(); ctx.render() }
  if (kind === 'customer-open') ctx.navigate('checklist')
  if (kind === 'customer-resume') { ctx.navigate('customer'); return true }
  if (kind === 'customer-back') { window.speechSynthesis?.cancel(); call?.voice.close(); ctx.save(); ctx.notify(customer.finished ? 'Your answers are with your installer.' : 'Paused. Your answers are saved, continue any time.'); ctx.navigate('home') }
  return true
}

export function customerSubmit(form, data, ctx) {
  if (form.id !== 'customer-form') return false
  const message = String(data.get('message') || '').trim()
  if (message) reply(ctx, message)
  return true
}

document.addEventListener('change', event => {
  if (event.target.id === 'customer-photo-input' && customerContext) photo(customerContext, event.target.files[0])
})
let customerContext
export const bindCustomer = ctx => { customerContext = ctx }
