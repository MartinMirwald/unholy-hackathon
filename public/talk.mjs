// The guided Talk step of a site visit, in all three modes: Record now, Upload a recording, Upload a transcript
// (plus "Notes only" and "Replay sample visit"). One rule decides when the visit may go on (talkGate in visit.mjs):
// a transcript exists and every tier 1 question is answered or explicitly marked.
//
// Where the questions come from (shown on the screen too):
//   1. the checklist itself, flattened from its blocks (missedItems), each with a tier, the reason and the exact question;
//   2. follow-up rules on what was said (followUps), plus the model's suggestions when a key is configured.
import { followUps, missedItems, parseTranscript, talkGate } from './visit.mjs'
import { counts } from './home.mjs'
import { fieldTitle, getLanguage, optionLabel, sectionLabel, t } from './i18n.mjs'

let mode = ''      // '' (choose), 'consent' (before recording), 'notes' (notes only, no audio)
let asking = ''    // the row whose answer form is open
let replay = null  // the sample visit being replayed
// The live gap panel: which rows are on screen, when each turned green, and the one quiet nudge per item.
const live = { rows: [], green: new Map(), nudged: new Set(), nudge: '' }

const pick = text => text?.[getLanguage()] || text?.en || ''
const marksOf = state => state.talkMarks || {}
const time = seconds => seconds == null ? '' : String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
const SPEED = () => Math.max(1, Number(globalThis.REONIC_REPLAY_SPEED) || 20)

/** Replaying the sample visit right now. */
export const replaying = () => Boolean(replay)

/** The questions of this visit: checklist fields (talk or all) and follow-ups from what was said. */
function data(ctx, kinds = 'talk') {
  const state = ctx.state(), result = ctx.result()
  const marks = marksOf(state)
  return {
    state, result, marks,
    missed: missedItems(result, { segments: state.segments, photos: state.photos, marks, kinds }),
    follow: followUps(state.segments, { result, answers: state.followUpAnswers || {}, marks, model: state.extracted?.followUps }),
  }
}

/** Talk may lead on to Photos. */
export const talkReady = ctx => talkGate(ctx.result(), { segments: ctx.state().segments, photos: ctx.state().photos, marks: marksOf(ctx.state()), phase: 'talk' })
/** The visit may be finished: the same rule, with the tier 1 photos. */
export const finishReady = ctx => talkGate(ctx.result(), { segments: ctx.state().segments, photos: ctx.state().photos, marks: marksOf(ctx.state()), phase: 'finish' })

/** One friendly sentence: what is still missing before the next step. */
export const gateSentence = (gate, phase = 'talk') => !gate.transcript ? t('talk.gateNoTalk') : t(phase === 'finish' ? 'talk.finishGate' : 'talk.gate', { n: gate.open.length })

// ---- Rows: one question with its tier, the exact words, why it matters, and three ways to settle it. ----
const rowId = key => 'talk-' + [...key].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7).toString(36)

function answerForm(ctx, item) {
  const { escape, action } = ctx
  if (item.follow) return '<form class="talk-answer-form" data-follow="' + escape(item.id) + '"><label class="sr-only" for="' + rowId(item.key) + '-in">' + escape(t('talk.answerLabel')) + '</label>' +
    '<input id="' + rowId(item.key) + '-in" name="value" autocomplete="off" placeholder="' + escape(t('talk.answerPh')) + '"><button class="btn primary" type="submit">' + t('talk.save') + '</button></form>'
  const field = item.field
  if (field.type === 'Image') {
    const role = Object.entries(ctx.guide()).find(([, entry]) => entry.field === field.title)?.[0]
    return '<div class="talk-answer-form">' + action(role ? 'photo' : 'import-photos', t('talk.takePhoto'), 'camera', 'primary', (role ? 'data-role="' + role + '" ' : '') + 'data-slot="' + escape(field.id) + '"') + '</div>'
  }
  if (field.type === 'Radio') return '<div class="talk-answer-form talk-options" role="group" aria-label="' + escape(t('talk.answerLabel')) + '">' + (field.parts || []).map(part =>
    '<button type="button" class="btn outline" data-action="talk-pick" data-key="' + escape(item.key) + '" data-value="' + escape(part.text) + '">' + escape(optionLabel(part.text)) + '</button>').join('') + '</div>'
  if (field.type === 'Checkbox') return '<form class="talk-answer-form talk-options" data-key="' + escape(item.key) + '">' + (field.parts || []).map(part =>
    '<label class="talk-check"><input type="checkbox" name="value" value="' + escape(part.text) + '"> ' + escape(optionLabel(part.text)) + '</label>').join('') + '<button class="btn primary" type="submit">' + t('talk.save') + '</button></form>'
  return '<form class="talk-answer-form" data-key="' + escape(item.key) + '"><label class="sr-only" for="' + rowId(item.key) + '-in">' + escape(t('talk.answerLabel')) + '</label>' +
    '<input id="' + rowId(item.key) + '-in" name="value" autocomplete="off" placeholder="' + escape(t('talk.answerPh')) + '"><button class="btn primary" type="submit">' + t('talk.save') + '</button></form>'
}

