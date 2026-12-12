// The guided site visit for the consultant: one thing per screen.
// Intro (how it works) → 1 Talk → 2 Photos → 3 Review. Each step says what to do and has one main button.
// Nothing here is new machinery: the steps start the same recording, uploads, photo checks and checklist
// review as the record pages, in the order a visit actually happens.
import { visitQuestions } from './visit.mjs'
import { toYou } from './customer-agenda.mjs'
import { counts, toCheckItems } from './home.mjs'
import { fieldTitle, getLanguage, t } from './i18n.mjs'
import { uncheckedPhoto } from './photo-review.mjs'

/** One plain sentence for a recording that has no transcript yet, the same in the guide and in the record.
 *  Stored in English on the recording; shown through t('rec.notTranscribed'). */
export const NOT_TRANSCRIBED = 'We could not turn this recording into text yet. You can upload a transcript or try again.'

const STEPS = ['g.step1', 'g.step2', 'g.step3']
// Steps fade in once when you arrive, not again on every redraw (a language switch, a timer tick).
let shown = ''

function progress(ctx, step) {
  return '<ol class="guide-dots" aria-label="' + t('g.steps') + '">' + STEPS.map(key => t(key)).map((label, index) => '<li class="' + (index + 1 < step ? 'done' : index + 1 === step ? 'now' : '') + '"><button type="button" data-action="guide-go" data-step="' + (index + 1) + '"' + (index + 1 === step ? ' aria-current="step"' : '') + '><i>' + (index + 1 < step ? ctx.icon('check') : index + 1) + '</i>' + label + '</button></li>').join('') + '</ol>'
}

// Questions the conversation can answer and nobody has answered yet. Cheap: read from the current result.
const answerable = item => ['Radio', 'Checkbox', 'Freetext'].includes(item.type)
function stillToAsk(ctx) {
  const titles = new Set(ctx.result().items.filter(item => answerable(item) && item.status === 'missing').map(item => item.title))
  return titles.size
}

function intro(ctx, state) {
  const { icon, escape } = ctx
  const title = t('g.visitWith', { name: state.name })
  const line = (index, glyph, name, text) => '<li style="--i:' + index + '">' + icon(glyph) + '<div><b>' + name + '</b><small>' + text + '</small></div></li>'
  return '<div class="guide-intro"><span class="guide-mark" aria-hidden="true">' + icon('audio-lines') + '</span>' +
    // A short title types itself; a long one (it would wrap) simply fades in.
    '<h1><span class="' + (title.length <= 20 ? 'typed' : 'faded') + '" style="--n:' + title.length + '">' + escape(title) + '</span></h1>' +
    '<p class="guide-lead">' + t('g.lead') + '</p>' +
    '<ol class="guide-plan">' +
    line(0, 'mic', t('g.step1'), t('g.talkText')) +
    line(1, 'camera', t('g.step2'), t('g.photosText')) +
    line(2, 'list-checks', t('g.step3'), t('g.reviewText')) + '</ol>' +
    ctx.action('guide-go', t('g.start'), 'arrow-right', 'primary big guide-appear', 'data-step="1" style="--i:3"') + '</div>'
}

