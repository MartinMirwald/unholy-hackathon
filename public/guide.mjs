// The guided site visit for the consultant: one thing per screen.
// Intro (how it works) → 1 Talk → 2 Photos → 3 Review. Each step says what to do and has one main button.
// Nothing here is new machinery: the steps start the same recording, uploads, photo checks and checklist
// review as the record pages, in the order a visit actually happens.
import { visitQuestions } from './visit.mjs'
import { toYou } from './customer-agenda.mjs'
import { toCheckItems } from './home.mjs'

/** One plain sentence for a recording that has no transcript yet, the same in the guide and in the record. */
export const NOT_TRANSCRIBED = 'We could not turn this recording into text yet. You can upload a transcript or try again.'

const STEPS = ['Talk', 'Photos', 'Review']
// Steps fade in once when you arrive, not again on every redraw (a language switch, a timer tick).
let shown = ''

function progress(ctx, step) {
  return '<ol class="guide-dots" aria-label="Steps">' + STEPS.map((label, index) => '<li class="' + (index + 1 < step ? 'done' : index + 1 === step ? 'now' : '') + '"><button type="button" data-action="guide-go" data-step="' + (index + 1) + '"' + (index + 1 === step ? ' aria-current="step"' : '') + '><i>' + (index + 1 < step ? ctx.icon('check') : index + 1) + '</i>' + label + '</button></li>').join('') + '</ol>'
}

// Questions the conversation can answer and nobody has answered yet. Cheap: read from the current result.
const answerable = item => ['Radio', 'Checkbox', 'Freetext'].includes(item.type)
function stillToAsk(ctx) {
  const titles = new Set(ctx.result().items.filter(item => answerable(item) && item.status === 'missing').map(item => item.title))
  return titles.size
}

function intro(ctx, state) {
  const { icon, escape } = ctx
  const title = 'Visit with ' + state.name
  const line = (index, glyph, name, text) => '<li style="--i:' + index + '">' + icon(glyph) + '<div><b>' + name + '</b><small>' + text + '</small></div></li>'
  return '<div class="guide-intro"><span class="guide-mark" aria-hidden="true">' + icon('audio-lines') + '</span>' +
    // A short title types itself; a long one (it would wrap) simply fades in.
    '<h1><span class="' + (title.length <= 20 ? 'typed' : 'faded') + '" style="--n:' + title.length + '">' + escape(title) + '</span></h1>' +
    '<p class="guide-lead">3 short steps. Everything is saved as you go.</p>' +
    '<ol class="guide-plan">' +
    line(0, 'mic', 'Talk', 'Have the conversation as usual. The copilot listens and fills the checklist.') +
    line(1, 'camera', 'Photos', 'It shows which photos the planner needs and checks each one.') +
    line(2, 'list-checks', 'Review', 'Confirm the few answers it is not sure about.') + '</ol>' +
    ctx.action('guide-go', 'Let’s start', 'arrow-right', 'primary big guide-appear', 'data-step="1" style="--i:3"') + '</div>'
}

function languageSwitch(state) {
  const current = state.language === 'de' ? 'de' : 'en'
  return '<div class="guide-lang-row"><span id="guide-lang-label">Language of the conversation</span><div class="guide-lang segmented" role="group" aria-labelledby="guide-lang-label">' +
    [['en', 'English'], ['de', 'Deutsch']].map(([code, label]) => '<button type="button" data-action="guide-lang" data-lang="' + code + '" lang="' + code + '" aria-pressed="' + (current === code) + '"' + (current === code ? ' class="active"' : '') + '>' + label + '</button>').join('') + '</div></div>'
}