/** A checklist question or a follow-up as one row. */
function row(ctx, item) {
  const { escape, icon } = ctx
  const lang = getLanguage()
  const title = item.follow ? pick(item.title) : fieldTitle(item.field)
  const source = item.follow
    ? (item.source === 'model' ? t('talk.fromModel') : t('talk.fromRule')) + (item.timeSeconds != null ? ' · ' + time(item.timeSeconds) : '')
    : t('talk.fromChecklist') + ' · ' + escape(sectionLabel(item.field.section))
  const state = item.state
  const pill = state === 'answered' ? '<span class="talk-pill ok">' + icon('check') + t('talk.answered') + '</span>'
    : state === 'customer' ? '<span class="talk-pill wait">' + t('talk.markedCustomer') + '</span>'
      : state === 'na' ? '<span class="talk-pill na">' + t('talk.markedNa') + '</span>' : ''
  const answer = state !== 'answered' ? '' : item.follow
    ? (item.answer ? '<p class="talk-said">' + escape(t('talk.yourAnswer', { a: item.answer })) + '</p>' : '<p class="talk-said">' + t('talk.settled') + '</p>')
    : '<p class="talk-said">' + escape(item.answer?.values?.map(value => optionLabel(value)).join(', ') || '') + (item.answer?.quote ? ' · ' + escape(t('talk.heard', { q: item.answer.quote.length > 120 ? item.answer.quote.slice(0, 117) + '…' : item.answer.quote })) : item.answer?.manual ? ' · ' + t('talk.typedByYou') : '') + '</p>'
  const actions = state === 'answered' ? '' : state === 'open'
    ? '<div class="talk-actions">' +
      // A missing photo is settled by taking it; a question by asking it.
      (item.field?.type === 'Image' ? answerForm(ctx, item).replace(/^<div class="talk-answer-form">|<\/div>$/g, '') :
      '<button type="button" class="btn ' + (asking === item.key ? 'primary' : 'outline') + '" data-action="talk-ask" data-key="' + escape(item.key) + '" aria-expanded="' + (asking === item.key) + '">' + icon('message-circle-question') + '<span>' + t('talk.askNow') + '</span></button>') +
      '<button type="button" class="btn outline" data-action="talk-mark" data-mark="customer" data-key="' + escape(item.key) + '">' + icon('send') + '<span>' + t('talk.customer') + '</span></button>' +
      '<button type="button" class="btn outline" data-action="talk-mark" data-mark="na" data-key="' + escape(item.key) + '">' + icon('ban') + '<span>' + t('talk.na') + '</span></button></div>'
    : '<div class="talk-actions"><button type="button" class="link" data-action="talk-mark" data-mark="" data-key="' + escape(item.key) + '">' + t('talk.undo') + '</button></div>'
  return '<li class="talk-row tier-' + item.tier + ' ' + state + (live.nudge === item.key ? ' nudge' : '') + '" id="' + rowId(item.key) + '">' +
    '<div class="talk-row-head"><span class="talk-tier" title="' + escape(t('talk.tier' + item.tier)) + '">' + item.tier + '</span><b>' + escape(title) + '</b>' + pill + '</div>' +
    // Answered rows stay short: what was heard. Open ones carry the exact words to say and why.
    (state === 'answered' ? '' : '<p class="talk-q" lang="' + lang + '">“' + escape(pick(item.question)) + '”</p>') +
    (state === 'answered' ? answer : '<p class="talk-why"><b>' + t('talk.why') + '</b> ' + escape(pick(item.why || item.reason)) + '</p>') +
    (item.follow && item.quote && state !== 'answered' && !item.id.startsWith('confirm-number-') ? '<p class="talk-because">' + icon('quote') + '<span>' + escape(t('talk.because', { q: item.quote.length > 120 ? item.quote.slice(0, 117) + '…' : item.quote })) + '</span></p>' : '') +
    (state === 'answered' ? '' : '<small class="talk-source">' + source + '</small>') + actions +
    (asking === item.key && state === 'open' ? answerForm(ctx, item) : '') + '</li>'
}