function talk(ctx, state) {
  const { icon } = ctx
  const latest = state.recordings?.[0]
  if (ctx.recording()) {
    const left = stillToAsk(ctx)
    return '<h1 class="sr-only">' + t('g.recording') + '</h1><div class="guide-rec">' +
      '<div class="guide-orb" aria-hidden="true"><i></i><i></i><span>' + icon('mic') + '</span></div>' +
      '<div class="guide-timer" data-timer>00:00</div>' +
      '<p class="guide-listen" role="status">' + t('g.listening') + '</p>' +
      (left ? '<p class="guide-left">' + t('g.stillToAsk', { n: left }) + '</p>' : '') + '</div>' +
      ctx.action('stop', t('rec.stop'), 'square', 'primary big')
  }
  if (ctx.busy()) return '<h1>' + t('g.oneMoment') + '</h1><div class="guide-wait" role="status">' + icon('loader-circle') + '<span>' + ctx.escape(ctx.busy()) + '</span></div>'
  if (state.segments.length) {
    const found = ctx.result().items.filter(item => item.status === 'filled').length
    return '<h1>' + t('g.captured') + '</h1><p class="guide-lead">' + t('g.lines', { n: state.segments.length }) + '</p>' +
      '<div class="guide-ok">' + icon('circle-check') + '<span>' + t('g.found', { n: found }) + '</span></div>' +
      ctx.action('guide-go', t('g.toPhotos'), 'arrow-right', 'primary big', 'data-step="2"') +
      '<div class="guide-more">' + ctx.action('start-mic', t('g.recordMore'), 'mic', 'outline') + '</div>'
  }
  const option = (index, action, glyph, title, text) => '<button type="button" class="guide-option guide-appear" style="--i:' + index + '" data-action="' + action + '">' + icon(glyph) + '<span><b>' + title + '</b><small>' + text + '</small></span></button>'
  return '<h1>' + t('g.convTitle') + '</h1><p class="guide-lead">' + t('g.how') + '</p>' +
    '<div class="guide-options">' +
    option(0, 'start-mic', 'mic', t('g.recordNow'), t('g.recordNowSub')) +
    option(1, 'import-audio', 'upload', t('g.uploadRec'), t('g.uploadRecSub')) +
    option(2, 'upload-transcript', 'file-text', t('g.uploadTr'), t('g.uploadTrSub')) + '</div>' +
    (latest && latest.status !== 'ready'
      ? '<p class="guide-note">' + icon('info') + t('rec.notTranscribed') + '</p>' +
        ctx.action('guide-go', t('g.toPhotos'), 'arrow-right', 'primary big', 'data-step="2"')
      : '<button type="button" class="link guide-skip" data-action="guide-go" data-step="2">' + t('g.skip') + '</button>')
}

function photos(ctx, state) {
  const { icon, escape } = ctx
  const result = ctx.result()
  const guide = ctx.guide()
  // A photo counts for a subject once accepted; a refused one says why and offers to take it again.
  const forRole = (image, role) => (image.verdict && !image.movedBy ? image.verdict.slotRole : image.role) === role
  const card = ([role, entry]) => {
    const slot = result.items.find(item => item.type === 'Image' && item.title === entry.field)
    // A photo nothing checked (offline, no label, slot chosen by the person) is in its slot but not done: a person confirms it.
    const waiting = state.photos.filter(image => uncheckedPhoto(image) && (forRole(image, role) || slot?.evidence.some(source => source.url === image.url)))
    const taken = state.photos.filter(image => image.status !== 'rejected' && image.status !== 'pending' && !waiting.includes(image) && (forRole(image, role) || slot?.evidence.some(source => source.url === image.url)))
    const done = (Boolean(slot?.values.length) && !waiting.length) || taken.length > 0
    const unchecked = !done && waiting.length > 0
    const refused = !done && state.photos.find(image => image.status === 'rejected' && forRole(image, role))
    const lang = getLanguage()
    const legacy = !refused && taken.map(image => image.review?.status === 'retake' && (ctx.photoReason(image)?.[lang] || ctx.photoReason(image)?.en)).find(Boolean)
    const problem = refused ? t('g.needsNew', { reason: refused.verdict.message[lang] || refused.verdict.message.en }) : legacy ? legacy + t('g.retakeHint') : ''
    const button = refused
      ? '<button type="button" class="btn primary" data-action="photo-retake" data-id="' + escape(refused.id) + '" aria-label="' + escape(t('g.takeAgainAria', { title: entry.title })) + '">' + icon('camera') + '<span>' + t('ph.takeAgain') + '</span></button>'
      : '<button type="button" class="btn ' + (done && !problem ? 'outline' : 'primary') + '" data-action="photo" data-role="' + role + '" data-slot="' + escape(slot?.id || '') + '" aria-label="' + escape(t(problem ? 'g.retakeAria' : done ? 'g.againAria' : 'g.takeAria', { title: entry.title })) + '">' + icon(problem ? 'camera' : done ? 'check' : 'camera') + '<span>' + t(problem ? 'g.retake' : done ? 'g.again' : 'g.take') + '</span></button>'
    return '<li class="guide-photo ' + (problem || unchecked ? 'warn' : done ? 'done' : '') + '"><img src="/photo/' + entry.image + '" alt="' + escape(t('g.example', { title: entry.title })) + '" loading="lazy">' +
      '<div><b>' + escape(entry.title) + '</b><small>' + escape(problem || (done ? t('g.done') : unchecked ? t('g.notChecked') : entry.hint.split('. ')[0] + '.')) + '</small></div>' + button + '</li>'
  }
  const count = Object.entries(guide).filter(([role, entry]) => state.photos.some(image => image.status !== 'rejected' && image.status !== 'pending' && !uncheckedPhoto(image) && forRole(image, role)) || (result.items.find(item => item.type === 'Image' && item.title === entry.field)?.values.length && !state.photos.some(image => uncheckedPhoto(image) && forRole(image, role)))).length
  // Any photo, in any order: the app finds its slot, shows where it went, and the person can move it.
  const latest = ctx.lastPhoto?.()
  return '<h1>' + t('g.photosTitle') + '</h1><p class="guide-lead">' + t('g.photosLead', { n: count, total: Object.keys(guide).length }) + '</p>' +
    '<div class="guide-free">' + ctx.action('photo', t('photo.take'), 'camera', 'primary', 'aria-describedby="guide-free-note"') + ctx.action('import-photos', t('g.chooseGallery'), 'images', 'outline', 'aria-describedby="guide-free-note"') +
    '<small id="guide-free-note">' + t('g.anyOrder') + '</small></div>' +
    (ctx.busy() ? '<div class="guide-wait" role="status">' + icon('loader-circle') + '<span>' + escape(ctx.busy()) + '</span></div>' : '') +
    (latest && ctx.photoVerdictCard ? '<div class="guide-verdict" aria-label="' + t('g.lastPhoto') + '">' + ctx.photoVerdictCard(latest) + '</div>' : '') +
    '<ul class="guide-photos">' + Object.entries(guide).map(card).join('') + '</ul>' +
    ctx.action('guide-go', t('g.toReview'), 'arrow-right', 'primary big', 'data-step="3"')
}