function talk(ctx, state) {
  const { icon } = ctx
  const latest = state.recordings?.[0]
  if (ctx.recording()) {
    const left = stillToAsk(ctx)
    return '<h1 class="sr-only">Recording</h1><div class="guide-rec">' +
      '<div class="guide-orb" aria-hidden="true"><i></i><i></i><span>' + icon('mic') + '</span></div>' +
      '<div class="guide-timer" data-timer>00:00</div>' +
      '<p class="guide-listen" role="status">Copilot is listening</p>' +
      (left ? '<p class="guide-left">Still to ask: ' + left + '</p>' : '') + '</div>' +
      ctx.action('stop', 'Stop recording', 'square', 'primary big')
  }
  if (ctx.busy()) return '<h1>One moment</h1><div class="guide-wait" role="status">' + icon('loader-circle') + '<span>' + ctx.escape(ctx.busy()) + '</span></div>'
  if (state.segments.length) {
    const found = ctx.result().items.filter(item => item.status === 'filled').length
    return '<h1>Conversation captured</h1><p class="guide-lead">' + state.segments.length + ' line' + (state.segments.length === 1 ? '' : 's') + '. The checklist is filling in.</p>' +
      '<div class="guide-ok">' + icon('circle-check') + '<span>' + found + ' answer' + (found === 1 ? '' : 's') + ' found so far</span></div>' +
      ctx.action('guide-go', 'Continue to photos', 'arrow-right', 'primary big', 'data-step="2"') +
      '<div class="guide-more">' + ctx.action('start-mic', 'Record more', 'mic', 'outline') + '</div>'
  }
  const option = (index, action, glyph, title, text) => '<button type="button" class="guide-option guide-appear" style="--i:' + index + '" data-action="' + action + '">' + icon(glyph) + '<span><b>' + title + '</b><small>' + text + '</small></span></button>'
  return '<h1>The conversation</h1><p class="guide-lead">How do you want to capture it?</p>' + languageSwitch(state) +
    '<div class="guide-options">' +
    option(0, 'start-mic', 'mic', 'Record now', 'Tell the customer first, then tap.') +
    option(1, 'import-audio', 'upload', 'Upload a recording', 'An audio file from your phone.') +
    option(2, 'upload-transcript', 'file-text', 'Upload a transcript', 'A text or JSON file.') + '</div>' +
    (latest && latest.status !== 'ready'
      ? '<p class="guide-note">' + icon('info') + NOT_TRANSCRIBED + '</p>' +
        ctx.action('guide-go', 'Continue to photos', 'arrow-right', 'primary big', 'data-step="2"')
      : '<button type="button" class="link guide-skip" data-action="guide-go" data-step="2">Skip for now</button>')
}

function photos(ctx, state) {
  const { icon, escape } = ctx
  const result = ctx.result()
  const guide = ctx.guide()
  const card = ([role, entry]) => {
    const slot = result.items.find(item => item.type === 'Image' && item.title === entry.field)
    const taken = state.photos.filter(image => image.role === role || slot?.evidence.some(source => source.url === image.url))
    const problem = taken.map(image => image.review?.status === 'retake' && ctx.photoReason(image)?.en).find(Boolean)
    const done = Boolean(slot?.values.length) || taken.length > 0
    return '<li class="guide-photo ' + (problem ? 'warn' : done ? 'done' : '') + '"><img src="/photo/' + entry.image + '" alt="Example: ' + escape(entry.title) + '" loading="lazy">' +
      '<div><b>' + escape(entry.title) + '</b><small>' + escape(problem ? problem + ' Please retake.' : done ? 'Done' : entry.hint.split('. ')[0] + '.') + '</small></div>' +
      '<button type="button" class="btn ' + (done && !problem ? 'outline' : 'primary') + '" data-action="photo" data-role="' + role + '" data-slot="' + escape(slot?.id || '') + '" aria-label="' + (problem ? 'Retake' : done ? 'Take another' : 'Take') + ' photo: ' + escape(entry.title) + '">' + icon(problem ? 'camera' : done ? 'check' : 'camera') + '<span>' + (problem ? 'Retake' : done ? 'Again' : 'Take') + '</span></button></li>'
  }
  const count = Object.entries(guide).filter(([role, entry]) => state.photos.some(image => image.role === role) || result.items.find(item => item.type === 'Image' && item.title === entry.field)?.values.length).length
  return '<h1>The photos</h1><p class="guide-lead">' + count + ' of ' + Object.keys(guide).length + ' needed photos done. The small picture shows what a good one looks like.</p>' +
    (ctx.busy() ? '<div class="guide-wait" role="status">' + icon('loader-circle') + '<span>' + escape(ctx.busy()) + '</span></div>' : '') +
    '<ul class="guide-photos">' + Object.entries(guide).map(card).join('') + '</ul>' +
    ctx.action('guide-go', 'Continue to review', 'arrow-right', 'primary big', 'data-step="3"') +
    '<div class="guide-more">' + ctx.action('import-photos', 'Add photos from the gallery', 'images', 'outline') + '</div>'
}