const asRow = item => ({ ...item })
const followRow = item => ({ ...item, key: 'fu:' + item.id, follow: true })

/** The screen after any mode: what the conversation left open, by tier, and the follow-ups from what was said. */
function missedScreen(ctx) {
  const { icon, action } = ctx
  const { result, missed, follow } = data(ctx)
  const gate = talkReady(ctx)
  const tally = counts(result)
  const shown = missed.filter(item => item.tier === 1 || item.state !== 'answered')
  const group = tier => {
    const rows = shown.filter(item => item.tier === tier)
    if (!rows.length) return ''
    const open = rows.filter(item => item.state === 'open').length
    const body = '<ol class="talk-rows">' + rows.map(item => row(ctx, asRow(item))).join('') + '</ol>'
    const head = t('talk.tier' + tier) + ' <small>' + t('talk.openN', { n: open }) + '</small>'
    // Nice to have stays folded: it never blocks the visit.
    return tier === 3 ? '<details class="talk-group tier-3"><summary><h2>' + head + '</h2></summary>' + body + '</details>'
      : '<section class="talk-group tier-' + tier + '"><h2>' + head + '</h2>' + body + '</section>'
  }
  const openFollow = follow.filter(item => item.state !== 'answered')
  const settled = follow.length - openFollow.length
  return '<h1>' + t('talk.missedTitle') + '</h1>' +
    '<p class="guide-lead">' + t('talk.counts', { filled: tally.filled, total: tally.total, open: tally.open, check: tally.toCheck }) + '</p>' +
    '<p class="talk-source-line">' + icon('list-checks') + '<span>' + t('talk.sourceLine') + '</span></p>' +
    gateBox(ctx, gate, 'talk') +
    group(1) + group(2) +
    '<section class="talk-group follow"><h2>' + t('talk.followTitle') + ' <small>' + t('talk.openN', { n: openFollow.filter(item => item.state === 'open').length }) + '</small></h2>' +
    (follow.length ? '<ol class="talk-rows">' + openFollow.map(item => row(ctx, followRow(item))).join('') + '</ol>' + (settled ? '<p class="talk-muted">' + t('talk.followSettled', { n: settled }) + '</p>' : '') : '<p class="talk-muted">' + t('talk.followNone') + '</p>') + '</section>' +
    group(3) +
    (gate.ok ? ctx.action('guide-go', t('g.toPhotos'), 'arrow-right', 'primary big', 'data-step="2"') : '') +
    '<div class="guide-more talk-more">' + action('talk-record-more', t('g.recordMore'), 'mic', 'outline') + action('upload-transcript', t('talk.otherTranscript'), 'file-text', 'outline') + '</div>'
}

/** One sentence what is missing, one button. Used before Photos and before Finish. */
export function gateBox(ctx, gate, phase) {
  if (gate.ok) return '<div class="guide-ok talk-gate ok" role="status">' + ctx.icon('circle-check') + '<span>' + t(phase === 'finish' ? 'talk.finishOk' : 'talk.gateOk') + '</span></div>'
  // Before Finish, an open conversation question is settled on the Talk step; an open photo right here.
  const target = !gate.transcript || (phase === 'finish' && gate.open[0].type !== 'Image') ? 'guide-go" data-step="1' : 'talk-first'
  return '<div class="talk-gate" role="status">' + ctx.icon('shield-alert') + '<p>' + ctx.escape(gateSentence(gate, phase)) + '</p>' +
    '<button type="button" class="btn primary" data-action="' + target + '">' + ctx.icon('arrow-down') + '<span>' + t(!gate.transcript ? 'talk.toTalk' : 'talk.showFirst') + '</span></button></div>'
}