// A checklist title as a short topic for a sentence: "Desired system size in kWp" -> "the desired system size".
const topic = title => {
  const plain = String(title).replace(/\?$/, '').replace(/\s+in (kwp|kwh|m|cm|°)$/i, '').replace(/^(photos? of|photo of)\s+/i, '').trim()
  return /^(does|do|is|are|has|have|how|what|when|where|which|who|can|should|would)\b/i.test(plain) ? null : 'the ' + plain.charAt(0).toLowerCase() + plain.slice(1)
}
// In German a field is named by its title in quotes: Sie-form sentences around it stay correct.
const topicOf = item => getLanguage() === 'de' ? '„' + fieldTitle(item) + '“' : topic(item.title) || '“' + item.title + '”'
// A question to the customer, as you would say it at the door.
const askLine = item => {
  const title = item.title
  if (getLanguage() === 'de') {
    const question = toYou(title, 'de')
    return question !== toYou(title, 'en') ? t('g.ask', { q: question.replace(/\?*$/, '?') }) : t('g.askAbout', { topic: topicOf(item) })
  }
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
  const lang = getLanguage()
  for (const item of items) if (item.status === 'conflict' && once(item.title)) list.push(['triangle-alert', t('g.disagree', { topic: topicOf(item) }), 'warn'])
  for (const item of items) if (item.status === 'needs human' && once(item.title)) list.push(['circle-help', /photo quality/i.test(item.title) ? t('g.sharp') : t('g.checkAnswer', { topic: topicOf(item) }), 'warn'])
  const questions = visitQuestions(result, { photos: state.photos, segments: state.segments, language: lang, asked: new Set() })
  for (const question of questions) if (once(question.field)) list.push(['message-circle-question', t('g.ask', { q: question.text }), ''])
  // Photos have their own step; here only what the conversation can still settle.
  for (const action of result.actions) if (action.when === 'now' && !action.role && !action.photoId && !questions.some(question => question.id === action.id) && once(action.title.en)) list.push([action.icon || 'circle-alert', (action.title[lang] || action.title.en).replace(/\.?$/, '.'), ''])
  for (const item of items) if (answerable(item) && item.status === 'missing' && once(item.title)) list.push(['message-circle-question', askLine(item), ''])
  return list
}

