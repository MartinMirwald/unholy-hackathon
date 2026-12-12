// The guided site visit for the consultant: one thing per screen.
// Intro (how it works) → 1 Talk → 2 Photos → 3 Review. Each step says what to do and has one main button.
// Nothing here is new machinery: the steps start the same recording, uploads, photo checks and checklist
// review as the record pages, in the order a visit actually happens.

const STEPS = ['Talk', 'Photos', 'Review']
const clock = '<span data-timer>00:00</span>'

function progress(ctx, step) {
  return '<ol class="guide-dots" aria-label="Steps">' + STEPS.map((label, index) => '<li class="' + (index + 1 < step ? 'done' : index + 1 === step ? 'now' : '') + '"><button type="button" data-action="guide-go" data-step="' + (index + 1) + '"><i>' + (index + 1 < step ? ctx.icon('check') : index + 1) + '</i>' + label + '</button></li>').join('') + '</ol>'
}

function intro(ctx, state) {
  const { icon, escape } = ctx
  const line = (glyph, title, text) => '<li>' + icon(glyph) + '<div><b>' + title + '</b><small>' + text + '</small></div></li>'
  return '<h1>Visit with ' + escape(state.name) + '</h1><p class="guide-lead">Three steps. Everything is saved as you go, so you can stop and continue any time.</p>' +
    '<ul class="guide-plan">' +
    line('mic', '1 · Talk', 'Have the conversation as usual. The copilot listens and fills the checklist. You can also upload a recording.') +
    line('camera', '2 · Photos', 'It shows you which photos the planner needs and checks each one for glare and blur.') +
    line('list-checks', '3 · Review', 'You confirm the few answers it is not sure about. The rest is done.') + '</ul>' +
    ctx.action('guide-go', 'Let’s start', 'arrow-right', 'primary big', 'data-step="1"')
}

function talk(ctx, state) {
  const { icon } = ctx
  const latest = state.recordings?.[0]
  if (ctx.recording()) {
    return '<h1>Listening</h1><p class="guide-lead">Just talk with the customer. Put the phone on the table.</p>' +
      '<div class="guide-live"><i></i>' + clock + '</div>' + ctx.action('stop', 'Stop recording', 'square', 'primary big')
  }
  if (ctx.busy()) return '<h1>One moment</h1><div class="guide-wait" role="status">' + icon('loader-circle') + '<span>' + ctx.escape(ctx.busy()) + '</span></div>'
  if (state.segments.length) {
    return '<h1>Conversation captured</h1><p class="guide-lead">' + state.segments.length + ' lines. The checklist is filling in.</p>' +
      '<div class="guide-ok">' + icon('circle-check') + '<span>' + (n => n + ' answer' + (n === 1 ? '' : 's') + ' found so far')(ctx.result().items.filter(item => item.status === 'filled').length) + '</span></div>' +
      ctx.action('guide-go', 'Continue to photos', 'arrow-right', 'primary big', 'data-step="2"') +
      '<div class="guide-more">' + ctx.action('start-mic', 'Record more', 'mic', 'outline') + ctx.action('transcript', 'Read the transcript', 'file-text', 'outline') + '</div>'
  }
  const option = (action, glyph, title, text, attrs = '') => '<button type="button" class="guide-option" data-action="' + action + '" ' + attrs + '>' + icon(glyph) + '<span><b>' + title + '</b><small>' + text + '</small></span>' + icon('chevron-right') + '</button>'
  return '<h1>The conversation</h1><p class="guide-lead">How do you want to capture it?</p>' +
    option('start-mic', 'mic', 'Record now', 'Tell the customer you are recording, then tap.') +
    option('import-audio', 'upload', 'Upload a recording', 'An audio file from your phone or recorder.') +
    option('upload-transcript', 'file-text', 'Upload a transcript', 'A text or JSON file of the conversation.') +
    (latest && latest.status !== 'ready'
      ? '<p class="guide-note">' + icon('info') + 'Your recording is saved. It could not be turned into text yet, so the answers from it are still missing.</p>' +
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
      '<button type="button" class="btn ' + (done && !problem ? 'outline' : 'primary') + '" data-action="photo" data-role="' + role + '" data-slot="' + escape(slot?.id || '') + '" aria-label="Take photo: ' + escape(entry.title) + '">' + icon(done && !problem ? 'check' : 'camera') + (problem ? 'Retake' : done ? '' : 'Take') + '</button></li>'
  }
  const count = Object.entries(guide).filter(([role, entry]) => state.photos.some(image => image.role === role) || result.items.find(item => item.type === 'Image' && item.title === entry.field)?.values.length).length
  return '<h1>The photos</h1><p class="guide-lead">' + count + ' of ' + Object.keys(guide).length + ' taken. The small picture shows what a good one looks like.</p>' +
    (ctx.busy() ? '<div class="guide-wait" role="status">' + icon('loader-circle') + '<span>' + escape(ctx.busy()) + '</span></div>' : '') +
    '<ul class="guide-photos">' + Object.entries(guide).map(card).join('') + '</ul>' +
    ctx.action('guide-go', 'Continue to review', 'arrow-right', 'primary big', 'data-step="3"') +
    '<div class="guide-more">' + ctx.action('import-photos', 'Add photos from the gallery', 'images', 'outline') + '</div>'
}