// A checklist title as a short topic for a sentence: "Desired system size in kWp" -> "the desired system size".
const topic = title => {
  const plain = String(title).replace(/\?$/, '').replace(/\s+in (kwp|kwh|m|cm|°)$/i, '').replace(/^(photos? of|photo of)\s+/i, '').trim()
  return /^(does|do|is|are|has|have|how|what|when|where|which|who|can|should|would)\b/i.test(plain) ? null : 'the ' + plain.charAt(0).toLowerCase() + plain.slice(1)
}
// A question to the customer, as you would say it at the door.
const askLine = title => {
  const question = toYou(title, 'en')
  if (question !== title) return 'Ask: “' + question.replace(/\?*$/, '?') + '”'
  return topic(title) ? 'Ask the customer about ' + topic(title) + '.' : 'Ask the customer: “' + title.replace(/\?*$/, '?') + '”'
}

/** What the copilot thinks was missed or unclear, as short sentences, most important first. */
export function worthAsking(ctx, state) {
  const result = ctx.result()
  const items = result.items.filter(item => item.type !== 'Signature')
  const seen = new Set()
  const once = title => !seen.has(title) && seen.add(title)
  const list = []
  for (const item of items) if (item.status === 'conflict' && once(item.title)) list.push(['triangle-alert', 'Two sources disagree on ' + (topic(item.title) || '“' + item.title + '”') + '. Settle it with the customer.', 'warn'])
  for (const item of items) if (item.status === 'needs human' && once(item.title)) list.push(['circle-help', /photo quality/i.test(item.title) ? 'Check that the photos are sharp and readable.' : 'Check the answer for ' + (topic(item.title) || '“' + item.title + '”') + '.', 'warn'])
  const questions = visitQuestions(result, { photos: state.photos, segments: state.segments, language: 'en', asked: new Set() })
  for (const question of questions) if (once(question.field)) list.push(['message-circle-question', 'Ask: “' + question.text + '”', ''])
  // Photos have their own step; here only what the conversation can still settle.
  for (const action of result.actions) if (action.when === 'now' && !action.role && !action.photoId && !questions.some(question => question.id === action.id) && once(action.title.en)) list.push([action.icon || 'circle-alert', action.title.en.replace(/\.?$/, '.'), ''])
  for (const item of items) if (answerable(item) && item.status === 'missing' && once(item.title)) list.push(['message-circle-question', askLine(item.title), ''])
  return list
}

