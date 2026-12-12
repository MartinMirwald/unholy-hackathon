// The guided site visit for the consultant: one thing per screen.
// Intro (how it works) → 1 Talk → 2 Photos → 3 Review. Each step says what to do and has one main button.
// Nothing here is new machinery: the steps start the same recording, uploads, photo checks and checklist
// review as the record pages, in the order a visit actually happens.
import { visitQuestions } from './visit.mjs'
import { toYou } from './customer-agenda.mjs'
import { counts, toCheckItems } from './home.mjs'
import { fieldTitle, getLanguage, t } from './i18n.mjs'
import { uncheckedPhoto } from './photo-review.mjs'
import { cameraSupported, neededList, openCamera } from './camera.mjs'
import { finishReady, finishRows, gateBox, gateSentence, replaying, talkAction, talkReady, talkStep } from './talk.mjs'

/** One plain sentence for a recording that has no transcript yet, the same in the guide and in the record.
 *  Stored in English on the recording; shown through t('rec.notTranscribed'). */
export const NOT_TRANSCRIBED = 'We could not turn this recording into text yet. You can upload a transcript or try again.'

const STEPS = ['g.step1', 'g.step2', 'g.step3']
// Steps fade in once when you arrive, not again on every redraw (a language switch, a timer tick).
let shown = ''

function progress(ctx, step) {
  return '<ol class="guide-dots" aria-label="' + t('g.steps') + '">' + STEPS.map(key => t(key)).map((label, index) => '<li class="' + (index + 1 < step ? 'done' : index + 1 === step ? 'now' : '') + '"><button type="button" data-action="guide-go" data-step="' + (index + 1) + '"' + (index + 1 === step ? ' aria-current="step"' : '') + '><i>' + (index + 1 < step ? ctx.icon('check') : index + 1) + '</i>' + label + '</button></li>').join('') + '</ol>'
}

function intro(ctx, state) {
  const { icon, escape } = ctx
  const title = t('g.visitWith', { name: state.name })
  const line = (index, glyph, name, text) => '<li style="--i:' + index + '">' + icon(glyph) + '<div><b>' + name + '</b><small>' + text + '</small></div></li>'
  return '<div class="guide-intro"><div class="guide-hero"><span class="guide-mark" aria-hidden="true">' + icon('audio-lines') + '</span>' +
    // A short title types itself; a long one (it would wrap) simply fades in.
    '<h1><span class="' + (title.length <= 20 ? 'typed' : 'faded') + '" style="--n:' + title.length + '">' + escape(title) + '</span></h1>' +
    '<p class="guide-lead">' + t('g.lead') + '</p>' +
    '<ol class="guide-plan">' +
    line(0, 'mic', t('g.step1'), t('g.talkText')) +
    line(1, 'camera', t('g.step2'), t('g.photosText')) +
    line(2, 'list-checks', t('g.step3'), t('g.reviewText')) + '</ol></div><div class="guide-sheet">' +
    ctx.action('guide-go', t('g.start'), 'arrow-right', 'primary big guide-appear', 'data-step="1" style="--i:3"') + '</div></div>'
}

// Talk: record, upload a recording, upload a transcript, notes or the sample replay; then what was missed (talk.mjs).
// There is no skip: Photos opens once the conversation is captured and every tier 1 question is settled.
function talk(ctx) {
  return talkStep(ctx)
}