/** The tier 1 photo rows on the Review step: the same three ways to settle them. */
export function finishRows(ctx) {
  const gate = finishReady(ctx)
  const rows = gate.open.filter(item => item.type === 'Image')
  return rows.length ? '<ol class="talk-rows">' + rows.map(item => row(ctx, asRow(item))).join('') + '</ol>' : ''
}

// ---- Live: the compact gap panel while recording or replaying. ----
function liveRows(ctx) {
  const { missed, follow } = data(ctx)
  const pool = [
    ...follow.map(item => ({ ...followRow(item), heard: item.state === 'answered' ? (item.answer || item.quote) : null })),
    ...missed.map(item => ({ ...item, heard: item.answer?.quote || item.answer?.values?.join(', ') || null })),
  ]
  const byKey = new Map(pool.map(item => [item.key, item]))
  const now = Date.now()
  // A row that was answered stays green for a moment with what was heard, then makes room for the next one.
  live.rows = live.rows.filter(key => {
    const item = byKey.get(key)
    if (!item) return false
    if (item.state === 'answered') {
      if (!live.green.has(key)) live.green.set(key, now)
      return now - live.green.get(key) < 6000
    }
    return item.state === 'open'
  })
  // Costliest first; within a tier, a follow-up comes first: it is about what was just said.
  const open = pool.filter(item => item.state === 'open' && !live.rows.includes(item.key)).sort((a, b) => a.tier - b.tier || Number(Boolean(b.follow)) - Number(Boolean(a.follow)))
  while (live.rows.length < 5 && open.length) live.rows.push(open.shift().key)
  if (live.nudge && byKey.get(live.nudge)?.state !== 'open') live.nudge = ''
  return live.rows.map(key => byKey.get(key)).sort((a, b) => a.tier - b.tier)
}

/** A pause in the conversation: one quiet nudge, on the costliest open row not nudged before. True when the screen changes. */
export function talkPause() {
  if (live.nudge) return false
  const key = live.rows.find(row => !live.nudged.has(row) && !live.green.has(row))
  if (!key) return false
  live.nudge = key
  live.nudged.add(key)
  return true
}
/** Someone speaks again: the nudge goes away. */
export function talkSpeech() {
  if (!live.nudge) return false
  live.nudge = ''
  return true
}
function resetLive() { live.rows = []; live.green = new Map(); live.nudged = new Set(); live.nudge = '' }

function gapPanel(ctx) {
  const { escape, icon } = ctx
  const rows = liveRows(ctx)
  const open = counts(ctx.result()).open
  return '<section class="talk-gaps" aria-label="' + t('talk.liveTitle') + '"><h2>' + t('talk.liveTitle') + ' <small>' + t('talk.liveOpen', { n: open }) + '</small></h2>' +
    '<ol aria-live="polite">' + rows.map(item => '<li class="tier-' + item.tier + (item.state === 'answered' ? ' green' : '') + (live.nudge === item.key ? ' nudge' : '') + (item === rows.find(row => row.state !== 'answered') ? ' next" data-next="' + t('talk.next') : '') + '">' +
      '<span class="talk-tier">' + (item.state === 'answered' ? icon('check') : item.tier) + '</span><div><b>' + escape(item.follow ? pick(item.title) : fieldTitle(item.field)) + '</b>' +
      (item.state === 'answered'
        ? '<small>' + escape(t('talk.heard', { q: String(item.heard || '').slice(0, 90) })) + '</small>'
        : (live.nudge === item.key ? '<em>' + t('talk.nudge') + '</em>' : '') + '<small>“' + escape(pick(item.question)) + '”</small>') + '</div></li>').join('') + '</ol></section>'
}

/** One progress number with its bar, and the customer's last sentence, as in the mock's active visit. */
function liveProgress(ctx) {
  const { filled, total } = counts(ctx.result())
  const heard = ctx.state().segments.filter(segment => segment.speaker !== 'Copilot' && segment.text).at(-1)
  return '<div class="talk-progress"><b>' + t('talk.progress', { filled, total }) + '</b><div class="visit-bar" aria-hidden="true"><i style="width:' + (total ? Math.round(filled / total * 100) : 0) + '%"></i></div>' +
    (heard ? '<p class="talk-just">' + ctx.icon('audio-lines') + '<span>' + t('talk.justHeard') + ' “' + ctx.escape(String(heard.text).slice(0, 110)) + (String(heard.text).length > 110 ? '…' : '') + '”</span></p>' : '') + '</div>'
}