function review(ctx, state) {
  const { icon, escape } = ctx
  const result = ctx.result()
  const items = result.items.filter(item => item.type !== 'Signature')
  const filled = items.filter(item => item.status === 'filled').length
  // Counted like everywhere else: a question asked in two blocks is one decision.
  const need = toCheckItems(result)
  const open = new Set(items.filter(item => item.status === 'missing').map(item => item.title)).size
  const ask = worthAsking(ctx, state)
  const stat = (value, label, tone) => '<div class="guide-stat ' + tone + '"><b>' + value + '</b><small>' + label + '</small></div>'
  return '<h1>Review</h1><p class="guide-lead">' + (need.length ? need.length + ' answer' + (need.length === 1 ? '' : 's') + ' to check before you leave.' : open ? 'No conflicts. Some questions are still open, see below.' : 'Everything is answered.') + '</p>' +
    '<div class="guide-stats">' + stat(filled, 'answered', 'good') + stat(need.length, 'to check', need.length ? 'warn' : '') + stat(open, 'still open', '') + '</div>' +
    (ask.length ? '<h2>Worth asking before you leave</h2><ul class="guide-list guide-ask">' + ask.slice(0, 5).map(([glyph, text, tone]) => '<li class="' + tone + '">' + icon(glyph) + '<span>' + escape(text) + '</span></li>').join('') +
      (ask.length > 5 ? '<li class="more"><a href="#checklist">and ' + (ask.length - 5) + ' more in the checklist</a></li>' : '') + '</ul>' : '') +
    '<div class="guide-end">' + (need.length ? ctx.action('guide-review', 'Check ' + (need.length === 1 ? 'this answer' : 'these ' + need.length), 'list-checks', 'primary big') : '') +
    ctx.action('guide-finish', 'Finish visit', 'check', (need.length ? 'outline' : 'primary') + ' big') + '</div>'
}

export function guidePage(ctx) {
  const state = ctx.state()
  const step = Math.max(0, Math.min(3, state.guideStep || 0))
  const screen = state.id + ':' + step + ':' + ctx.recording() + ':' + state.segments.length
  const enter = screen !== shown
  shown = screen
  return '<section class="guide' + (enter ? ' enter' : '') + '"><div class="guide-top"><a class="back" href="#visit">' + ctx.icon('chevron-left') + 'Back</a>' + (step ? progress(ctx, step) : '') + '</div>' +
    '<div class="guide-body step-' + step + '">' + [intro, talk, photos, review][step](ctx, state) + '</div></section>'
}

export async function guideAction(kind, button, ctx) {
  const state = ctx.state()
  // Each step has its own address (#guide/2), so the browser's Back button goes to the previous step.
  if (kind === 'guide-go') { state.guideStep = Math.max(0, Math.min(3, Number(button.dataset.step) || 0)); ctx.save(); ctx.navigate('guide/' + state.guideStep); return true }
  if (kind === 'guide-lang') { state.language = button.dataset.lang === 'de' ? 'de' : 'en'; ctx.save(); ctx.render(); return true }
  if (kind === 'guide-review') { ctx.setFilter('review'); ctx.navigate('checklist'); return true }
  if (kind === 'guide-finish') { state.done = true; if (await ctx.save()) ctx.flash('Visit finished and saved.'); ctx.navigate('visit'); return true }
  if (kind === 'guide-open') { ctx.navigate('guide'); return true }
  return false
}

/** At the top of a record's overview: the one way back into an unfinished visit or check-in. */
export function continueCard(ctx) {
  const state = ctx.state()
  if (ctx.embedded || state.sample || state.caseId) return ''
  const { icon } = ctx
  if (state.mode === 'customer') {
    if (state.customer?.finished) return ''
    return '<div class="continue-card">' + icon('message-circle') + '<span><b>Check-in paused</b><small>It continues where the customer stopped.</small></span>' + ctx.action('customer-resume', 'Continue check-in', 'arrow-right', 'primary') + '</div>'
  }
  if (state.done) return ''
  const step = state.guideStep || 0
  return '<div class="continue-card">' + icon('route') + '<span><b>Visit not finished</b><small>' + (step ? 'At step ' + step + ' of 3: ' + STEPS[step - 1] : 'Not started yet') + '</small></span>' + ctx.action('guide-open', 'Continue visit', 'arrow-right', 'primary') + '</div>'
}