// Each needed photo with its status, in guide order: the rows under the capture button and the camera's subjects.
function photoRows(ctx, state) {
  const result = ctx.result()
  const guide = ctx.guide()
  const lang = getLanguage()
  // A photo counts for a subject once accepted; a refused one says why.
  const forRole = (image, role) => (image.verdict && !image.movedBy ? image.verdict.slotRole : image.role) === role
  return Object.entries(guide).map(([role, entry]) => {
    const slot = result.items.find(item => item.type === 'Image' && item.title === entry.field)
    // A photo nothing checked (offline, no label, slot chosen by the person) is in its slot but not done: a person confirms it.
    const waiting = state.photos.filter(image => uncheckedPhoto(image) && (forRole(image, role) || slot?.evidence.some(source => source.url === image.url)))
    const taken = state.photos.filter(image => image.status !== 'rejected' && image.status !== 'pending' && !waiting.includes(image) && (forRole(image, role) || slot?.evidence.some(source => source.url === image.url)))
    const done = (Boolean(slot?.values.length) && !waiting.length) || taken.length > 0
    const unchecked = !done && waiting.length > 0
    const refused = !done && state.photos.find(image => image.status === 'rejected' && forRole(image, role))
    const legacy = !refused && taken.map(image => image.review?.status === 'retake' && (ctx.photoReason(image)?.[lang] || ctx.photoReason(image)?.en)).find(Boolean)
    const problem = refused ? t('g.needsNew', { reason: refused.verdict.message[lang] || refused.verdict.message.en }) : legacy ? legacy + t('g.retakeHint') : ''
    return { role, entry, slot, done: done && !problem, problem, unchecked }
  })
}

function photos(ctx, state) {
  const { icon, escape } = ctx
  const rows = photoRows(ctx, state)
  const count = rows.filter(row => row.done).length
  const next = rows.find(row => !row.done)
  // One capture button: the camera starts at the first photo still needed, and every photo goes through the same
  // check, which names what it shows and where it went. Rows are status only; a tap shows the example.
  const latest = ctx.lastPhoto?.()
  const list = neededList(rows.map(row => ({
    title: row.entry.title, image: row.entry.image, aria: t('need.show', { title: row.entry.title }),
    state: row.problem || row.unchecked ? 'warn' : row.done ? 'done' : row === next ? 'now' : 'open',
    note: row.problem || (row.done ? t('g.done') : row.unchecked ? t('g.notChecked') : t('cam.line.' + row.role)),
    // Each row opens its example; the example's own button then opens the camera at that subject.
    attrs: 'data-action="guide" data-role="' + row.role + '"',
  })), { icon, escape, label: t('need.label'), itemClass: 'guide-photo' })
  return '<h1>' + t('g.photosTitle') + '</h1><p class="guide-lead">' + t('g.photosLead', { n: count, total: rows.length }) + '</p>' +
    '<div class="guide-capture">' + ctx.action('photo', t('photo.take'), 'camera', 'primary big', 'data-camera aria-describedby="guide-next"') +
    '<small id="guide-next">' + escape(next ? t('cam.nextChip', { title: next.entry.title }) : t('g.allDone')) + '</small>' +
    '<button type="button" class="link guide-gallery" data-action="import-photos">' + icon('images') + t('g.chooseGallery') + '</button></div>' +
    (ctx.busy() ? '<div class="guide-wait" role="status">' + icon('loader-circle') + '<span>' + escape(ctx.busy()) + '</span></div>' : '') +
    (latest && ctx.photoVerdictCard ? '<div class="guide-verdict" aria-label="' + t('g.lastPhoto') + '">' + ctx.photoVerdictCard(latest) + '</div>' : '') +
    list +
    ctx.action('guide-go', t('g.toReview'), 'arrow-right', 'primary big', 'data-step="3"')
}