// Before finishing: photos still waiting for a person (pending or rejected), and photos nothing checked. One line each, to the Photos page.
function photoLines(ctx) {
  const decide = ctx.photoDecisions?.() || 0, unchecked = ctx.photosUnchecked?.() || 0
  const line = text => '<p class="guide-photo-line">' + ctx.icon('images') + '<a href="#photos">' + text + '</a></p>'
  return (decide ? line(t('g.photosDecide', { n: decide })) : '') + (unchecked ? line(t('g.photosUnchecked', { n: unchecked })) : '')
}

function review(ctx, state) {
  const { icon, escape } = ctx
  const result = ctx.result()
  // Counted like everywhere else (home.mjs counts): fields, as the Checklist lists them.
  const { filled, open } = counts(result)
  const need = toCheckItems(result)
  const ask = worthAsking(ctx, state)
  const stat = (value, label, tone) => '<div class="guide-stat ' + tone + '"><b>' + value + '</b><small>' + label + '</small></div>'
  return '<h1>' + t('g.reviewTitle') + '</h1><p class="guide-lead">' + (need.length ? t('g.needCheck', { n: need.length }) : open ? t('g.noConflicts') : t('g.allAnswered')) + '</p>' +
    '<div class="guide-stats">' + stat(filled, t('g.answered'), 'good') + stat(need.length, t('g.toCheck'), need.length ? 'warn' : '') + stat(open, t('g.stillOpen'), '') + '</div>' +
    (ask.length ? '<h2>' + t('g.worth') + '</h2><ul class="guide-list guide-ask">' + ask.slice(0, 5).map(([glyph, text, tone]) => '<li class="' + tone + '">' + icon(glyph) + '<span>' + escape(text) + '</span></li>').join('') +
      (ask.length > 5 ? '<li class="more"><a href="#checklist">' + t('g.more', { n: ask.length - 5 }) + '</a></li>' : '') + '</ul>' : '') +
    photoLines(ctx) +
    '<div class="guide-end">' + (need.length ? ctx.action('guide-review', need.length === 1 ? t('g.checkOne') : t('g.checkN', { n: need.length }), 'list-checks', 'primary big') : '') +
    ctx.action('guide-finish', t('g.finish'), 'check', (need.length ? 'outline' : 'primary') + ' big') + '</div>'
}

export function guidePage(ctx) {
  const state = ctx.state()
  const step = Math.max(0, Math.min(3, state.guideStep || 0))
  const screen = state.id + ':' + step + ':' + ctx.recording() + ':' + state.segments.length
  const enter = screen !== shown
  shown = screen
  return '<section class="guide' + (enter ? ' enter' : '') + '"><div class="guide-top"><a class="back" href="#visit">' + ctx.icon('chevron-left') + t('g.back') + '</a>' + (step ? progress(ctx, step) : '') + '</div>' +
    '<div class="guide-body step-' + step + '">' + [intro, talk, photos, review][step](ctx, state) + '</div></section>'
}

export function guideAction(kind, button, ctx) {
  const state = ctx.state()
  // Each step has its own address (#guide/2), so the browser's Back button goes to the previous step.
  if (kind === 'guide-go') { state.guideStep = Math.max(0, Math.min(3, Number(button.dataset.step) || 0)); ctx.save(); ctx.navigate('guide/' + state.guideStep); return true }
  if (kind === 'guide-review') { ctx.setFilter('review'); ctx.navigate('checklist'); return true }
  if (kind === 'guide-finish') { state.done = true; ctx.save(); ctx.flash(t('g.finished')); ctx.navigate('visit'); return true }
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
    return '<div class="continue-card">' + icon('message-circle') + '<span><b>' + t('continue.checkinPaused') + '</b><small>' + t('continue.checkinSub') + '</small></span>' + ctx.action('customer-resume', t('continue.checkinBtn'), 'arrow-right', 'primary') + '</div>'
  }
  if (state.done) return ''
  const step = state.guideStep || 0
  return '<div class="continue-card">' + icon('route') + '<span><b>' + t('continue.visitTitle') + '</b><small>' + (step ? t('continue.atStep', { n: step, name: t(STEPS[step - 1]) }) : t('continue.notStarted')) + '</small></span>' + ctx.action('guide-open', t('continue.visitBtn'), 'arrow-right', 'primary') + '</div>'
}