function liveScreen(ctx) {
  const { icon, action } = ctx
  const paused = ctx.paused?.()
  const status = replay ? t('talk.replaying', { speed: replay.speed })
    : paused ? t('talk.paused')
      : ({ live: t('talk.statusLive'), connecting: t('talk.statusConnecting'), reconnecting: t('talk.statusReconnecting') })[ctx.liveStatus?.()] || (ctx.captions?.() ? t('talk.statusCaptions') : t('talk.statusRecorded'))
  return '<h1 class="sr-only">' + t('g.recording') + '</h1><div class="talk-live-head' + (paused ? ' paused' : '') + '">' +
    '<div class="guide-orb small" aria-hidden="true"><i></i><i></i><span>' + icon(replay ? 'play' : paused ? 'pause' : 'mic') + '</span></div>' +
    '<div><div class="guide-timer" data-timer>' + (replay ? time(ctx.state().segments.at(-1)?.timeSeconds || 0) : '00:00') + '</div>' +
    '<p class="guide-listen" role="status">' + (replay ? status : paused ? status : t('g.listening')) + '</p>' + (!replay && !paused ? '<small class="talk-status">' + status + '</small>' : '') + '</div></div>' +
    liveProgress(ctx) +
    gapPanel(ctx) +
    '<div class="talk-live-actions">' + (replay
      // A judge need not wait the 90 seconds: skip runs the rest of the sample through the same analysis at once.
      ? action('talk-stop-replay', t('talk.stopReplay'), 'square', 'outline') + action('talk-skip-replay', t('talk.skipReplay'), 'skip-forward', 'primary big')
      : (paused ? action('talk-resume', t('talk.resume'), 'play', 'outline') : action('talk-pause', t('talk.pause'), 'pause', 'outline')) + action('stop', t('rec.stop'), 'square', 'primary big')) + '</div>'
}

// ---- Before recording: consent. Notes only: nothing is recorded. ----
function consentScreen(ctx) {
  const { icon, action } = ctx
  const liveLine = ctx.realtime() ? t('talk.liveOn') : ctx.transcription?.() ? t('talk.liveOffLater') : t('talk.liveOffNone')
  const captions = !ctx.realtime() && (globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition)
  return '<h1>' + t('talk.consentTitle') + '</h1>' +
    '<label class="talk-agree"><input type="checkbox" id="talk-agree"> <span>' + t('talk.agreeBox') + '</span></label>' +
    '<ul class="talk-facts"><li>' + icon('trash-2') + '<span>' + t('talk.deleteAudio') + '</span></li><li>' + icon('scale') + '<span>' + t('talk.law') + '</span></li>' +
    '<li>' + icon(ctx.realtime() ? 'radio' : 'wifi-off') + '<span>' + liveLine + '</span></li></ul>' +
    (captions ? '<label class="talk-agree small"><input type="checkbox" id="live-captions"> <span>' + t('talk.captions') + '</span></label>' : '') +
    action('talk-record', t('talk.agreeRecord'), 'mic', 'primary big') +
    '<div class="guide-more talk-more">' + action('talk-notes', t('talk.notesOnly'), 'notebook-pen', 'outline') + '<button type="button" class="link" data-action="talk-cancel">' + t('g.back') + '</button></div>'
}

function notesScreen(ctx) {
  const { escape } = ctx
  const { missed } = data(ctx)
  const ask = missed.filter(item => item.state === 'open').slice(0, 5)
  return '<h1>' + t('talk.notesTitle') + '</h1><p class="guide-lead">' + t('talk.notesLead') + '</p>' +
    '<ol class="talk-hints">' + ask.map(item => '<li class="tier-' + item.tier + '"><span class="talk-tier">' + item.tier + '</span>' + escape(pick(item.question)) + '</li>').join('') + '</ol>' +
    '<form id="talk-notes-form" class="talk-notes"><label for="talk-notes-text">' + t('talk.notesLabel') + '</label><textarea id="talk-notes-text" name="notes" rows="8" placeholder="' + escape(t('talk.notesPh')) + '" required></textarea>' +
    '<button class="btn primary big" type="submit">' + t('talk.notesSave') + '</button></form>' +
    '<div class="guide-more talk-more"><button type="button" class="link" data-action="talk-cancel">' + t('g.back') + '</button></div>'
}