function review(ctx, state) {
  const { icon, escape } = ctx
  const result = ctx.result()
  const items = result.items.filter(item => item.type !== 'Signature')
  const filled = items.filter(item => item.status === 'filled').length
  const seen = new Set()
  // A question asked in two blocks is one decision.
  const need = items.filter(item => (item.status === 'conflict' || item.status === 'needs human') && !seen.has(item.title) && seen.add(item.title))
  const missing = items.filter(item => item.status === 'missing').length
  const stat = (value, label, tone) => '<div class="guide-stat ' + tone + '"><b>' + value + '</b><small>' + label + '</small></div>'
  return '<h1>Review</h1><p class="guide-lead">' + (need.length ? 'The copilot filled what it could. ' + need.length + ' answer' + (need.length === 1 ? ' needs' : 's need') + ' you.' : 'Nothing needs your decision right now.') + '</p>' +
    '<div class="guide-stats">' + stat(filled, 'filled', 'good') + stat(need.length, 'need you', need.length ? 'warn' : '') + stat(missing, 'still open', '') + '</div>' +
    (need.length ? '<ul class="guide-list">' + need.slice(0, 4).map(item => '<li>' + icon(item.status === 'conflict' ? 'triangle-alert' : 'circle-help') + '<span>' + escape(item.title) + '</span></li>').join('') + (need.length > 4 ? '<li class="muted">and ' + (need.length - 4) + ' more</li>' : '') + '</ul>' +
      ctx.action('guide-review', 'Check these ' + need.length, 'list-checks', 'primary big') : '') +
    (result.actions.length ? '<h2>Before you leave</h2><ul class="guide-list">' + result.actions.slice(0, 5).map(action => '<li>' + icon(action.icon || 'circle-alert') + '<span><b>' + escape(action.title.en) + '</b></span></li>').join('') + '</ul>' : '') +
    ctx.action('guide-finish', 'Finish visit', 'check', (need.length ? 'outline' : 'primary') + ' big')
}

export function guidePage(ctx) {
  const state = ctx.state()
  const step = Math.max(0, Math.min(3, state.guideStep || 0))
  return '<section class="guide"><div class="guide-top"><a class="back" href="#visit">' + ctx.icon('chevron-left') + 'Record</a>' + (step ? progress(ctx, step) : '') + '</div>' +
    '<div class="guide-body">' + [intro, talk, photos, review][step](ctx, state) + '</div></section>'
}

export function guideAction(kind, button, ctx) {
  const state = ctx.state()
  if (kind === 'guide-go') { state.guideStep = Number(button.dataset.step) || 0; ctx.save(); ctx.navigate('guide'); ctx.render(); window.scrollTo(0, 0); return true }
  if (kind === 'guide-review') { ctx.setFilter('review'); ctx.navigate('checklist'); return true }
  if (kind === 'guide-finish') { state.done = true; ctx.save(); ctx.navigate('visit'); return true }
  if (kind === 'guide-open') { ctx.navigate('guide'); return true }
  return false
}

/** On the record overview: the way back into the guided visit while it is not finished. */
export function guideCta(ctx) {
  const state = ctx.state()
  if (ctx.embedded || state.sample || state.caseId || state.mode === 'customer') return ''
  const step = state.guideStep || 0
  return '<div class="guide-cta">' + ctx.icon('route') + '<span><b>' + (state.done ? 'Visit finished' : step ? 'Guided visit · step ' + step + ' of 3' : 'Guided visit') + '</b><small>' + (state.done ? 'You can still add photos or correct answers.' : 'Talk, photos, review: one step at a time.') + '</small></span>' +
    ctx.action('guide-open', state.done ? 'Open' : step ? 'Continue' : 'Start', 'arrow-right', state.done ? 'outline' : 'primary') + '</div>'
}