// The camera for the consultant: every guide subject, starting at `role` or the first one still needed.
function openGuideCamera(ctx, role = '', replace = '') {
  let first = replace
  // One camera, no subject labels: the person takes the picture and the app works out what it shows and where it goes
  // (or says it is the wrong thing, or too dark, tilted, blurred). "Take again" on a refused photo keeps its subject.
  const rows = () => photoRows(ctx, ctx.state())
  const free = !role
  openCamera({
    icon: ctx.icon, switchable: !free, start: role,
    subjects: () => free ? [{ id: 'any', role: 'other', title: t('cam.freeTitle'), line: t('cam.freeLine'), done: false }]
      : rows().map(row => ({ id: row.role, role: row.role, title: row.entry.title, line: t('cam.line.' + row.role), done: row.done })),
    count: free ? () => ({ done: rows().filter(row => row.done).length, total: rows().length }) : undefined,
    pick: free ? () => rows().every(row => row.done) ? null : 'any' : undefined,
    nextText: free ? () => t('cam.freeNext', { n: rows().filter(row => !row.done).length }) : undefined,
    onPhoto: async (file, subject) => {
      // "Take again" on a poor photo of the right subject: the first new photo replaces it.
      ctx.replaceNext?.(first); first = ''
      const verdict = await ctx.addPhoto(file, free ? '' : subject.role, '')
      if (!verdict) return null
      const lang = getLanguage()
      const message = verdict.message?.[lang] || verdict.message?.en || ''
      const advance = verdict.status === 'accepted'
      return { advance, message, tone: advance && verdict.action === 'accept' && verdict.checked !== false ? 'good' : advance ? 'warn' : 'bad' }
    },
    onFallback: subject => ctx.chooseFile?.(subject?.role || '', '', false, first),
    onClose: () => ctx.render(),
  })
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

const answerable = item => ['Radio', 'Checkbox', 'Freetext'].includes(item.type)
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

// The flags a planner must know (old meter cabinet with its quoted cost, possible asbestos roof, conflicts), high first.
// They are the reason the visit matters, so Review shows them at the top, not only the Overview after Finish.
function plannerFlags(ctx) {
  const { icon, escape } = ctx
  const lang = getLanguage()
  const flags = ctx.result().actions.filter(action => action.when === 'planner')
    .map((action, index) => ({ action, index })).sort((a, b) => (b.action.level === 'high') - (a.action.level === 'high') || a.index - b.index).map(entry => entry.action)
  if (!flags.length) return ''
  const price = cost => new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(cost)
  const row = action => '<li class="guide-flag' + (action.level === 'high' ? ' high' : '') + '">' + icon(action.icon || 'triangle-alert') + '<div><b>' + escape(action.title[lang] || action.title.en) +
    (action.cost ? ' <span class="pill amber">' + escape(t('tag.quoted', { price: price(action.cost) })) + '</span>' : '') + '</b><small>' + escape(action.description[lang] || action.description.en) + '</small></div></li>'
  return '<section class="guide-flags" aria-labelledby="guide-flags-title"><h2 id="guide-flags-title">' + t('g.flags') + '</h2><p class="muted">' + t('g.flagsLead') + '</p><ul class="guide-list">' +
    flags.slice(0, 4).map(row).join('') + (flags.length > 4 ? '<li class="more"><a href="#visit">' + t('g.flagsMore', { n: flags.length - 4 }) + '</a></li>' : '') + '</ul></section>'
}

function review(ctx, state) {
  const { icon, escape } = ctx
  const result = ctx.result()
  // Counted like everywhere else (home.mjs counts): fields, as the Checklist lists them.
  const { filled, open } = counts(result)
  const need = toCheckItems(result)
  const ask = worthAsking(ctx, state)
  const gate = finishReady(ctx)
  const stat = (value, label, tone) => '<div class="guide-stat ' + tone + '"><b>' + value + '</b><small>' + label + '</small></div>'
  return '<h1>' + t('g.reviewTitle') + '</h1><p class="guide-lead">' + (need.length ? t('g.needCheck', { n: need.length }) : open ? t('g.noConflicts') : t('g.allAnswered')) + '</p>' +
    '<div class="guide-stats">' + stat(filled, t('g.answered'), 'good') + stat(need.length, t('g.toCheck'), need.length ? 'warn' : '') + stat(open, t('g.stillOpen'), '') + '</div>' +
    plannerFlags(ctx) +
    (ask.length ? '<h2>' + t('g.worth') + '</h2><ul class="guide-list guide-ask">' + ask.slice(0, 5).map(([glyph, text, tone]) => '<li class="' + tone + '">' + icon(glyph) + '<span>' + escape(text) + '</span></li>').join('') +
      (ask.length > 5 ? '<li class="more"><a href="#checklist">' + t('g.more', { n: ask.length - 5 }) + '</a></li>' : '') + '</ul>' : '') +
    photoLines(ctx) +
    // The same gate as before Photos, now with the tier 1 photos: one sentence, one button, and the photo rows to settle here.
    (gate.ok ? '' : gateBox(ctx, gate, 'finish') + finishRows(ctx)) +
    '<div class="guide-end">' + (need.length ? ctx.action('guide-review', need.length === 1 ? t('g.checkOne') : t('g.checkN', { n: need.length }), 'list-checks', 'primary big') : '') +
    (gate.ok ? ctx.action('guide-finish', t('g.finish'), 'check', (need.length ? 'outline' : 'primary') + ' big') : '') + '</div>'
}

export function guidePage(ctx) {
  const state = ctx.state()
  let step = Math.max(0, Math.min(3, state.guideStep || 0))
  // No skipping: Photos and Review open only once Talk is done (a typed address like #guide/2 lands on Talk).
  if (step >= 2 && !talkReady(ctx).ok) {
    // Stay on Talk, also in the address, so settling the last question does not jump ahead on its own.
    step = state.guideStep = 1
    if (globalThis.location?.hash !== '#guide/1') globalThis.history?.replaceState(null, '', '#guide/1')
  }
  // Live lines arrive while recording: the screen fades in when it changes, not on every new line.
  const screen = state.id + ':' + step + ':' + (ctx.recording() || replaying()) + ':' + Boolean(state.segments.length)
  const enter = screen !== shown
  shown = screen
  return '<section class="guide' + (enter ? ' enter' : '') + '"><div class="guide-top"><a class="back" href="#visit">' + ctx.icon('chevron-left') + t('g.back') + '</a>' + (step ? progress(ctx, step) : '') + '</div>' +
    '<div class="guide-body step-' + step + '">' + [intro, talk, photos, review][step](ctx, state) + '</div></section>'
}

export async function guideAction(kind, button, ctx) {
  const state = ctx.state()
  // Each step has its own address (#guide/2), so the browser's Back button goes to the previous step.
  if (talkAction(kind, button, ctx)) return true
  if (kind === 'guide-go') {
    let step = Math.max(0, Math.min(3, Number(button.dataset.step) || 0))
    // The gate: Photos only after Talk produced a transcript and every tier 1 question is settled.
    const gate = step >= 2 ? talkReady(ctx) : null
    if (gate && !gate.ok) { ctx.notify(gateSentence(gate)); step = 1 }
    state.guideStep = step; ctx.save(); ctx.navigate('guide/' + state.guideStep); return true
  }
  if (kind === 'guide-review') { ctx.setFilter('review'); ctx.navigate('checklist'); return true }
  if (kind === 'guide-finish') {
    const gate = finishReady(ctx)
    if (!gate.ok) { ctx.notify(gateSentence(gate, 'finish')); ctx.render(); return true }
    // "Saved" only once the save went through (Deyan: no false "saved" when storing failed).
    state.done = true; if (await ctx.save()) ctx.flash(t('g.finished')); ctx.navigate('visit'); return true
  }
  if (kind === 'guide-open') { ctx.navigate('guide'); return true }
  // In the Photos step the one capture button (and "Take again" on a refused photo) opens the guided camera.
  // Without a live camera the app's own file input with capture="environment" takes over (app.mjs).
  // The record's Photos tab has the same one capture button: it opens the guided camera too, and each photo is sorted by its check.
  if (kind === 'photo' && ctx.view() === 'photos' && !ctx.embedded && !ctx.busy() && cameraSupported()) { ctx.closeDialog(); openGuideCamera(ctx, button.dataset.role || ''); return true }
  if ((kind === 'photo' || kind === 'photo-retake') && ctx.view() === 'guide' && !ctx.busy() && cameraSupported()) {
    if (kind === 'photo') { ctx.closeDialog(); openGuideCamera(ctx, button.dataset.role || ''); return true }
    const image = state.photos.find(photo => photo.id === button.dataset.id)
    if (!image) return false
    ctx.closeDialog()
    openGuideCamera(ctx, image.verdict?.slotRole || image.role || '', image.verdict?.action === 'retake' ? image.id : '')
    return true
  }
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