/** The Talk step: choose a mode, consent, live, waiting, or what was missed. No path skips it. */
export function talkStep(ctx) {
  const { icon, action } = ctx
  const state = ctx.state()
  if (ctx.recording() || replay) return liveScreen(ctx)
  if (ctx.busy()) return '<h1>' + t('g.oneMoment') + '</h1><div class="guide-wait" role="status">' + icon('loader-circle') + '<span>' + ctx.escape(ctx.busy()) + '</span></div>'
  if (state.segments.some(segment => segment.speaker !== 'Copilot')) { mode = ''; return missedScreen(ctx) }
  if (mode === 'consent') return consentScreen(ctx)
  if (mode === 'notes') return notesScreen(ctx)
  const latest = state.recordings?.[0]
  const option = (index, name, glyph, title, text) => '<button type="button" class="guide-option guide-appear" style="--i:' + index + '" data-action="' + name + '">' + icon(glyph) + '<span><b>' + title + '</b><small>' + text + '</small></span></button>'
  const failed = latest && latest.status !== 'ready'
  return '<h1>' + t('g.convTitle') + '</h1><p class="guide-lead">' + t(failed ? 'talk.failedLead' : 'g.how') + '</p>' +
    (failed ? '<p class="guide-note">' + icon('info') + t('rec.notTranscribed') + '</p>' : '') +
    '<div class="guide-options">' +
    (failed && latest.audio && ctx.transcription?.() ? '<button type="button" class="guide-option" data-action="retry-audio" data-id="' + ctx.escape(latest.id) + '">' + icon('rotate-ccw') + '<span><b>' + t('talk.retry') + '</b><small>' + t('talk.retrySub') + '</small></span></button>' : '') +
    option(0, 'talk-consent', 'mic', failed ? t('talk.recordAgain') : t('g.recordNow'), t('g.recordNowSub')) +
    option(1, 'import-audio', 'upload', t('g.uploadRec'), t('g.uploadRecSub')) +
    option(2, 'upload-transcript', 'file-text', t('g.uploadTr'), t('g.uploadTrSub')) +
    option(3, 'talk-notes', 'notebook-pen', t('talk.notesOnly'), t('talk.notesSub')) + '</div>' +
    '<div class="talk-replay">' + action('talk-replay', t('talk.replay'), 'play', 'outline') + '<small>' + t('talk.replaySub') + '</small></div>' +
    '<p class="talk-source-line">' + icon('list-checks') + '<span>' + t('talk.sourceLine') + '</span></p>'
}

// ---- Replay: transcript-1.json through the same pipeline, at about 20x. ----
async function startReplay(ctx) {
  if (replay || ctx.recording() || ctx.busy()) return
  let sample
  try { sample = await ctx.request('/api/transcript/1') } catch (error) { return ctx.notify(error.message) }
  const state = ctx.state()
  resetLive()
  mode = ''
  replay = { all: sample.segments || [], next: 0, started: Date.now(), speed: SPEED(), visit: state.id, lastAt: 0, quiet: false }
  state.segments = []
  state.extracted = null
  replay.timer = setInterval(() => tick(ctx), 100)
  ctx.render()
}

function tick(ctx) {
  const state = ctx.state()
  if (!replay) return
  if (state.id !== replay.visit) { clearInterval(replay.timer); replay = null; return }
  const sim = (Date.now() - replay.started) / 1000 * replay.speed
  const add = []
  while (replay.next < replay.all.length && (replay.all[replay.next].timeSeconds ?? 0) <= sim) add.push({ ...replay.all[replay.next++], provisional: true })
  if (add.length) {
    state.segments = [...state.segments, ...add]
    replay.lastAt = sim
    replay.quiet = false
    talkSpeech()
    ctx.render()
  } else if (!replay.quiet && replay.next < replay.all.length && sim - replay.lastAt >= 6) {
    // Six seconds of silence in the recording: the same quiet nudge as a pause in a live visit.
    replay.quiet = true
    if (talkPause()) ctx.render()
  }
  if (replay && replay.next >= replay.all.length) void finishReplay(ctx)
}

async function finishReplay(ctx) {
  if (!replay) return
  clearInterval(replay.timer)
  const segments = replay.all.slice(0, replay.next)
  replay = null
  resetLive()
  await ctx.analyze(segments)
}

// ---- Actions and forms. ----
function setMark(ctx, key, mark) {
  const state = ctx.state()
  state.talkMarks = { ...marksOf(state) }
  if (mark) state.talkMarks[key] = mark
  else delete state.talkMarks[key]
  if (asking === key) asking = ''
  ctx.save()
  ctx.render()
}

function answerField(ctx, key, values) {
  const state = ctx.state()
  const ids = ctx.result().items.filter(item => item.title === key).map(item => item.id)
  if (!ids.length || !values.length) return
  state.edits = { ...state.edits }
  for (const id of ids) state.edits[id] = values
  if (state.talkMarks?.[key]) { state.talkMarks = { ...state.talkMarks }; delete state.talkMarks[key] }
  asking = ''
  ctx.save()
  ctx.render()
}

async function startConsented(ctx) {
  const agreed = globalThis.document?.querySelector('#talk-agree')?.checked
  if (!agreed) return ctx.notify(t('talk.tickFirst'))
  const state = ctx.state()
  state.consent = { at: Date.now(), everyone: true, deleteAudio: true }
  ctx.save()
  resetLive()
  mode = ''
  await ctx.startRecording()
  if (ctx.recording() && ctx.realtime()) ctx.startLive()
}

/** Talk actions. True when the action was this module's (it may still be running). */
export function talkAction(kind, button, ctx) {
  const key = button?.dataset?.key
  if (kind === 'talk-consent') { mode = 'consent'; ctx.render(); return true }
  if (kind === 'talk-record-more') {
    if (ctx.state().consent) { resetLive(); void ctx.startRecording().then(() => { if (ctx.recording() && ctx.realtime()) ctx.startLive() }) } else { mode = 'consent'; ctx.render() }
    return true
  }
  if (kind === 'talk-record') { void startConsented(ctx); return true }
  if (kind === 'talk-notes') { mode = 'notes'; ctx.render(); return true }
  if (kind === 'talk-cancel') { mode = ''; ctx.render(); return true }
  if (kind === 'talk-replay') { void startReplay(ctx); return true }
  if (kind === 'talk-stop-replay') { void finishReplay(ctx); return true }
  if (kind === 'talk-skip-replay') {
    if (replay) { ctx.state().segments = replay.all.map(segment => ({ ...segment, provisional: true })); replay.next = replay.all.length }
    void finishReplay(ctx); return true
  }
  if (kind === 'talk-pause') { ctx.pause(); return true }
  if (kind === 'talk-resume') { ctx.resume(); return true }
  if (kind === 'talk-ask') {
    asking = asking === key ? '' : key
    ctx.render()
    globalThis.document?.querySelector('#' + rowId(key) + ' .talk-answer-form input, #' + rowId(key) + ' .talk-answer-form button')?.focus()
    return true
  }
  if (kind === 'talk-mark') { setMark(ctx, key, button.dataset.mark); return true }
  if (kind === 'talk-pick') { answerField(ctx, key, [button.dataset.value]); return true }
  if (kind === 'talk-first') {
    const gate = ctx.state().guideStep === 3 ? finishReady(ctx) : talkReady(ctx)
    const first = gate.open[0]
    if (!first) return true
    asking = first.key
    ctx.render()
    const element = globalThis.document?.getElementById(rowId(first.key))
    element?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    element?.querySelector('.talk-answer-form input, .talk-answer-form button, .talk-actions button')?.focus({ preventScroll: true })
    return true
  }
  return false
}

/** Talk forms: a typed answer, a follow-up answer, notes. True when the form was this module's. */
export function talkSubmit(form, formData, ctx) {
  const state = ctx.state()
  if (form.id === 'talk-notes-form') {
    const text = String(formData.get('notes') || '').trim()
    if (!text) return true
    const segments = parseTranscript(text).map(segment => segment.speaker === 'Unidentified speaker' ? { ...segment, speaker: t('talk.notesSpeaker') } : segment)
    mode = ''
    void ctx.analyze(segments)
    return true
  }
  if (!form.classList?.contains('talk-answer-form')) return false
  if (form.dataset.follow) {
    const value = String(formData.get('value') || '').trim()
    if (!value) return true
    state.followUpAnswers = { ...(state.followUpAnswers || {}), [form.dataset.follow]: value }
    asking = ''
    ctx.save()
    ctx.render()
    return true
  }
  answerField(ctx, form.dataset.key, formData.getAll('value').map(value => String(value).trim()).filter(Boolean))
  return true
}
