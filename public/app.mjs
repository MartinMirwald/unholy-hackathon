import { requireConnection, retireOfflineWorkspace } from './online-workspace.mjs'
import { exportChecklist, flattenChecklist, labelledPhoto, parseTranscript, retakes, review, visitQuestions } from './visit.mjs'
import { realtimeVoice } from './realtime.mjs'
import { confirmedPhotoReadings, photoReadingChoices, photoReadingSuggestions, photoReviewReason, readingValue, reviewedPhotoSlots, unavailablePhotoReview } from './photo-review.mjs'
import { labelByFile } from './photo-labels.mjs'
import { languageButton, setupLanguage, uiLanguage } from './ui-language.mjs'
import { closeGuidedCamera, showGuidedCamera } from './guided-camera.mjs'
import { offlineTranscript } from './transcript-rules.mjs'
import { OPTION_DE, agenda as checkInAgenda } from './customer-agenda.mjs'
import { addressOf, answered, customersPage, homeAction, homePage, homeSubmit, isDemo, photoCount, recordBar, recordLanguage, refreshRecords, saveRecord, retryCustomerSaves, hasPendingCustomerSave, showActiveTab, toCheckItems } from './home.mjs'
import { continueCard, guideAction, guidePage, NOT_TRANSCRIBED } from './guide.mjs'
import { bindCustomer, customerAction, customerLeave, customerPage, customerShown, customerSubmit } from './customer.mjs'

const $ = selector => document.querySelector(selector)
const uuid = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2,'0')).join('')
const main = $('#main')
const dialog = $('#dialog')
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', '"':'&quot;', "'":'&#39;' })[char])
const icon = (name, extra = '') => '<span class="icon ' + extra + '" style="--icon:url(/icon/' + name + '.svg)" aria-hidden="true"></span>'
const action = (name, label, image, classes = '', attrs = '') => '<button type="button" class="btn ' + classes + '" data-action="' + name + '" ' + attrs + '>' + (image ? icon(image) : '') + '<span>' + label + '</span></button>'
const tabs = [
  ['visit','Visit overview','Visit','layout-dashboard'], ['checklist','Checklist','Checklist','list-checks'],
  ['photos','Photos','Photos','camera'], ['handover','Planner handover','Handover','clipboard-list'],
  ['evaluation','Evaluation','Evaluation','chart-no-axes-column-increasing'],
]
const brand = '<div class="brand"><span class="brand-mark">' + icon('zap') + '</span><div><strong>reonic<span>.</span></strong><small>Site Visit Copilot</small></div></div>'
let boot, state, result, evaluation, modelEvaluation
const extraViews = ['home', 'customer', 'customers', 'guide', 'conversation']
// The sections of one customer's record. The tab bar is the only way between them.
const recordTabs = [['visit', 'Overview'], ['conversation', 'Conversation'], ['checklist', 'Checklist'], ['photos', 'Photos'], ['handover', 'Handover']]
// One calm line on the record after an action ("Visit finished and saved."), gone when you leave the page.
let flashLine = ''
const knownView = name => tabs.some(tab => tab[0] === name) || extraViews.includes(name)
let view = knownView(location.hash.slice(1)) ? location.hash.slice(1) : 'visit'
let filter = 'all'
let role = ''
let targetSlot = ''
let retakeOf = ''
let language = uiLanguage()
let busy = ''
let recording = false
let startedAt = 0
let timer
let recorder, recognition
let voiceMonitor, queuedQuestion, speakingQuestion
let liveVoice
const audioUrls = new Map()
const askedQuestions = new Set()
const photoInvestigations = new Set()
const photoChecks = new Set()
const photoSaves = new Map()
let toastTimer
// Pipeline progress shown on the visit page while photos and the transcript are processed.
let pipeline = null
// Checklist items whose answer or status changed with the last photo, transcript or correction.
let changed = new Set()
let lastSignature = null
// The checklist this visit fills: its own imported one, or the example checklist from the challenge.
const activeFields = () => state?.checklist ? flattenChecklist(state.checklist) : boot.fields
const visitContext = () => ({ visit: state.id, ...(state.checklist ? { checklist: state.checklist } : {}) })
const embeddedVisit = new URL(location.href).searchParams.has('embedded') ? new URL(location.href).searchParams.get('visit') : null
const audioData = new WeakMap()
let bridgeRevision = 0
const bridgeSaves = new Map()
let bridgeInitialized = !embeddedVisit
const tellParent = (type, payload = {}) => { if (embeddedVisit) parent.postMessage({ source: 'visit-copilot', type, visitId: embeddedVisit, ...payload }, location.origin) }

async function publishConversation() {
  if (!embeddedVisit || !bridgeInitialized) return
  const revision = ++bridgeRevision
  const confirmation = new Promise(resolve => {
    const timeout = setTimeout(() => { bridgeSaves.delete(revision); resolve(false) }, 180_000)
    bridgeSaves.set(revision, saved => { clearTimeout(timeout); resolve(saved) })
  })
  const snapshot = structuredClone(state)
  snapshot.photos = snapshot.photos.filter(photo => !photo.atlasDeviceId)
  delete snapshot.spatial
  snapshot.recordings = await Promise.all(state.recordings.map(async capture => {
    let data = capture.audioData
    if (capture.audio instanceof Blob) {
      if (!audioData.has(capture.audio)) audioData.set(capture.audio, new Promise((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(capture.audio)
      }))
      data = await audioData.get(capture.audio)
    }
    const { audio, ...rest } = capture
    return { ...rest, audioData: data }
  }))
  if (revision === bridgeRevision) tellParent('saved', { revision, document: snapshot })
  return confirmation
}

function applySpatial(document) {
  state.name = document.name
  state.place = document.place || state.place
  state.spatial = { floors: document.floors, devices: document.devices, completedAt: document.completedAt }
  state.photos = [...state.photos.filter(photo => !photo.atlasDeviceId), ...document.devices.flatMap(device => ['cabinet','meter'].flatMap(kind => {
    const photo = device.photos[kind]
    if (!photo) return []
    const confirmed = photo.confirmedAt && photo.review?.status === 'accepted'
    const slot = boot.fields.find(field => field.title === boot.guide[kind].field)?.id
    return [{ id: photo.id + '-' + device.id, name: device.name + ' · ' + kind, url: photo.url, atlasDeviceId: device.id,
      review: { status: confirmed ? 'accepted' : photo.review?.status || 'confirm', slots: confirmed && slot ? [slot] : [], quality: photo.review?.reason ? [{ en: photo.review.reason, de: photo.review.reason }] : [] },
      confirmedReadings: confirmed && kind === 'meter' ? { meterReading: photo.values?.reading } : {}, confirmedSlots: confirmed && slot ? [slot] : [] }]
  }))]
}
window.addEventListener('message', async event => {
  if (!embeddedVisit || event.origin !== location.origin || event.source !== parent || event.data?.source !== 'field-atlas' || event.data.visitId !== embeddedVisit || !boot) return
  const message = event.data
  if (message.type === 'init' && !bridgeInitialized) {
    state = { ...(message.document.conversation || blank()), id: embeddedVisit }
    state.recordings ||= []
    for (const capture of state.recordings) if (capture.audioData) capture.audio = await (await fetch(capture.audioData)).blob()
    applySpatial(message.document)
    bridgeInitialized = true
    view = message.view || 'visit'
    render()
  }
  if (!bridgeInitialized) return
  if (message.type === 'camera-hide') closeGuidedCamera()
  if (message.type === 'save-result') {
    for (const [revision, resolve] of bridgeSaves) {
      if (revision <= message.revision) { bridgeSaves.delete(revision); resolve(message.saved) }
    }
  }
  if (message.type === 'spatial') { applySpatial(message.document); render() }
  if (message.type === 'view') showView(message.view)
  if (message.type === 'leave') liveVoice?.voice.close()
  if (message.type === 'stop') stopRecording()
})

function blank(sample = false) {
  return {
    id: uuid(), sample, name: sample ? boot.demo.name : 'New site visit',
    place: sample ? boot.demo.place : 'Add visit details', hero: sample ? boot.demo.hero : '',
    segments: sample ? boot.demo.segments : [], photos: sample ? boot.demo.photos : [],
    edits: {}, confirmed: [], extracted: null, recordings: [], checklist: null,
  }
}

const ctx = {
  state: () => state, setState: next => { state = next; pipeline = null; clearAudio() }, result: () => result, fresh: () => review(activeFields(), state), view: () => view,
  get embedded() { return Boolean(embeddedVisit) },
  save: sync => save(sync), render: () => render(), navigate: target => navigate(target), notify: message => notify(message), flash: message => { flashLine = message },
  request: (path, data) => request(path, data), addPhoto: (...args) => addPhoto(...args), photoReason: image => photoReviewReason(image),
  photoProgress: image => renderPhotoProgress(image),
  realtime: () => Boolean(boot?.realtime?.available), connected: () => Boolean(boot?.connected),
  // How long a self check-in is, counted the way the check-in itself counts: [questions, photos].
  checkInSize: () => { const list = checkInAgenda(review(boot.fields, blank(false))); return [list.filter(item => item.kind === 'question').length, list.filter(item => item.kind === 'photo').length] }, busy: () => busy, recording: () => recording, guide: () => boot.guide, setFilter: value => { filter = value },
  blank: sample => blank(sample), modal: (title, body) => modal(title, body), closeDialog: () => dialog.close(), action, icon, escape,
}
bindCustomer(ctx)

function save() {
  if (embeddedVisit) return publishConversation().catch(() => {
    notify('Could not send this change to the survey. Keep this page open and try again.')
    return false
  })
  return saveRecord(ctx).catch(() => {
    notify('Could not save your changes. Stay on this page and try again.')
    return false
  })
}

async function request(path, data) {
  const body = data instanceof Blob ? data : data === undefined ? undefined : JSON.stringify(data)
  // The visit id groups this visit's server traces into one Langfuse session (when tracing is on).
  const visit = state?.id ? { 'X-Visit-Id': state.id } : {}
  const response = await fetch(path, body === undefined ? { headers: visit } : {
    method: 'POST', headers: { 'Content-Type': data instanceof Blob ? data.type : 'application/json', ...visit }, body,
  })
  const output = await response.json()
  if (!response.ok) throw new Error(output.error)
  return output
}

// Best-effort observability reports; they never block or break the visit.
function report(path, data) {
  request(path, data).catch(() => {})
}

// Tell Langfuse whether the consultant kept or changed what the photo model suggested.
function reportPhotoFeedback(image, signals) {
  if (image?.review?.traceId && signals.length) report('/api/feedback', { traceId: image.review.traceId, signals })
}

function notify(message) {
  if (view === 'guide' && /^Photo (added|saved)/.test(message?.en ?? message)) return
  const toast = $('#toast')
  toast.removeAttribute('data-ui-de')
  if (message?.de) toast.dataset.uiDe = message.de
  toast.textContent = message?.en ?? message
  toast.classList.add('shown')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => $('#toast').classList.remove('shown'), 2600)
}

function navigate(target) {
  if (target === 'guide') target = 'guide/' + Math.max(0, Math.min(3, state.guideStep || 0))
  if (location.hash !== '#' + target) location.hash = target
  else showView(target)
}

// Pages that belong to one record. Without a named record (or a demo) they lead Home, never to an empty shell.
const recordViews = ['visit', 'conversation', 'checklist', 'photos', 'handover', 'guide', 'customer']
const stay = target => history.replaceState(null, '', '#' + target)

/** Every page change goes through here, so the browser's Back button walks the same way. */
function showView(target) {
  if (dialog.open) dialog.close()
  let [name, arg] = String(target || '').split('/')
  if (name !== view) closeGuidedCamera()
  if (!name || !knownView(name)) name = 'home'
  if (!embeddedVisit && recordViews.includes(name) && !(state.named || isDemo(state))) { name = 'home'; stay('home') }
  // A finished visit has no guided steps any more: Back after "Finish visit" lands on the record.
  if (name === 'guide' && !embeddedVisit && (state.done || state.mode === 'customer')) { name = 'visit'; stay('visit') }
  if (name === 'customer' && state.mode !== 'customer') { name = 'visit'; stay('visit') }
  if (name === 'guide' && arg != null && /^\d$/.test(arg)) {
    const step = Math.min(3, Number(arg))
    if (state.guideStep !== step) { state.guideStep = step; save() }
  }
  if (view === 'customer' && name !== 'customer') customerLeave(ctx)
  if (name !== view && view !== 'guide') flashLine = ''
  view = name
  render()
  window.scrollTo(0,0)
  main.focus({ preventScroll: true })
  if (target === 'evaluation' && !evaluation) loadEvaluation()
  if (target === 'customers') refreshRecords(ctx)
}

function top() {
  // Outside a record there are two places: home and the customer list. A record brings its own tabs.
  const shown = embeddedVisit ? tabs : [['home','Home','Home','house'], ['customers','Customers','Customers','users']]
  const items = mobile => shown.map(([id,label,short,glyph]) => '<a href="#' + id + '" class="nav-link ' + (view === id ? 'active' : '') + '" ' + (view === id ? 'aria-current="page"' : '') + '>' + icon(glyph) + '<span>' + (mobile ? short : label) + '</span></a>').join('')
  $('.sidebar').innerHTML = brand + '<nav aria-label="Workspace">' + items(false) + '</nav><div class="side-bottom"><div class="side-profile"><span class="avatar">SV</span><div><b>Site visit workspace</b>' + (boot.connected ? '<small>OpenAI connected</small>' : isDemo(state) ? '<small>Demo</small>' : '') + '</div></div></div>'
  $('.mobile-nav').innerHTML = items(true)
  const recordingStatus = '<span class="record-top"><i></i><span data-timer>00:00</span></span>'
  const liveStatus = liveVoice ? '<button type="button" class="live-indicator" data-action="disconnect-live" aria-label="Leave OpenAI live session">' +
    icon('log-out') + '<span>' + (liveVoice.ready ? 'Live' : 'Connecting') + '</span></button>' : ''
  $('#topbar').innerHTML = (embeddedVisit ? '<nav class="embedded-tabs" aria-label="Conversation tools">' + ['visit','checklist','photos'].map(id => '<a href="#' + id + '">' + tabs.find(t => t[0] === id)[2] + '</a>').join('') + '</nav>' : '') + // Inside a record the record bar says where you are; the crumb would only repeat it.
    (embeddedVisit || recordViews.includes(view) ? '<div class="desktop-crumb"></div>' : '<div class="desktop-crumb">Workspace ' + icon('chevron-right') + '<strong>' + (({ home: 'Home', customers: 'Customers', evaluation: 'Evaluation' })[view] || '') + '</strong></div>') + '<div class="mobile-brand">' + brand + '</div><div class="top-actions">' +
    (recording ? recordingStatus + liveStatus : '') + (embeddedVisit ? '' : languageButton()) + '<span id="customer-save-status" role="status"></span></div>'
}

function signatures() {
  const map = new Map(result.items.map(item => [item.id, item.status + '|' + item.values.join('|')]))
  map.visit = state.id
  return map
}

function render() {
  result = review(activeFields(), state)
  // Compare the checklist before and after each input, so the user sees what a new photo,
  // transcript or correction changed.
  const now = signatures()
  if (lastSignature?.visit === state.id) {
    const moved = [...now].filter(([id, signature]) => lastSignature.has(id) && lastSignature.get(id) !== signature).map(([id]) => id)
    if (moved.length) changed = pipeline?.running ? new Set([...changed, ...moved]) : new Set(moved)
  } else changed = new Set()
  lastSignature = now
  top()
  // The self check-in and the guided visit take the whole screen: one thing at a time.
  document.body.classList.toggle('customer-mode', view === 'customer' || view === 'guide')
  const page = ({ visit: overview, conversation: conversationPage, checklist, photos, handover, evaluation: evaluationPage, home: () => homePage(ctx), customers: () => customersPage(ctx), guide: () => guidePage(ctx), customer: () => customerPage(ctx) })[view]()
  const cloudSaveStatus = $('#customer-save-status')
  if (cloudSaveStatus && !embeddedVisit && hasPendingCustomerSave()) {
    cloudSaveStatus.innerHTML = action('retry-customer-save', 'Save changes', 'upload', 'outline')
  }
  const inRecord = recordTabs.some(tab => tab[0] === view)
  main.innerHTML = (inRecord ? recordBar(ctx, recordTabs) : '') + (inRecord && flashLine ? '<p class="flash-line" role="status">' + icon('circle-check') + escape(flashLine) + '</p>' : '') + page
  if (inRecord) showActiveTab(main)
  if (view === 'customer') customerShown()
  main.setAttribute('aria-busy', 'false')
  updateTimer()
  tellParent('status', { recording, live: Boolean(liveVoice) })
}

function cardHead(title, description, aside = '') {
  return '<div class="section-head"><div><h2>' + title + '</h2><p>' + description + '</p></div>' + aside + '</div>'
}

function pageHead(title, summary, aside = '') {
  return '<div class="page-head"><div><h1>' + title + '</h1><p>' + summary + '</p></div>' + aside + '</div>'
}

function orderTag(item, lang = 'en') {
  if (item.cost) return '<span class="pill amber">' + new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(item.cost) + (lang === 'de' ? ' im Gespräch' : ' quoted') + '</span>'
  return '<span class="pill ' + (item.when === 'now' ? 'green' : 'neutral') + '">' + (item.when === 'now' ? lang === 'de' ? 'Vor Ort' : 'On site' : lang === 'de' ? 'Planung' : 'Planner') + '</span>'
}

function reminder(item) {
  return '<article class="reminder"><span class="reminder-icon ' + (item.when === 'planner' ? 'warm' : '') + '">' + icon(item.icon) + '</span><div class="reminder-copy"><div class="row-title"><h3' + localized(item.title) + '</h3>' + orderTag(item) + '</div><p' + localized(item.description) + '</p></div>' +
    '<button class="icon-button" type="button" aria-label="Open ' + escape(item.title.en) + '" data-action="reminder" data-id="' + escape(item.id) + '">' + icon('chevron-right') + '</button></article>'
}

function overview() {
  if (embeddedVisit) return embeddedOverview()
  if (state.named && !isDemo(state)) return recordSummary()
  return demoOverview()
}

/** A demo visit: the same summary as a record, with the recording controls on top. */
function demoOverview() {
  // The demo banner and the record bar already say whose visit this is: here only the capture buttons.
  return '<section class="demo-actions" aria-label="Capture">' + action(recording ? 'stop' : 'record', recording ? 'Stop recording' : 'Start recording', recording ? 'square' : 'mic', 'primary', busy ? 'disabled' : '') +
    action('photo', 'Take photo', 'camera', 'outline') + action('import-photos', 'Import photos', 'images', 'outline') + '</section>' +
    (recording ? voiceControls() : '') + summaryBody(true)
}

/** A customer's record: the way back into an unfinished visit, then what was captured and what is open. */
function recordSummary() {
  return continueCard(ctx) + summaryBody()
}

// The content of an overview: progress, a few figures, what is still open, the address check. No links.
function summaryBody(demo = false) {
  const { filled, total } = answered(result)
  const check = toCheckItems(result).length
  const photoTotal = photoCount(state)
  const latest = state.recordings[0]
  const figure = (value, label, tone = '') => '<div class="figure ' + tone + '"><b>' + value + '</b><small>' + label + '</small></div>'
  const captured = state.segments.length || state.photos.length
  const open = result.actions
  return pipelinePanel() + (demo ? changeBanner() : '') +
    (busy && !pipeline?.running ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    (demo && !recording && !busy && latest && latest.status !== 'ready' ? '<p class="flash-line quiet" role="status">' + icon('audio-lines') + escape(latest.error || NOT_TRANSCRIBED) + '</p>' : '') +
    '<section class="figures" aria-label="Progress">' + figure(filled + '<span> of ' + total + '</span>', 'answered', 'good') + figure(photoTotal, photoTotal === 1 ? 'photo' : 'photos') + figure(check, 'to check', check ? 'warn' : '') + '</section>' +
    (captured ? '<section class="panel" id="priorities">' + cardHead('Still open', 'Sorted by what a missed item would cost.', open.length ? '<span class="pill dark">' + open.length + '</span>' : '') +
      (open.length ? '<div class="list">' + open.slice(0, 5).map(reminder).join('') + '</div>' +
        (open.length > 5 ? '<details class="more-open"><summary>Show all ' + open.length + '</summary><div class="list">' + open.slice(5).map(reminder).join('') + '</div></details>' : '')
        : '<p class="empty">Nothing open.</p>') + '</section>'
      : '<p class="empty-line">Nothing captured yet.</p>') +
    openDataPanel()
}

/** The conversation of a record: every line with who said it, and the ways to add one. */
function conversationPage() {
  const timestamp = seconds => seconds == null ? '' : String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
  const lines = state.segments
  // Speakers are often anonymous ("Speaker 1"): name their role once the transcript makes it clear.
  const offline = lines.length ? offlineTranscript(lines) : { household: [], consultants: [] }
  const roles = new Map([...offline.household.map(speaker => [speaker, 'Homeowner']), ...offline.consultants.map(speaker => [speaker, 'Consultant']),
    ...(state.extracted?.speakers || []).filter(item => ['homeowner', 'consultant'].includes(item.role)).map(item => [item.speaker, item.role[0].toUpperCase() + item.role.slice(1)])])
  const role = segment => segment.speaker === 'Copilot' ? '' : roles.get(segment.speaker) || ''
  const who = segment => [segment.speaker || 'Unidentified speaker', segment.reference || (role(segment).toLowerCase() === String(segment.speaker).toLowerCase() ? '' : role(segment))].filter(Boolean).join(' · ')
  const kind = segment => segment.speaker === 'Copilot' ? 'copilot' : role(segment) === 'Consultant' || /consultant|berater/i.test(segment.speaker) ? 'consultant' : 'other'
  const off = busy || recording ? 'disabled' : ''
  return '<section class="conversation-page"><div class="page-head conversation-head"><div><h1>Conversation</h1><p>' + (lines.length ? lines.length + ' line' + (lines.length === 1 ? '' : 's') : state.recordings.length ? 'Recording saved, no transcript yet' : 'Nothing recorded yet') + '</p></div>' +
    '<div class="head-actions">' + action('import-audio', 'Add recording', 'upload', 'outline', off) + action('upload-transcript', 'Upload transcript', 'file-text', 'outline', off) + '</div></div>' +
    (busy && !pipeline?.running ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    (state.recordings.length ? '<div class="conversation-recordings">' + state.recordings.map(recordingCard).join('') + '</div>' : '') +
    (lines.length ? '<ol class="transcript-lines">' + lines.map(segment => '<li class="' + kind(segment) + '"><div class="line-meta"><b>' + escape(who(segment)) + '</b>' + (segment.timeSeconds != null ? '<time>' + timestamp(segment.timeSeconds) + '</time>' : '') + '</div><p>' + escape(segment.text) + '</p></li>').join('') + '</ol>'
      : state.recordings.length ? '' : '<div class="panel empty-state">' + icon('message-circle') + '<b>No conversation yet</b><p class="muted">Add a recording or upload a transcript. The checklist fills in from it.</p></div>') +
    '<div class="conversation-more">' + action('add-message', 'Add an email', 'mail', 'link') + action('transcript', 'Edit as text', 'pencil', 'link') + '</div></section>'
}

/** The overview inside the spatial survey (embedded). Unchanged: the survey depends on it. */
function embeddedOverview() {
  const resolved = result.items.filter(item => item.status === 'filled').length
  const count = result.items.filter(item => item.type !== 'Signature').length
  const onsite = result.actions.filter(item => item.when === 'now').length
  const selected = result.actions.find(item => item.role)
  const latest = state.recordings[0]
  const stats = [
    ['list-checks', resolved + '<span> / ' + count + '</span>', 'Checklist fields filled', 'checklist'],
    ['camera', state.photos.length, 'Photos captured', 'photos'],
    ['triangle-alert', onsite, 'On-site follow-ups', 'priorities'],
  ]
  return '<section class="hero ' + (state.hero ? 'has-image' : '') + (state.done && !recording ? ' done' : '') + '">' +
    (state.hero ? '<img class="hero-photo" src="' + escape(state.hero) + '" alt="Exterior of the example home">' : '') +
    '<div class="hero-content"><div class="hero-status"><i></i>' + (recording ? 'Recording in progress' : state.sample || state.caseId ? 'Demo visit' : state.done ? 'Saved' : 'In progress') + '</div>' +
    '<h1 data-original-text>' + escape(state.name) + '</h1><p data-original-text>' + icon('map-pin') + escape(state.place) + '</p>' +
    '<div class="hero-actions">' + action(recording ? 'stop' : 'record', recording ? 'Stop recording' : 'Start recording', recording ? 'square' : 'mic', 'bright', busy ? 'disabled' : '') + action('photo', 'Take photo', 'camera', 'hero-secondary') + action('import-photos', 'Import photos', 'images', 'hero-secondary') + (embeddedVisit ? action('spatial','Spatial survey ↗','box','hero-secondary') : '') + '</div></div></section>' +
    (recording && (state.sample || state.caseId || embeddedVisit) ? voiceControls() : '') +
    pipelinePanel() + changeBanner() +
    (busy && !pipeline?.running ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    (!recording && !busy && latest?.status === 'ready' ? '<div class="recording-ready">' + icon('circle-check') + '<strong>Recording transcribed</strong>' +
      action('recording-transcript', 'Read transcript', 'file-text', 'outline', 'data-id="' + latest.id + '"') + '</div>' : '') +
    '<section class="stats" aria-label="Visit progress">' + stats.map(([glyph,value,label,target]) => '<a class="stat" href="#' + target + '">' + icon(glyph) + '<div><b>' + value + '</b><small>' + label + '</small></div>' + icon('arrow-up-right','stat-arrow') + '</a>').join('') + '</section>' +
    '<details class="panel visit-brief"><summary>' + icon('clipboard-list') + '<strong>Planner summary</strong><span>' + result.actions.filter(item => item.when === 'planner').length + ' planning follow-ups</span>' + icon('chevron-down') + '</summary>' +
    '<div><p>' + escape([result.facts.house, result.facts.customer].filter(Boolean).join(' · ') || 'Property and customer goals are awaiting confirmation.') + '</p>' +
    '<ul>' + result.actions.slice(0,3).map(item => '<li' + localized(item.title) + '</li>').join('') + '</ul>' +
    '<a href="#handover">Open full handover ' + icon('arrow-up-right') + '</a></div></details>' +
    '<div class="overview-grid"><section class="panel" id="priorities">' + cardHead('Before you leave','Follow-ups ordered by quoted cost and on-site impact.', '<span class="pill dark">' + result.actions.length + ' open</span>') +
    (result.actions.length ? '<div class="list">' + result.actions.map(reminder).join('') + '</div>' : '<p class="empty">All visit follow-ups are resolved.</p>') + '</section>' +
    '<div class="side-stack">' + openDataPanel() + '<section class="panel quick-guide">' + cardHead('Photo guide','See what the planner needs to read.') +
    (selected ? '<button class="guide-link" type="button" data-action="guide" data-role="' + selected.role + '"><img src="/photo/' + boot.guide[selected.role].image + '" alt=""><div><strong>' + escape(boot.guide[selected.role].title) + '</strong><small>View example</small></div>' + icon('arrow-up-right') + '</button>' : '<p class="empty">You can find capture examples in Photos.</p>') + '</section>' +
    '<section class="panel conversation">' + cardHead('Conversation', state.segments.length + ' transcript entries') +
    state.recordings.map(recordingCard).join('') +
    action('transcript', 'Open transcript', 'file-text', 'outline full') +
    action('import-audio', 'Import recording', 'upload', 'outline full', busy || recording ? 'disabled' : '') + '</section></div></div>'
}

// The four pipeline steps, shown while a visit is processed and kept as a summary afterwards.
function pipelinePanel() {
  if (!pipeline) return ''
  const reading = state.photos.filter(image => image.review?.findings || image.labelled).length
  const facts = state.extracted ? (state.extracted.facts || []).length : null
  const open = toCheckItems(result).length
  const filled = result.items.filter(item => item.status === 'filled').length
  const steps = [
    ['camera', 'Sort and read photos', pipeline.photos.total ? pipeline.photos.done + ' of ' + pipeline.photos.total + ' photos' + (reading ? ' · ' + reading + ' read' : '') : 'No photos yet', pipeline.photos.total ? pipeline.photos.done >= pipeline.photos.total : null],
    ['quote', 'Extract facts from the conversation', pipeline.transcript === 'working' ? 'Reading ' + state.segments.length + ' transcript segments…' : state.segments.length ? (facts != null ? facts + ' facts from the model' : 'Local rules') + ' · ' + state.segments.length + ' segments' : 'No transcript yet', pipeline.transcript === 'working' ? false : state.segments.length ? true : null],
    ['git-compare', 'Cross-check photos and conversation', open + ' answer' + (open === 1 ? '' : 's') + ' to check', pipeline.running ? false : true],
    ['list-checks', 'Fill the checklist', filled + ' filled · ' + result.actions.length + ' flags', pipeline.running ? false : true],
  ]
  return '<section class="panel pipeline" aria-label="Pipeline progress"><div class="pipeline-head"><h2>' + (pipeline.running ? 'Filling the checklist…' : 'Checklist filled from this visit') + '</h2>' +
    (pipeline.running ? '' : '<div class="pipeline-actions">' + action('dismiss-pipeline', 'Hide', 'x', 'outline') + '</div>') + '</div>' +
    '<ol>' + steps.map(([glyph, title, detail, done], index) => '<li class="' + (done === true ? 'done' : done === false ? 'working' : 'idle') + '"><span class="step-mark">' + icon(done === true ? 'check' : glyph) + '</span><div><b>' + (index + 1) + '. ' + title + '</b><small>' + escape(detail) + '</small></div></li>').join('') + '</ol></section>'
}

function changeBanner() {
  if (!changed.size || pipeline?.running) return ''
  const titles = [...new Set(result.items.filter(item => changed.has(item.id)).map(item => item.title))]
  if (!titles.length) return ''
  return '<div class="change-banner" role="status">' + icon('refresh-cw') + '<span><b>' + titles.length + ' checklist field' + (titles.length === 1 ? '' : 's') + ' updated</b> ' +
    escape(titles.slice(0, 3).join(' · ') + (titles.length > 3 ? ' and ' + (titles.length - 3) + ' more' : '')) + '</span>' +
    (view === 'checklist' ? '' : '<a href="#checklist">Show</a>') + action('dismiss-changes', 'Dismiss', null, 'link') + '</div>'
}

// More sources: what public registers say about the address, without asking the homeowner.
// The address is checked once, from the record's own address. A second input only when there is no address.
const addressTried = new Set()
async function checkAddress(address) {
  const visitId = state.id
  addressTried.add(visitId)
  state.openDataError = false
  busy = 'Checking public registers…'
  render()
  try {
    const found = await request('/api/open-data?address=' + encodeURIComponent(address))
    if (state.id === visitId) state.openData = { ...found, address }
  } catch (error) {
    console.warn('Address check failed:', error.message)
    if (state.id === visitId) { state.openData = null; state.openDataError = true }
  }
  busy = ''
  save()
  render()
}

function openDataPanel() {
  const found = state.openData
  const own = isDemo(state) ? '' : addressOf(state)
  const text = { listed: 'Listed building', ensemble: 'Inside a protected ensemble', none: 'No entry in the monument register', outside: 'Outside Bavaria', unknown: 'Address not found' }
  if (own && !found && !busy && !state.openDataError && !addressTried.has(state.id)) setTimeout(() => { if (addressOf(state) === own && !busy && !state.openData) checkAddress(own) }, 0)
  const checking = busy === 'Checking public registers…'
  return '<section class="panel open-data">' + cardHead('Address check', 'Monument register and building map for ' + (own ? escape(own) : 'this address') + '.') +
    (own || found ? '' : '<form id="open-data-form"><label class="field"><span class="sr-only">Street address</span><input name="address" placeholder="Street, number, town" autocomplete="street-address" required></label>' +
      '<button class="btn outline full" type="submit"' + (busy ? ' disabled' : '') + '>' + icon('landmark') + '<span>Check address</span></button></form>') +
    (checking ? '<p class="open-data-status" role="status">' + icon('loader-circle', 'spin') + 'Checking public registers…</p>' : '') +
    (!checking && state.openDataError ? '<p class="open-data-status">' + icon('info') + '<span>The registers could not be reached right now.</span>' + action('retry-address', 'Try again', 'rotate-ccw', 'outline') + '</p>' : '') +
    (found ? '<div class="open-data-result ' + (['listed', 'ensemble'].includes(found.status) ? 'warn' : '') + '"><b>' + text[found.status] + '</b><small>' + escape([found.label, ...(found.hits || []).slice(0, 2).map(hit => [hit.name, hit.id].filter(Boolean).join(' · ')), found.note].filter(Boolean).join(' · ')) + '</small>' +
      (found.neighbours?.status === 'found' ? '<small><b>Nearest neighbouring building on the map: ' + escape(String(found.neighbours.metres ?? 'more than 70')) + ' m</b> from this house wall. The outdoor unit may stand closer.</small>' : '') +
      (['listed', 'ensemble'].includes(found.status) || found.neighbours?.status === 'found' ? '<small>Prefilled in the checklist as a hint. A person confirms it.</small>' : '') + (found.attribution ? '<small class="attribution">' + escape(found.attribution) + '</small>' : '') + '</div>' : '') + '</section>'
}

function recordingCard(capture) {
  if (!audioUrls.has(capture.id)) audioUrls.set(capture.id, URL.createObjectURL(capture.audio))
  const url = audioUrls.get(capture.id)
  const duration = capture.duration ? ' · ' + Math.floor(capture.duration / 60) + 'm ' + capture.duration % 60 + 's' : ''
  const status = capture.status === 'ready'
    ? 'Transcript ready'
    : capture.status === 'working' && busy ? 'Transcribing…' : /^Recovered/.test(capture.error || '') ? capture.error : NOT_TRANSCRIBED
  return '<div class="recording-card"><div class="recording-label"><b>' + escape(capture.name + duration) + '</b>' +
    '<a href="' + escape(url) + '" download="' + escape(capture.filename) + '" aria-label="Download ' + escape(capture.name) + '">' + icon('download') + '</a></div>' +
    '<audio controls preload="none" aria-label="' + escape(capture.name) + '" src="' + escape(url) + '"></audio>' +
    '<p class="muted" role="status">' + escape(status) + '</p><div class="recording-actions">' +
    (capture.status === 'ready' ? action('recording-transcript', 'Read transcript', 'file-text', 'outline', 'data-id="' + capture.id + '"') :
      action('retry-audio', 'Try again', 'rotate-ccw', 'outline', 'data-id="' + capture.id + '"' + (busy || recording ? ' disabled' : '')) + action('upload-transcript', 'Upload a transcript', 'file-text', 'outline')) + '</div>' +
    '</div>'
}

function showRecordingTranscript(id) {
  const capture = state.recordings.find(item => item.id === id)
  if (!capture) return
  const segments = capture.transcript || state.segments.filter(segment => segment.recordingId === id)
  const timestamp = seconds => seconds == null ? '' : String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
  modal(escape(capture.name) + ' transcript', segments.length ? '<div class="recording-transcript">' +
    segments.map(segment => '<p><b>' + escape([timestamp(segment.timeSeconds), segment.speaker].filter(Boolean).join(' · ')) + '</b>' + escape(segment.text) + '</p>').join('') +
    '</div>' : '<p class="muted">The transcript was edited in Conversation. Open the visit transcript to review the current text.</p>')
}

function openQuestions(includeAsked = false) {
  return visitQuestions(result, {
    photos: state.photos, segments: state.segments, language: voiceMonitor?.language,
    asked: askedQuestions, includeAsked,
  })
}

function nextQuestion() {
  return openQuestions()[0]
}

function voiceControls() {
  if (liveVoice) return realtimeControls(liveVoice)
  const question = queuedQuestion || speakingQuestion || nextQuestion()
  const canWait = voiceMonitor?.analyser && voiceMonitor.context.state === 'running'
  return '<section class="panel voice-panel" aria-label="Live copilot"><div><h2>Live copilot</h2><p role="status">' +
    escape(queuedQuestion ? 'Waiting for a pause… ' + question.text : speakingQuestion ? 'Speaking… ' + question.text : question?.text || 'No open questions to ask.') +
    '</p></div>' + (queuedQuestion || speakingQuestion
    ? action('cancel-question', 'Cancel question', 'x', 'outline')
    : question ? action('next-question', canWait ? 'Ask at next pause' : 'Ask question', 'volume-2', 'outline') : '') +
    '<div class="live-join">' + action('connect-live', 'Turn on voice assistant', 'headphones', 'outline') +
    '<small class="muted">' + (boot.realtime.available ? 'Streams microphone audio to OpenAI. API usage is billed.' : 'Optional OpenAI live voice. Configure a server API key to connect.') + '</small></div></section>'
}

function realtimeControls(live) {
  const question = live.turn?.question || live.queued || nextQuestion()
  const canRepeat = live.lastQuestion && openQuestions(true).some(item => item.id === live.lastQuestion.id)
  const status = !live.ready ? 'Connecting to OpenAI…'
    : live.turn ? 'Copilot is asking a question…'
      : live.hearing ? 'Listening to the conversation…'
        : live.pending ? 'Checking what was said…'
          : live.queued ? (live.queued.automatic && live.cooldownUntil > Date.now() ? 'Follow-up queued after a short cooldown.' : 'Follow-up queued. Waiting for a pause.')
            : live.auto && !question ? 'No unasked follow-up matches the current checklist.'
              : 'Listening for the next turn.'
  return '<section class="panel voice-panel realtime-panel" aria-label="Live copilot"><div class="voice-head"><div><h2>WebRTC live copilot</h2><p role="status">' +
    escape(status) + '</p></div>' + action('disconnect-live', 'Leave live session', 'log-out', 'outline') + '</div>' +
    (live.ready ? '<div class="live-body">' +
      (question ? '<p class="live-question">' + escape(question.text) + '</p><p class="muted">Reonic checklist · ' + escape(question.field) + '</p>' : '') +
      (live.playbackFailed ? '<p class="muted">Read the question aloud or try device playback again.</p>' : '') +
      (live.lastQuestion ? '<p class="live-caption"><strong>Last asked</strong> ' + escape(live.lastQuestion.text) + '</p>' : '') +
      (live.lastText ? '<p class="live-caption"><strong>Last heard</strong> ' + escape(live.lastText.slice(0, 260)) + '</p>' : '') +
      '<div class="voice-actions">' +
      (live.turn || live.queued ? action('cancel-live-question', 'Cancel question', 'x', 'outline') :
        question ? action('queue-live-question', 'Ask at next pause', 'message-circle', 'primary') : '') +
      (question && live.playbackFailed && !live.turn && !live.queued && !live.hearing && !live.pending
        ? action('play-question-now', 'Play question', 'volume-2', 'outline') : '') +
      (canRepeat && !live.turn && !live.queued ? action('repeat-live-question', 'Repeat last question', 'rotate-ccw', 'outline') : '') +
      action('toggle-live-auto', 'Hands-free follow-ups', 'mic', live.auto ? 'primary' : 'outline', 'aria-pressed="' + live.auto + '"') +
      '</div></div>' : '') + '</section>'
}

function evidence(item) {
  if (!item) return ''
  return '<div class="evidence' + (item.superseded ? ' superseded' : '') + '">' + icon(item.kind === 'photo' ? 'image' : item.kind === 'manual' ? 'pencil' : item.kind === 'rule' ? 'scan-search' : 'quote') +
    '<div><b>' + escape(item.label) + (item.superseded ? ' · superseded' : '') + '</b>' + (item.quote ? '<p data-original-text>“' + escape(item.quote) + '”</p>' : '') +
    (item.url ? '<img src="' + escape(item.url) + '" alt="' + escape(item.label) + '">' : '') + '</div></div>'
}

function checklist() {
  const status = { filled: 'green', missing: 'neutral', conflict: 'red', 'needs human': 'amber' }
  const fillable = result.items.filter(item => item.type !== 'Signature')
  const count = name => fillable.filter(item => item.status === name).length
  // "To check" counts like every other screen: a question asked in two blocks is one decision, shown once.
  const toCheck = toCheckItems(result)
  const checkIds = new Set(toCheck.map(item => item.id))
  const conflicts = toCheck.filter(item => item.status === 'conflict').length
  if (filter === 'conflict' && !conflicts) filter = 'all' // the last conflict was settled
  const filters = [['all', 'All', fillable.length], ...(conflicts ? [['conflict', 'Conflicts', conflicts]] : []), ['review', 'To check', toCheck.length], ['missing', 'Missing', count('missing')], ['filled', 'Filled', count('filled')]]
  const sections = new Map()
  for (const item of result.items) {
    if (filter === 'review' && !checkIds.has(item.id) || filter !== 'all' && item.type === 'Signature') continue
    if (filter === 'missing' && item.status !== 'missing' || filter === 'filled' && item.status !== 'filled' || filter === 'conflict' && !(checkIds.has(item.id) && item.status === 'conflict')) continue
    const name = item.section.startsWith(item.block) ? item.section : item.block + ' · ' + item.section
    sections.set(name, [...(sections.get(name) || []), item])
  }
  const answer = item => item.values.join(', ') || (item.type === 'Signature' ? 'Left empty: a person signs' : item.mentioned ? 'Photo mentioned, not uploaded' : 'No answer yet')
  const proof = item => {
    const first = item.evidence.find(source => !source.superseded)
    if (!first || item.type === 'Signature') return ''
    const from = first.kind === 'photo' ? 'Photo' + (first.ai ? ' (read by the model)' : '') : first.kind === 'transcript' ? (first.label.includes('Email') ? 'Email' : first.label.includes('Customer self-check') ? 'Customer said' : 'Conversation') + (first.quote ? ' · “' + first.quote.slice(0, 54) + (first.quote.length > 54 ? '…' : '') + '”' : '')
      : first.kind === 'manual' ? 'Consultant' : first.kind === 'opendata' ? 'Monument register' : first.kind === 'map' ? 'Building map' : 'Rule'
    const more = item.evidence.filter(source => !source.superseded).length - 1
    const sure = item.confidence != null && item.type !== 'Image' && item.status !== 'conflict' ? ' · ' + Math.round(item.confidence * 100) + '%' : ''
    return '<em class="proof">' + icon(first.kind === 'photo' ? 'camera' : first.kind === 'manual' ? 'pencil' : first.kind === 'opendata' ? 'landmark' : first.kind === 'map' ? 'house' : 'message-circle') + '<span>' + escape(from + (more > 0 ? ' +' + more : '') + sure) + '</span></em>'
  }
  const body = item => {
    const openConflict = item.status === 'conflict' && item.options?.length > 1
    const photo = item.type === 'Image' && item.status === 'needs human' && state.photos.find(image =>
      item.evidence.some(source => source.kind === 'photo' && source.url === image.url))
    const meterNumberPhoto = item.title === 'Meter number' && item.status !== 'filled' && state.photos.find(image =>
      image.review?.meterText?.meterNumber?.status === 'review' && !image.meterTextReview?.meterNumber)
    const related = item.type === 'Image' ? state.photos.filter(image => image.contextSlot === item.id && !reviewedPhotoSlots(image).includes(item.id)) : []
    return '<div class="check-body">' +
      (item.note ? '<p class="note">' + icon(item.status === 'conflict' ? 'triangle-alert' : 'info') + '<span>' + escape(item.note) + '</span></p>' : '') +
      (openConflict ? '<div class="resolve"><b>Which one is right?</b>' + item.options.map((option, index) => '<button type="button" class="btn outline" data-action="resolve" data-id="' + item.id + '" data-option="' + index + '">' + icon('check') + '<span>' + escape(option.values.join(', ')) + '<small>' + escape(option.evidence.label) + '</small></span></button>').join('') + '</div>' : '') +
      (item.suggestion ? '<div class="resolve"><b>The evidence says “' + escape(item.suggestion.values.join(', ')) + '”</b><small>' + escape(item.suggestion.evidence?.label || '') + '. Your correction stays until you change it.</small>' +
        action('reset-edit', 'Use the evidence', 'rotate-ccw', 'outline', 'data-id="' + item.id + '"') + '</div>' : '') +
      item.evidence.map(evidence).join('') + (item.confidence != null && item.type !== 'Image' && item.status !== 'conflict' ? '<p class="muted">Confidence: ' + Math.round(item.confidence * 100) + '%</p>' : '') +
      (related.length ? '<div class="photo-related"><b>Related context photos</b>' + related.map(image =>
        action('photo-detail', '<span data-original-text>' + escape(image.name) + '</span>', 'image', 'outline', 'data-id="' + escape(image.id) + '"') +
        (item.status === 'filled' ? '' : renderPhotoProgress(image))).join('') + '</div>' : '') +
      (item.type === 'Signature' ? '' : item.type === 'Image' ?
        (photo ? photoReason(photoReviewReason(photo)) + action('photo-detail', 'Review photo', 'arrow-up-right', 'outline', 'data-id="' + escape(photo.id) + '"') : '') +
        action('photo', 'Add photo', 'camera', 'outline', 'data-slot="' + item.id + '"') + action('import-photos', 'Import from library', 'images', 'outline', 'data-slot="' + item.id + '"')
        : '<div class="dialog-actions">' + (meterNumberPhoto ? action('photo-detail', 'Review proposed meter number', 'arrow-up-right', 'outline', 'data-id="' + escape(meterNumberPhoto.id) + '"') : '') +
          action('edit', item.values.length ? 'Correct answer' : 'Add answer', 'pencil', 'outline', 'data-id="' + item.id + '"') +
          (item.status === 'needs human' && item.values.length && !state.edits[item.id] ? action('accept', 'Confirm answer', 'check', 'primary', 'data-id="' + item.id + '"') : '') + '</div>') + '</div>'
  }
  return pageHead('Checklist', escape(state.checklist?.name || 'Example checklist') + ' · every answer shows its evidence. Correct a field or add a photo and the checklist updates.',
    '<div class="head-actions">' + action('export-json', 'Export JSON', 'download', 'outline') + action('import-checklist', 'Other checklist', 'file-json', 'outline') + '</div>') +
    changeBanner() +
    '<div class="segmented" aria-label="Checklist filter">' + filters.map(([id, label, total]) => action('filter-' + id, label + ' <i>' + total + '</i>', null, filter === id ? 'selected' : '')).join('') + '</div>' +
    '<div class="checklist">' + ([...sections].map(([name,items]) => '<section class="panel"><div class="check-heading"><h2>' + escape(name) + '</h2><span>' + items.length + ' field' + (items.length === 1 ? '' : 's') + '</span></div>' +
    items.map(item => '<details data-field="' + escape(item.id) + '" class="check-item' + (changed.has(item.id) ? ' changed' : '') + '"' + (item.status === 'conflict' ? ' open' : '') + '><summary><span><b>' + escape(item.title) + '</b><small>' + escape(answer(item)) + '</small>' + proof(item) + '</span>' +
      (changed.has(item.id) ? '<span class="pill blue">updated</span>' : '') + (item.type === 'Signature' ? '<span class="pill neutral">signature</span>' : '<span class="pill ' + status[item.status] + '">' + item.status + '</span>') + icon('chevron-down') + '</summary>' + body(item) + '</details>').join('') + '</section>').join('') ||
      '<p class="empty">No fields in this view.</p>') + '</div>'
}

// Photos sorted into the checklist's upload slots: what is in each slot, what is only suggested, what is missing.
function slotBoard() {
  const slots = new Map()
  for (const item of result.items.filter(item => item.type === 'Image')) if (!slots.has(item.title)) slots.set(item.title, item)
  const thumbs = item => state.photos.filter(image => item.evidence.some(source => source.url === image.url)).slice(0, 3)
  return '<section class="panel slot-board">' + cardHead('Upload slots', 'Where each photo landed. A suggested slot needs one confirmation.', '<span class="pill dark">' + [...slots.values()].filter(item => item.status === 'filled').length + ' of ' + slots.size + ' slots filled</span>') +
    '<div class="slot-grid">' + [...slots.values()].map(item => '<div class="slot ' + (item.status === 'filled' ? 'filled' : item.status === 'needs human' ? 'suggested' : 'empty') + '"><div class="slot-thumbs">' +
      (thumbs(item).map(image => '<button type="button" data-action="photo-detail" data-id="' + escape(image.id) + '" aria-label="Open ' + escape(image.name) + '"><img src="' + escape(image.url) + '" alt=""></button>').join('') || icon(item.mentioned ? 'image-off' : 'image-plus')) + '</div>' +
      '<b>' + escape(item.title) + '</b><small>' + (item.status === 'filled' ? item.evidence.length + ' photo' + (item.evidence.length === 1 ? '' : 's') : item.status === 'needs human' ? 'Suggested: confirm' : item.mentioned ? 'Taken on site, not uploaded' : 'Missing') + '</small>' +
      (item.status === 'filled' ? '' : action('photo', 'Add', 'camera', 'outline', 'data-slot="' + item.id + '"')) + '</div>').join('') + '</div></section>'
}

function photos() {
  const chips = image => photoFacts(imageFacts(image)).slice(0, 4)
  const total = photoCount(state)
  return pageHead('Photos', total + ' photo' + (total === 1 ? '' : 's') + '. <span>Photos stay with this visit even when more evidence is needed for a checklist slot.</span>',
    '<div class="head-actions">' + action('import-photos','Import photos','images','outline') + action('photo','Take photo','camera','primary') + '</div>') +
    (busy ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    slotBoard() +
    '<section class="photo-grid">' + (state.photos.length ? state.photos.map(image => '<article class="panel photo-card"><img src="' + escape(image.url) + '" alt="' + escape(image.name) + '"><div><h2 data-original-text>' + escape(image.name) + '</h2>' +
      renderPhotoProgress(image) +
      (chips(image).length ? '<p class="chips">' + chips(image).join('') + '</p>' : '') +
      Object.entries(image.review?.meterText || {}).filter(([key, item]) => Object.hasOwn(meterTextLabels, key) && (item.status === 'verified' || image.meterTextReview?.[key] === 'yes')).map(([key, item]) =>
        '<p><b>' + meterTextLabels[key] + '</b> <span data-original-text>' + escape(item.value) + '</span></p>').join('') +
      action('photo-detail', photoReviewReason(image) && !image.confirmedSlots?.length ? 'Review photo' : 'Photo details', 'arrow-up-right', 'outline', 'data-id="' + escape(image.id) + '"') + '</div></article>').join('') : '<p class="empty">Add your first site photo to start the evidence library.</p>') +
    '</section><section class="panel guide-panel">' + cardHead('Capture examples','Choose a subject to see a reference photo.') + '<div class="guide-grid">' +
    Object.entries(boot.guide).map(([id, entry]) => '<button type="button" data-action="guide" data-role="' + id + '">' + icon('camera') + '<span>' + escape(entry.title) + '</span>' + icon('chevron-right') + '</button>').join('') +
    '</div></section>'
}

function imageFacts(image) {
  const facts = image.review?.findings?.facts || (image.labelled ? image.facts : {}) || {}
  if (!image.review?.meterText) return facts
  const { meterReading, meterNumber, ...context } = facts
  return context
}

function photoReason(reason) {
  return reason ? '<p class="muted"' + localized(reason) + '</p>' : ''
}

function localized(copy) {
  return ' data-ui-de="' + escape(copy.de || copy.en) + '">' + escape(copy.en)
}

function photoFacts(facts) {
  return Object.entries(facts || {}).map(([key, value]) => '<span class="pill neutral">' +
    (key === 'obstacles' ? value.split(', ').map(part => '<span>' + escape(part) + '</span>').join(', ') : escape(value)) + '</span>')
}

function photoReviewLabel(image) {
  if (image.review?.status === 'pending') return photoChecks.has(image.id) ? 'Checking photo…' : 'Photo check pending'
  if (image.confirmedSlots?.length) return 'Consultant confirmed'
  if (image.review?.status === 'unavailable' && boot.visionAvailable) return 'Photo check failed'
  if (image.review?.status === 'retake' || (image.sample && image.quality?.length)) return 'Retake requested'
  if (reviewedPhotoSlots(image).length || image.sample) return 'Checklist evidence'
  return 'Confirmation needed'
}

function renderPhotoProgress(image) {
  const saveStatus = photoSaves.get(image.id)
  const photoId = 'data-id="' + escape(image.id) + '"'
  const retake = image.review?.status === 'retake' || (image.sample && image.quality?.length)
  return '<div data-photo-progress="' + escape(image.id) + '"><div role="status">' +
    '<p><strong>' + photoReviewLabel(image) + '</strong></p>' +
    '<p class="muted">' + (saveStatus === 'saving' ? 'Saving photo…' : saveStatus === 'error' ? 'Photo changes not saved' :
      contextPhoto(image) ? 'Saved as visit context' : 'Photo saved') + '</p>' +
    photoReason(photoReviewReason(image)) + '</div>' +
    (saveStatus === 'error' ? action('retry-photo-save', 'Retry saving photo', 'refresh-cw', 'outline', photoId) :
      !saveStatus && boot.visionAvailable && !photoChecks.has(image.id) && ['pending', 'unavailable'].includes(image.review?.status) ?
        action('retry-photo-check', 'Retry photo check', 'refresh-cw', 'outline', photoId) : '') +
    (retake ? action('retake-photo', 'Retake', 'camera', 'outline', photoId) : '') + '</div>'
}

function refreshPhotoProgress(image) {
  const expanded = new Set([...main.querySelectorAll('details[data-field][open]')].map(row => row.dataset.field))
  render()
  for (const row of main.querySelectorAll('details[data-field]')) if (expanded.has(row.dataset.field)) row.open = true
  const progress = dialog.querySelector('[data-photo-progress]')
  if (dialog.open && progress?.dataset.photoProgress === image.id) progress.outerHTML = renderPhotoProgress(image)
}

function contextPhoto(image) {
  return !image.atlasDeviceId && !image.sample && !reviewedPhotoSlots(image).length
}

const meterTextLabels = { meterReading: 'Meter reading 1.8.0 (kWh)', meterNumber: 'Meter number' }

function meterTextPanel(image) {
  const readings = Object.entries(image.review?.meterText || {}).filter(([key]) => Object.hasOwn(meterTextLabels, key))
  if (!readings.length) return ''
  return '<section class="panel handover-card"><h3>Meter text</h3>' + readings.map(([key, item]) => {
    const decision = image.meterTextReview?.[key]
    const status = item.status === 'verified' ? 'Filled · vision and OCR agree' : decision === 'yes' ? 'Confirmed' : decision === 'no' ? 'Rejected' : 'Is this value correct?'
    const buttons = item.status === 'verified' ? '' : '<div class="dialog-actions">' + ['yes', 'no'].map(choice =>
      action('meter-text-review', choice === 'yes' ? 'Yes' : 'No', null, 'outline',
        'data-id="' + escape(image.id) + '" data-key="' + key + '" data-choice="' + choice + '" aria-pressed="' + (decision === choice) + '"')).join('') + '</div>'
    return '<div class="summary-row"><b>' + meterTextLabels[key] + '</b> <strong data-original-text>' + escape(item.value) + '</strong><p class="muted">' + status + '</p>' +
      (item.alternative ? '<p><span>OCR read:</span> <span data-original-text>' + escape(item.alternative) + '</span></p>' : '') + buttons + '</div>'
  }).join('') + '</section>'
}

function photoReferences(data) {
  const groups = { guidance: [], price: [] }
  for (const item of data.research || []) {
    const sources = new Map()
    for (const source of item.sources || []) {
      try {
        const url = new URL(source.url)
        if (url.protocol === 'https:' && !url.username && !url.password) sources.set(url.href, { url, title: source.title || url.hostname })
      } catch {}
    }
    if (!sources.size) continue
    const kind = item.kind || (/€|\b(?:EUR|Euro)\b/i.test(item.text) ? 'price' : 'guidance')
    const copy = '<li class="photo-reference"><p data-original-text>' + escape(item.text) + '</p><ul class="photo-source-links">' +
      [...sources.values()].map(({ url, title }) => '<li><a href="' + escape(url.href) + '" target="_blank" rel="noopener noreferrer" data-original-text>' +
        '<span><b>' + escape(title) + '</b><small>' + escape(url.hostname.replace(/^www\./, '')) + '</small></span>' + icon('external-link') + '</a></li>').join('') + '</ul></li>'
    groups[kind === 'price' ? 'price' : 'guidance'].push(copy)
  }
  const section = (title, items) => '<h5>' + title + '</h5><ul class="photo-reference-list">' + items.join('') + '</ul>'
  return '<section class="photo-references"><h4 tabindex="-1" data-photo-source-start>References</h4>' +
    (groups.guidance.length ? section('Planning guidance', groups.guidance) : '') +
    (groups.price.length ? section('Published price examples', groups.price) : '') +
    (!groups.guidance.length && !groups.price.length ? '<p class="muted">' + (data.searchStatus === 'unavailable' ? 'Web references are unavailable for this review.' : 'No web references were used for this review.') + '</p>' : '') +
    (data.searchStatus === 'sourced' && !groups.price.length ? '<p class="muted">No verifiable published price was available.</p>' : '') + '</section>'
}

function photoInvestigation(image) {
  if (photoInvestigations.has(image.id)) return '<p role="status">Reviewing infrastructure…</p>'
  const data = image.infrastructureReview
  if (!data) return boot.visionAvailable && image.url.startsWith('data:')
    ? action('investigate-photo', 'Investigate infrastructure', 'search', 'outline', 'data-id="' + escape(image.id) + '"') : ''
  const preferred = uiLanguage(recordLanguage(state))
  return '<section class="photo-investigation"><header><h3>Infrastructure review</h3>' + action('photo-sources', 'View references', 'arrow-down', 'outline') + '</header>' +
    (data.observations.length ? '<section class="photo-observations"><h4>Visible in the photo</h4><ul>' + data.observations.map(text => '<li data-original-text>' + escape(text) + '</li>').join('') + '</ul></section>' : '') +
    (data.concerns.length ? '<section class="photo-review-concerns"><h4>What to verify</h4>' : '') +
    data.concerns.map((item, index) => {
      const decision = image.infrastructureDecisions?.[planningDecisionKey(item)]
      return '<article class="photo-concern"><h5 data-original-text>' + escape(item.possibility) + '</h5>' + photoRecommendation(item) +
        '<div class="photo-decision"><p>Include in the planner handover?</p><div class="dialog-actions">' + ['yes', 'no'].map(choice =>
          action('photo-planning-review', choice === 'yes' ? 'Yes' : 'No', null, 'outline',
            'data-id="' + escape(image.id) + '" data-index="' + index + '" data-choice="' + choice + '" aria-pressed="' + (decision === choice) + '"')).join('') + '</div></div></article>'
    }).join('') +
    (data.concerns.length ? '</section>' : '<p class="muted">No specific concern could be supported from this photo.</p>') +
    photoReferences(data) +
    (boot.visionAvailable && image.url.startsWith('data:') ? action('investigate-photo', data.language === preferred ? 'Refresh research' : preferred === 'de' ? 'Refresh in German' : 'Refresh in English',
      'refresh-cw', 'outline', 'data-id="' + escape(image.id) + '"') : '') + '</section>'
}

const recommendationLabels = { keep: 'Keep for now', monitor: 'Monitor first', reorganize: 'Reorganize first', repair: 'Targeted repair', renovate: 'Plan a renovation', replace: 'Plan a replacement', check_first: 'Check first' }

function photoRecommendation(item) {
  const label = Object.hasOwn(recommendationLabels, item.recommendation) ? recommendationLabels[item.recommendation] : ''
  return '<dl class="photo-recommendation">' + (label ? '<dt>AI recommendation</dt><dd><span class="pill neutral">' + label + '</span></dd>' : '') +
    '<dt>Visible evidence</dt><dd data-original-text>' + escape(item.visibleBasis) + '</dd>' +
    '<dt>' + (label ? 'What to do first' : 'Next step') + '</dt><dd data-original-text>' + escape(item.nextStep) + '</dd>' +
    (item.whenToEscalate ? '<dt>When to do more</dt><dd data-original-text>' + escape(item.whenToEscalate) + '</dd>' : '') + '</dl>'
}

const planningDecisionKey = item => JSON.stringify(item.recommendation
  ? [item.possibility, item.visibleBasis, item.nextStep, item.recommendation, item.whenToEscalate]
  : [item.possibility, item.visibleBasis, item.nextStep])

function photoPlanningHandover() {
  const approved = state.photos.flatMap(image => (image.infrastructureReview?.concerns || []).filter(item =>
    image.infrastructureDecisions?.[planningDecisionKey(item)] === 'yes').map(item => ({ item, image })))
  if (!approved.length) return ''
  return '<section class="panel handover-card"><h2>Photo follow-ups for planning</h2>' + approved.map(({ item, image }) =>
    '<div class="summary-row"><b data-original-text>' + escape(item.possibility) + '</b>' + photoRecommendation(item) +
    action('photo-detail', 'Photo details', 'image', 'outline', 'data-id="' + escape(image.id) + '"') + '</div>').join('') + '</section>'
}

function photoContextHandover() {
  const images = state.photos.filter(image => contextPhoto(image) || image.contextNote)
  if (!images.length) return ''
  const fields = activeFields()
  return '<section class="panel handover-card"><h2>Visit photo context</h2>' + images.map(image => {
    const linked = fields.find(field => field.id === image.contextSlot)
    return '<div class="summary-row"><b data-original-text>' + escape(image.name) + '</b>' +
    (linked ? '<p><b>Linked checklist field</b> <span>' + escape(linked.title) + '</span></p>' : '') +
    (image.contextNote ? '<p data-original-text>' + escape(image.contextNote) + '</p>' : '') +
    (image.infrastructureReview?.observations || []).map(text => '<p data-original-text>' + escape(text) + '</p>').join('') +
    '<div class="slot-thumbs"><button type="button" data-action="photo-detail" data-id="' + escape(image.id) + '" aria-label="Photo details"><img src="' + escape(image.url) + '" alt="' + escape(image.name) + '"></button></div></div>'
  }).join('') + '</section>'
}

async function investigatePhoto(image) {
  if (photoInvestigations.has(image.id)) return
  const visitId = state.id
  const updateDetail = () => {
    const node = dialog.querySelector('[data-photo-research]')
    if (node?.dataset.photoResearch === image.id) node.innerHTML = photoInvestigation(image)
  }
  photoInvestigations.add(image.id)
  updateDetail()
  try {
    const result = await request('/api/investigate-photo', { image: image.url, language: uiLanguage(recordLanguage(state)) })
    if (state.id === visitId && state.photos.includes(image)) {
      image.infrastructureReview = result
      save()
      if (view === 'handover') render()
    }
  } catch (error) {
    if (dialog.open && dialog.querySelector('[data-photo-research]')?.dataset.photoResearch === image.id) notify(error.message)
  } finally {
    photoInvestigations.delete(image.id)
    updateDetail()
  }
}

function showPhotoDetail(id) {
  const image = state.photos.find(photo => photo.id === id)
  if (!image) return
  const slots = activeFields().filter(field => field.type === 'Image')
  const suggestions = reviewedPhotoSlots(image).length ? reviewedPhotoSlots(image) : image.review?.findings?.suggested || []
  const read = photoFacts(imageFacts(image))
  const visibleText = image.review?.findings?.visibleText || []
  modal('<span data-original-text>' + escape(image.name) + '</span>', '<div class="photo-detail"><img class="guide-example" src="' + escape(image.url) + '" alt="' + escape(image.name) + '">' +
    renderPhotoProgress(image) +
    (read.length ? '<p class="chips"><b>Read from the photo:</b> ' + read.join('') + '</p>' : '') +
    (visibleText.length ? '<p><b>Visible technical text</b></p><ul>' + visibleText.map(line => '<li data-original-text>' + escape(line) + '</li>').join('') + '</ul>' : '') +
    '<div data-photo-meter-text>' + meterTextPanel(image) + '</div><div data-photo-research="' + escape(image.id) + '">' + photoInvestigation(image) + '</div>' +
    '<form id="photo-context-form" data-id="' + escape(id) + '"><label class="field">Context note<textarea name="note" rows="2" maxlength="1000">' + escape(image.contextNote || '') + '</textarea></label><div class="dialog-actions"><button class="btn outline" type="submit">Save note</button></div></form>' +
    '<form id="photo-context-link" data-id="' + escape(id) + '"><label class="field">Link as context for<select name="slot"><option value="">No checklist field</option>' +
    slots.map(field => '<option value="' + escape(field.id) + '"' + (field.id === image.contextSlot ? ' selected' : '') + '>' + escape(field.title + ' · ' + field.section) + '</option>').join('') +
    '</select></label><p class="muted">A context photo leaves the evidence requirement open.</p><button class="btn outline" type="submit">Save context link</button></form>' +
    '<form id="photo-form" data-id="' + escape(id) + '"><label class="field">Checklist slot<select name="slot" required><option value="">Choose a slot</option>' +
    slots.map(field => '<option value="' + field.id + '"' + (field.id === (suggestions[0] || image.slots?.[0]) ? ' selected' : '') + '>' + escape(field.title + ' · ' + field.section) + '</option>').join('') + '</select></label>' +
    '<label class="field inline"><input type="checkbox" name="confirmed" required>I can see the requested subject and read the details required by this slot.</label>' +
    '<div class="dialog-actions"><button class="btn primary" type="submit">Confirm and assign</button>' +
    (image.review?.status !== 'retake' && !(image.sample && image.quality?.length) ? action('retake-photo','Retake','camera','outline','data-id="' + escape(id) + '"') : '') +
    action('remove-photo','Remove','trash-2','outline','data-id="' + escape(id) + '"') + '</div></form>' +
    photoReadingsForm(image) + '</div>')
}

// Fuse type, board material and the 1.8.0 reading suggested by the photo model. They stay out of the
// checklist rules until the consultant confirms them here; uncertain values are not pre-filled.
function photoReadingsForm(image) {
  const suggestions = photoReadingSuggestions(image).filter(item => !(image.review?.meterText && item.key === 'meterReading'))
  if (!suggestions.length) return ''
  const confirmed = confirmedPhotoReadings(image)
  const control = item => photoReadingChoices[item.key]
    ? '<select name="' + item.key + '"><option value="">Not confirmed</option>' + photoReadingChoices[item.key].map(choice => '<option' + (choice === item.prefill ? ' selected' : '') + '>' + escape(choice) + '</option>').join('') + '</select>'
    : '<input name="' + item.key + '" inputmode="decimal" placeholder="' + escape(item.level === 'confident' ? '' : 'Read it from the photo') + '" value="' + escape(item.prefill) + '">'
  return '<form id="photo-readings-form" data-id="' + escape(image.id) + '"><h3>Values read from the photo</h3>' +
    '<p class="muted">Suggestions only. They feed the checklist rules once you confirm them.</p>' +
    suggestions.map(item => '<label class="field">' + escape(item.title) + ' <small>' +
      escape(confirmed[item.key] ? 'Confirmed' : 'Suggested: ' + item.value + ' · ' + Math.round(item.confidence * 100) + '%' + (item.level === 'confident' ? '' : ' · uncertain, check carefully')) +
      '</small>' + control(item) + '</label>').join('') +
    '<label class="field inline"><input type="checkbox" name="confirmed" required>I checked these values on the photo.</label>' +
    '<div class="dialog-actions"><button class="btn primary" type="submit">Confirm values</button></div></form>'
}

// What the homeowner can still send after the visit, in their words. Only open items they can actually help with.
const homeownerAsks = {
  'photo-meter': ['A sharp photo of the electricity meter that shows both the meter number and the 1.8.0 reading', 'Ein scharfes Foto des Stromzählers, auf dem Zählernummer und Zählerstand 1.8.0 zu sehen sind'],
  'meter-mismatch': ['A photo of each electricity meter in the house, with its meter number and reading', 'Ein Foto von jedem Stromzähler im Haus, mit Zählernummer und Zählerstand'],
  'photo-fuse': ['A photo of the house connection box with its label readable (please do not open the box)', 'Ein Foto des Hausanschlusskastens, auf dem das Typenschild lesbar ist (bitte den Kasten nicht öffnen)'],
  'photo-cabinet': ['A photo of the meter cabinet with its door open', 'Ein Foto des Zählerschranks bei geöffneter Tür'],
  'photo-tile': ['A close-up of a roof tile, or a photo of a spare tile if you have one', 'Eine Nahaufnahme eines Dachziegels oder ein Foto eines Ersatzziegels, falls vorhanden'],
  person: ['The date of birth of the person named on the electricity contract, for the grid operator registration', 'Das Geburtsdatum der Person, auf die der Stromvertrag läuft, für die Anmeldung beim Netzbetreiber'],
  timeline: ['When you would like the installation to be finished', 'Bis wann die Anlage installiert sein soll'],
}

function followUpEmail(de) {
  const asks = result.actions.map(item => homeownerAsks[item.id]?.[de ? 1 : 0]).filter(Boolean)
  if (!asks.length) return ''
  return de
    ? 'Guten Tag,\n\nvielen Dank für Ihre Zeit beim heutigen Termin. Damit wir die Planung abschließen können, fehlt uns noch:\n\n' + asks.map(ask => '- ' + ask).join('\n') + '\n\nSie können Fotos und Antworten einfach auf diese E-Mail senden.\n\nMit freundlichen Grüßen'
    : 'Hello,\n\nthank you for your time at today\'s visit. To finish planning your system, we still need:\n\n' + asks.map(ask => '- ' + ask).join('\n') + '\n\nYou can simply reply to this email with photos or answers.\n\nKind regards'
}

// The demo visits, named the same in the demo dialog and in the record.
const DEMO_CASES = { 1: 'Heat pump and PV', 2: 'PV, battery and heat pump', 3: 'Oil heating to heat pump' }
function handover() {
  const language = uiLanguage(recordLanguage(state))
  const de = language === 'de'
  const title = de ? 'Übergabe an die Planung' : 'Planner handover'
  const risks = result.actions.filter(item => item.when === 'planner').slice(0,3)
  const pending = result.actions.filter(item => item.when === 'now')
  const f = result.facts
  const labels = de ? ['Gebäude','Kundenwünsche','Dach','Projektrisiken','Offene Punkte','Zusagen aus dem Gespräch'] : ['Property','Customer goals','Roof','Top planning risks','Still to confirm','Consultant promises']
  const knownHouse = { 'detached house': 'Einfamilienhaus', 'terraced house': 'Reihenhaus', 'semi-detached house': 'Doppelhaushälfte' }
  const translatedGoals = [
    [/\b(?:solar|pv)\b/i,'Photovoltaik'], [/\bheat pump\b/i,'Wärmepumpe'], [/\bbattery\b/i,'Batteriespeicher'],
  ].filter(([pattern]) => pattern.test(f.customer ?? '')).map(([,label]) => label)
  if (f.wallbox?.value === 'Yes') translatedGoals.push('Wallbox')
  const tileLabels = { 'Beaver tail': 'Biberschwanzziegel', 'Frankfurt pan tile': 'Frankfurter Pfanne', 'Pantile':'Hohlpfanne', 'Flat tile':'Flachziegel' }
  const roofMaterial = { 'Clay appearance': 'vermutlich Ton', 'Concrete appearance': 'vermutlich Beton' }
  const fallback = de ? 'Noch offen' : 'Awaiting confirmation'
  // The goals are the customer's own sentence unless we can name them: then shown as a quote, never as a value.
  const goals = de && translatedGoals.length ? translatedGoals.join(', ') : f.customer ? '“' + f.customer + '”' : ''
  const brief = [
    de ? knownHouse[f.house?.toLowerCase()] || f.house : f.house,
    goals,
    [de ? tileLabels[f.tile.value] || f.tile.value : f.tile.value, f.pitch.value, de ? roofMaterial[f.roof] || f.roof : f.roof].filter(Boolean).join(' · '),
  ]
  const email = followUpEmail(de)
  // The answers a planner looks for first, straight from the checklist, with their status.
  const keyFacts = [
    ['Timeline', 'Zeitplan', 'When should the project be carried out?'], ['System size', 'Anlagengröße', 'Desired system size in kWp'],
    ['Meter cabinet replacement', 'Zählerschranktausch', 'Meter cabinet replacement'], ['Hot water', 'Warmwasser', 'How is hot water supplied?'],
    ['Existing PV', 'Bestehende PV', 'Existing PV system (incl. balcony solar)'], ['Solar thermal', 'Solarthermie', 'Is there a solar thermal system?'],
    ['Narrowest passage', 'Engste Stelle', "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"],
    ['Distance to neighbours', 'Abstand zum Nachbarn', "How far is the heat pump's location from neighbouring buildings?"],
    ['Grid fees (§ 14a)', 'Netzentgelte (§ 14a)', 'Option for reduced grid fees (§ 14a EnWG)'], ['Meter number', 'Zählernummer', 'Meter number'],
  ].map(([en, deLabel, title]) => [en, deLabel, result.items.find(item => item.title === title && item.values.length)]).filter(([, , item]) => item)
  const shown = value => de ? OPTION_DE[value] || value : value
  return pageHead(title, escape([state.name, addressOf(state)].filter(Boolean).join(' · ')), '<div class="head-actions">' +
    action('print', de ? 'Drucken / PDF' : 'Print / PDF', 'printer', 'outline') + '</div>') +
    '<div lang="' + language + '">' + spatialHandover() + photoPlanningHandover() + photoContextHandover() + '<section class="panel handover-card">' + cardHead(de ? 'Besuchsübersicht' : 'Visit summary', de ? 'Für die Planung und Angebotserstellung.' : 'For design and offer preparation.') +
    '<dl class="brief">' + brief.map((value,i) => '<div><dt>' + labels[i] + '</dt><dd' + (i === 1 && /^“/.test(value) ? ' class="quote"' : '') + '>' + escape(value || fallback) + '</dd></div>').join('') +
    (f.wallboxLocation ? '<div><dt>' + (de ? 'Stellplatz zum Laden' : 'Parking for charging') + '</dt><dd>' + escape(f.wallboxLocation) + '</dd></div>' : '') +
    keyFacts.map(([en, deLabel, item]) => '<div><dt>' + (de ? deLabel : en) + '</dt><dd>' + escape(item.values.map(shown).join(', ')) + (item.status === 'filled' ? '' : ' <span class="pill ' + (item.status === 'conflict' ? 'red' : 'amber') + '">' + (de ? { conflict: 'Widerspruch', 'needs human': 'bestätigen' }[item.status] : item.status) + '</span>') + '</dd></div>').join('') + '</dl></section>' +
    '<div class="handover-grid">' + [[risks,3], [pending,4]].map(([list,i]) => '<section class="panel handover-card"><h2>' + labels[i] + '</h2>' +
      (list.length ? list.map(item => '<div class="summary-row"><div class="row-title"><b>' + escape(item.title[language]) + '</b>' + orderTag(item, language) + '</div><p>' + escape(item.description[language]) + '</p></div>').join('') : '<p class="muted">' + (de ? 'Keine offenen Punkte.' : 'No open items.') + '</p>') + '</section>').join('') +
    '</div><section class="panel handover-card"><h2>' + labels[5] + '</h2>' + (result.promises.length ? result.promises.map(evidence).join('') : '<p class="muted">' + (de ? 'Keine Zusagen erfasst.' : 'No commitments captured.') + '</p>') + '</section>' +
    (email ? '<section class="panel handover-card follow-up"><h2>' + (de ? 'Nachfrage an die Kundschaft (Entwurf)' : 'Follow-up to the homeowner (draft)') + '</h2>' +
      '<p class="muted">' + (de ? 'Nur ein Entwurf: Prüfen und selbst versenden. Es wird nichts automatisch verschickt.' : 'A draft only: check it and send it yourself. Nothing is sent automatically.') + '</p>' +
      '<textarea class="email-draft" readonly rows="' + (email.split('\n').length + 1) + '" aria-label="' + (de ? 'E-Mail-Entwurf' : 'Email draft') + '">' + escape(email) + '</textarea>' +
      '<div class="dialog-actions">' + action('copy-email', de ? 'Entwurf kopieren' : 'Copy draft', 'copy', 'outline') + '</div></section>' : '') + '</div>'
}

function spatialHandover() {
  if (!state.spatial) return ''
  const { floors, devices, completedAt } = state.spatial
  return '<section class="panel handover-card"><h2>Room and meter evidence</h2><p class="muted">' + (completedAt ? 'Spatial evidence confirmed · ' + escape(completedAt) : 'Spatial evidence incomplete — review Departure check before leaving.') + '</p>' +
    floors.map(floor => '<h3>' + escape(floor.name) + '</h3>' + floor.rooms.map(room => '<div class="summary-row"><b>' + escape(room.name) + '</b> · ' + escape(room.walk) +
      devices.filter(d => d.roomId === room.id).map(device => '<p>' + escape(device.name) + ' · position ' + (device.positionConfirmed ? 'confirmed' : 'unconfirmed') +
        ' · pin ' + Math.round(device.x * 100) + '%, ' + Math.round(device.y * 100) + '%</p>' + ['cabinet','meter'].map(kind => {
          const photo = device.photos[kind]
          return photo ? '<figure><img style="max-width:220px;max-height:160px" src="' + escape(photo.url) + '" alt="' + escape(device.name + ' ' + kind) + '"><figcaption>' + escape(kind) + ' · ' + (photo.confirmedAt ? 'Human confirmed' : 'Needs confirmation') +
            (photo.values ? ' · serial ' + escape(photo.values.serial) + ' · 1.8.0 ' + escape(photo.values.reading) + ' kWh' : '') + '</figcaption></figure>' : '<p>' + kind + ': missing</p>'
        }).join('')).join('') + '</div>').join('')).join('') + '</section>'
}

function evaluationPage() {
  const report = modelEvaluation || evaluation
  return pageHead('Evaluation','Compare extracted answers with the expected checklist.', boot.connected ? action('evaluate-model','Run model simulation','flask-conical','primary', busy ? 'disabled' : '') : '') +
    (busy ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    (!report ? '<p class="empty">Loading the visit suite…</p>' : '<div class="handover-grid">' +
    report.suites.map(suite => '<section class="panel handover-card"><h2>' + escape(suite.label) + '</h2><p class="metric">' +
      Math.round(100 * suite.correct / suite.fields) + '%</p><p class="muted">' + suite.correct + ' / ' + suite.fields + (suite.real ? ' answer and flag checks' : ' field checks') + ' across ' + suite.visits + ' visit' + (suite.visits === 1 ? '' : 's') + '</p>' +
      (suite.real && !modelEvaluation ? '<p class="muted">Local rules only. These rules were written while reading the three transcripts, so this number shows coverage, not how well they generalise. Run the model evaluation for the model’s result.</p>' : '') +
      (suite.real ? '<p class="muted">The answer keys include the traps in each conversation: a changed timeline, a guessed distance that is measured later, a forgotten meter, the account holder’s date of birth.</p>' : '') + '<h3>Confidence calibration</h3>' +
      '<div class="chart-key"><i></i> Predicted <i></i> Observed</div>' +
      suite.calibration.map(bin => '<div class="chart-row"><span>' + Math.round(bin.min * 100) + '–' + Math.round(bin.max * 100) + '% · n=' + bin.count + '</span><div><div class="bar predicted" style="--width:' + (bin.predicted * 100) + '%">' + Math.round(bin.predicted * 100) + '%</div><div class="bar observed" style="--width:' + (bin.observed * 100) + '%">' + Math.round(bin.observed * 100) + '%</div></div></div>').join('') +
      (suite.misses.length ? '<details><summary>' + suite.misses.length + ' missed field' + (suite.misses.length === 1 ? '' : 's') + '</summary><ul>' +
        suite.misses.map(miss => '<li>' + escape(miss.visit + ' · ' + miss.field + ' · expected ' + (miss.expected ?? 'no answer') + ', got ' + (miss.actual ?? 'no answer')) + (miss.why ? '<small class="muted"> (' + escape(miss.why) + ')</small>' : '') + '</li>').join('') + '</ul></details>' : '') +
      '</section>').join('') + '</div><p class="evaluation-note">These fixtures use pre-labelled sample images. The chart measures scored answers on this suite. It does not validate image recognition or establish production calibration.</p>' +
      '<section class="panel handover-card"><h2>Example simulated transcript</h2>' + report.sample.map(segment => '<p><b>' + escape(segment.speaker) + '</b> ' + escape(segment.text) + '</p>').join('') + '</section>')
}

// Dialogs: the close button comes first in the tab order, Tab stays inside, and focus returns where it was.
let dialogOpener = null
function modal(title, body) {
  dialog.innerHTML = '<div class="dialog-head"><button type="button" class="icon-button dialog-close" aria-label="Close dialog" data-action="close">' + icon('x') + '</button><h2>' + title + '</h2></div>' + body
  if (!dialog.open) { dialogOpener = document.activeElement; dialog.showModal() }
  dialog.querySelector('.dialog-close').focus()
}
dialog.addEventListener('close', () => {
  const opener = dialogOpener
  dialogOpener = null
  if (opener?.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true })
})
dialog.addEventListener('keydown', event => {
  if (event.key !== 'Tab') return
  const focusable = [...dialog.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(element => !element.disabled && element.offsetParent !== null)
  if (!focusable.length) return
  const first = focusable[0], last = focusable.at(-1)
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
})

function showExport() {
  const output = exportChecklist(result, { name: state.name })
  modal('Filled checklist (JSON)', '<p class="muted">One entry per checklist item with value, status, confidence and evidence, plus the flags. Signatures stay empty.</p>' +
    '<pre id="export-json" class="export" tabindex="0">' + escape(JSON.stringify(output, null, 2)) + '</pre><div class="dialog-actions">' +
    action('download-json', 'Download', 'download', 'primary') + action('copy-json', 'Copy', 'copy', 'outline') + '</div>')
}

function downloadExport() {
  const blob = new Blob([JSON.stringify(exportChecklist(result, { name: state.name }), null, 2)], { type: 'application/json' })
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'reonic-checklist-' + state.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.json' })
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function showChecklistPicker() {
  modal('Fill another checklist', '<p class="muted">Every installer builds their own checklists from the same blocks. Load any Reonic checklist JSON and the same pipeline fills it, including blocks that only appear under a condition.</p><div class="dialog-actions">' +
    action('upload-checklist', 'Import checklist JSON', 'upload', 'primary') + action('sample-checklist', 'Try: electrical pre-check', 'file-json', 'outline') +
    (state.checklist ? action('default-checklist', 'Back to the example checklist', 'rotate-ccw', 'outline') : '') + '</div>')
}

// Stretch goal "more sources": an email or message from the homeowner fills what the visit did not cover.
function showMessageForm() {
  modal('Add an email or message', '<p class="muted">Paste what the homeowner wrote before or after the visit. It is read like the conversation, and answers show “Email” as their source.</p>' +
    '<form id="message-form"><label class="field">From<input name="from" value="Homeowner" required></label><label class="field">Message<textarea name="message" rows="6" required placeholder="We have a balcony solar kit on the garage, and we would like the installation in 2-3 months."></textarea></label><button class="btn primary" type="submit">Add and analyze</button></form>')
}

function showGuide(id) {
  const entry = boot.guide[id]
  if (!entry) return
  modal(escape(entry.title), '<img class="guide-example" src="/photo/' + entry.image + '" alt="Example ' + escape(entry.title) + ' photo"><p class="muted">' + escape(entry.hint) + '</p><div class="dialog-actions">' +
    action('photo','Capture photo','camera','primary','data-role="' + id + '"') +
    (state.sample ? action('sample-retake','Use sample retake','image','outline','data-role="' + id + '"') : '') + '</div>')
}

function showTranscript() {
  const options = '<div class="dialog-actions">' + action('upload-transcript','Import transcript','file-text','outline') +
    action('import-audio','Import recording','upload','outline', busy || recording ? 'disabled' : '') +
    action('add-message','Add email or message','mail','outline') +
    [1,2,3].map(id => action('sample-transcript','Sample ' + id,null,'outline','data-id="' + id + '"')).join('') + '</div>'
  const text = state.segments.filter(segment => !segment.reference).map(segment => segment.speaker + ': ' + segment.text).join('\n')
  modal('Conversation transcript', '<p class="muted">Import a Reonic transcript or paste notes with one speaker per line.</p>' + options +
    '<form id="transcript-form"><label class="field">Transcript<textarea name="transcript" rows="9" placeholder="Homeowner: We would like solar and a wallbox.">' + escape(text) + '</textarea></label><button class="btn primary" type="submit">Analyze transcript</button></form>')
}

// `slot` is set when the user adds a photo from a checklist item: the photo then goes to that slot.
function focusRole(nextRole, slot, library = false, originalId = '') {
  const field = activeFields().find(item => item.id === slot)
  role = nextRole || Object.keys(boot.guide).find(key => boot.guide[key].field === field?.title) || ''
  targetSlot = slot || ''
  retakeOf = originalId
  if (dialog.open) dialog.close()
  if (library) { $('#photos-input').click(); return }
  const visitId = state.id, expected = role, photoSlot = targetSlot
  showGuidedCamera({
    instructions: expected === 'meter' ? 'Keep the 1.8.0 display and meter number inside the guide.' : boot.guide[expected]?.title,
    capture: file => { if (state.id === visitId) void addPhotos([file], expected, photoSlot, false, originalId) },
    library: () => $('#photos-input').click(),
    native: () => $('#photo-input').click(),
    findSubject: boot.visionAvailable && navigator.onLine ? image => request('/api/photo-frame', { image, expected }) : null,
  })
}

async function analyzeTranscript(segments) {
  state.segments = segments
  state.extracted = null
  save()
  if (!boot.connected || !segments.length) return render()
  const visitId = state.id
  busy = 'Analyzing transcript…'
  if (pipeline) pipeline.transcript = 'working'
  render()
  try {
    const extraction = await request('/api/analyze-transcript', { segments, ...visitContext() })
    if (state.id === visitId && state.segments === segments) state.extracted = extraction
  } catch (error) {
    notify(error.message + ' Local transcript analysis is available.')
  } finally {
    busy = ''
    if (pipeline) pipeline.transcript = 'done'
    save()
    render()
  }
}

// A complete test visit in one step: a real Reonic conversation, our photo picks for it, and the
// answer key it is scored against. With a vision key the photos go through the live photo step;
// without one they use our hand-written labels.
async function loadCase(number) {
  if (recording || busy) return notify('Finish the current capture first.')
  let visit
  try { visit = await request('/api/case/' + number) } catch (error) { return notify(error.message) }
  clearAudio()
  // Named like the demo dialog names it, so the record and the dialog agree.
  state = { ...blank(), name: 'Visit ' + number + ' · ' + (DEMO_CASES[number] || visit.name.replace(/^First appointment - /, '')), place: '', caseId: visit.id }
  pipeline = { running: true, photos: { done: 0, total: visit.photos.length }, transcript: null }
  changed = new Set()
  save()
  dialog.close()
  navigate('visit')
  const visitId = state.id
  const photoStep = (async () => {
    if (!boot.visionAvailable) {
      state.photos = visit.photos.map(photo => labelledPhoto(photo.index)).filter(Boolean)
      pipeline.photos.done = visit.photos.length
      return
    }
    const files = await Promise.all(visit.photos.map(async photo => new File([await (await fetch('/photo/' + photo.index)).blob()], photo.file, { type: 'image/jpeg' })))
    if (state.id === visitId) await addPhotos(files, '', '', true)
  })()
  await Promise.all([photoStep, analyzeTranscript(visit.segments)])
  if (state.id !== visitId) return
  pipeline.running = false
  changed = new Set()
  lastSignature = null
  save()
  render()
}

function updateTimer() {
  if (!recording) return
  const elapsed = Math.floor((Date.now() - startedAt) / 1000)
  const display = String(Math.floor(elapsed / 60)).padStart(2,'0') + ':' + String(elapsed % 60).padStart(2,'0')
  document.querySelectorAll('[data-timer]').forEach(element => { element.textContent = display })
}

async function startRecording() {
  if (recording || busy || !navigator.onLine) return
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    return notify('Microphone capture requires a supported browser on localhost or HTTPS.')
  }
  const visitId = state.id
  const live = $('#live-captions')?.checked
  // The record dialog asks for the language; the guided visit keeps it on the visit (English by default).
  const picker = $('#record-language')
  const language = picker ? picker.value : state.language || 'en'
  const id = uuid()
  let stream
  busy = 'Waiting for microphone permission…'
  render()
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    const media = new MediaRecorder(stream, { audioBitsPerSecond: 32000 })
    recorder = media
    const chunks = []
    askedQuestions.clear()
    setupVoiceMonitor(stream, id, language)
    media.addEventListener('dataavailable', event => {
      if (event.data.size) chunks.push(event.data)
    })
    media.addEventListener('stop', async () => {
      recording = false
      liveVoice?.voice.close()
      try { recognition?.stop() } catch {}
      recognition = null; clearInterval(timer); closeVoiceMonitor()
      stream.getTracks().forEach(track => track.stop())
      const audio = new Blob(chunks, { type: media.mimeType || chunks[0]?.type || 'audio/webm' })
      if (state.id !== visitId) return
      busy = ''
      if (audio.size) await addRecording(audio, { id, language, duration: Math.round((Date.now() - startedAt) / 1000) })
      else { render(); notify('The microphone did not produce an audio recording.') }
    })
    startedAt = Date.now()
    media.start(1000)
    recording = true
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (live && Recognition) {
      recognition = new Recognition()
      recognition.continuous = true
      recognition.interimResults = false
      recognition.lang = language === 'de' ? 'de-DE' : 'en-GB'
      recognition.onresult = event => {
        if (!recording || state.id !== visitId || speakingQuestion || liveVoice?.ready) return
        const newLines = Array.from(event.results).slice(event.resultIndex).filter(result => result.isFinal)
        if (!newLines.length) return
        state.segments = [...state.segments, ...newLines.map(result => ({ recordingId: id, provisional: true, speaker:'Unidentified speaker', timeSeconds:(Date.now()-startedAt)/1000, text:result[0].transcript }))]
        state.extracted = null
        save()
        render()
      }
      recognition.onerror = () => notify('Live captions are unavailable. Audio is still recording.')
      try { recognition.start() } catch { notify('Live captions did not start. Audio is still recording.') }
    }
    dialog.close()
    timer = setInterval(updateTimer, 1000)
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop())
    closeVoiceMonitor()
    notify(error.message || 'Unable to start the microphone.')
  } finally {
    busy = ''
    render()
  }
}

function stopRecording() {
  if (!recording) return
  recording = false
  liveVoice?.voice.close()
  try { recognition?.stop() } catch {}
  recognition = null
  clearInterval(timer)
  closeVoiceMonitor()
  busy = 'Saving recording…'
  recorder.stop()
  render()
}

async function addRecording(audio, options = {}) {
  const extension = audio.type.includes('mp4') ? 'm4a' : audio.type.includes('ogg') ? 'ogg' : 'webm'
  const capture = {
    id: options.id || uuid(),
    name: options.name || 'Visit recording ' + (state.recordings.length + 1),
    filename: options.name || 'reonic-visit-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + extension,
    language: options.language || '',
    duration: options.duration,
    audio, status: 'pending',
  }
  state.recordings = [capture, ...state.recordings]
  save()
  if (boot.transcription) await transcribeRecording(capture.id)
  else {
    capture.error = NOT_TRANSCRIBED
    save()
    render()
  }
}

const speechWords = text => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []

function removePromptAudio(segments, prompts, recordingId) {
  return segments.flatMap(segment => {
    let text = segment.text
    for (const prompt of prompts) {
      // Remove a recalled question from a recognition segment while retaining the reply.
      const words = speechWords(prompt.text)
      if (!words.length) continue
      const pattern = new RegExp('(?<![\\p{L}\\p{N}])' + words.join('[^\\p{L}\\p{N}]+') + '(?![\\p{L}\\p{N}])[?!.]?', 'iu')
      text = text.replace(pattern, '').trim()
    }
    return text ? [{ ...segment, text, recordingId }] : []
  })
}

async function transcribeRecording(id) {
  const capture = state.recordings.find(item => item.id === id)
  if (!capture || busy || recording) return
  const visitId = state.id
  capture.status = 'working'
  capture.error = ''
  busy = 'Transcribing ' + capture.name + '…'
  save()
  render()
  try {
    const maxSize = boot.transcription === 'openai' ? 25_000_000 : 80_000_000
    if (capture.audio.size > maxSize) throw new Error('This recording is too large to transcribe in one request. Keep the saved audio and import shorter clips.')
    const output = await request('/api/transcribe?language=' + encodeURIComponent(capture.language), capture.audio)
    if (state.id !== visitId) return
    const prompts = state.segments.filter(segment => segment.recordingId === id && segment.speaker === 'Copilot')
    const extracted = removePromptAudio(output.segments || [], prompts, id)
    if (!extracted.length) throw new Error('No clear speech was detected. The saved audio and any live captions are still available.')
    const replacements = [...extracted, ...prompts].sort((a,b) => (a.timeSeconds ?? 0) - (b.timeSeconds ?? 0))
    const first = state.segments.findIndex(segment => segment.recordingId === id)
    const earlier = first < 0 ? state.segments : state.segments.slice(0, first)
    const later = first < 0 ? [] : state.segments.slice(first).filter(segment => segment.recordingId !== id)
    capture.transcript = replacements
    capture.status = 'ready'
    busy = ''
    await analyzeTranscript([...earlier, ...replacements, ...later])
    notify('Transcript ready. Open Conversation to review it.')
  } catch (error) {
    if (state.id !== visitId) return
    // The reason goes to the console; people get one plain sentence, the same everywhere.
    console.warn('Transcription failed:', error.message)
    capture.status = 'error'
    capture.error = NOT_TRANSCRIBED
    notify(NOT_TRANSCRIBED)
  } finally {
    if (state.id === visitId) {
      busy = ''
      save()
      render()
    }
  }
}

function setupVoiceMonitor(stream, recordingId, language) {
  voiceMonitor = { stream, recordingId, language, quietSince: 0, context: null, analyser: null }
  const Audio = window.AudioContext || window.webkitAudioContext
  if (!Audio) return
  try {
    const context = new Audio()
    voiceMonitor.context = context
    const analyser = context.createAnalyser()
    analyser.fftSize = 512
    context.createMediaStreamSource(stream).connect(analyser)
    voiceMonitor.analyser = analyser
    voiceMonitor.samples = new Float32Array(analyser.fftSize)
    context.resume().then(() => {
      if (recording && voiceMonitor?.context === context && view === 'visit') render()
    }).catch(() => {})
    voiceMonitor.timer = setInterval(checkForPause, 100)
  } catch {
    voiceMonitor.context?.close().catch(() => {})
    voiceMonitor.analyser = null
  }
}

function closeVoiceMonitor() {
  cancelQuestion()
  if (!voiceMonitor) return
  clearInterval(voiceMonitor.timer)
  voiceMonitor.context?.close().catch(() => {})
  voiceMonitor = null
}

function checkForPause() {
  if (!queuedQuestion || !voiceMonitor?.analyser) return
  if (Date.now() > queuedQuestion.expires) {
    queuedQuestion = null
    render()
    return notify('No pause detected. Tap again when you want the copilot to ask.')
  }
  if (voiceMonitor.context.state !== 'running') return
  const { analyser, samples } = voiceMonitor
  analyser.getFloatTimeDomainData(samples)
  const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)
  if (rms >= .012) voiceMonitor.quietSince = 0
  else if (!voiceMonitor.quietSince) voiceMonitor.quietSince = Date.now()
  else if (Date.now() - voiceMonitor.quietSince >= 1500) {
    const question = queuedQuestion
    queuedQuestion = null
    const current = nextQuestion()
    if (current?.id === question.id) speakQuestion(question)
    else { render(); notify('The checklist was updated while the copilot waited.') }
  }
}

function speakQuestion(question) {
  if (!recording || !voiceMonitor || !window.speechSynthesis) return
  const { recordingId, language } = voiceMonitor
  const utterance = new SpeechSynthesisUtterance(question.text)
  utterance.lang = language === 'de' ? 'de-DE' : 'en-GB'
  speakingQuestion = question
  utterance.onstart = () => {
    if (speakingQuestion !== question) return
    askedQuestions.add(question.id)
    state.segments.push({ recordingId, speaker: 'Copilot', text: question.text, timeSeconds: (Date.now() - startedAt) / 1000, reference: question.field })
    save()
  }
  const finish = () => {
    if (speakingQuestion !== question) return
    speakingQuestion = null
    render()
  }
  utterance.onend = finish
  utterance.onerror = () => {
    if (speakingQuestion === question) notify('The browser could not speak. You can read the question on screen.')
    finish()
  }
  speechSynthesis.speak(utterance)
  render()
}

function cancelQuestion() {
  queuedQuestion = null
  if (!speakingQuestion) return
  speakingQuestion = null
  window.speechSynthesis?.cancel()
}

function confirmLiveVoice() {
  if (liveVoice || !recording) return
  if (!boot.realtime.available) {
    return modal('Enable WebRTC live voice', '<p class="muted">Set a project API key as <code>REONIC_REALTIME_API_KEY</code> in the server’s private <code>.env</code> file, then restart with <code>npm start</code>. Local recording remains available.</p>')
  }
  if (!window.RTCPeerConnection) return notify('This browser does not support WebRTC audio.')
  modal('Join the conversation', '<p class="muted">With everyone’s agreement, connect the live microphone to OpenAI for transcription. Your device reads checklist questions aloud. Live transcription uses API credit.</p>' +
    '<p class="muted">A live session can run for up to ' + boot.realtime.seconds + ' seconds. You can leave it while the visit recording continues.</p><div class="dialog-actions">' +
    action('start-live', 'Connect live voice', 'headphones', 'primary') + '</div>')
}

function startLiveVoice() {
  if (liveVoice || !recording || !voiceMonitor?.stream) return
  cancelQuestion()
  const live = { ready: false, auto: false, hearing: false, cooldownUntil: 0, starts: new Map() }
  liveVoice = live
  try {
    live.voice = realtimeVoice({
      stream: voiceMonitor.stream,
      visitId: state.id,
      language: voiceMonitor.language,
      onEvent: event => handleLiveEvent(live, event),
      onClose: reason => {
        if (liveVoice !== live) return
        clearTimeout(live.timer)
        clearTimeout(live.turn?.timeout)
        clearTimeout(live.captionTimer)
        liveVoice = null
        if (live.turn) window.speechSynthesis?.cancel()
        if (reason && recording) notify(reason + ' Your local recording continues.')
        if (recording) render()
      },
    })
  } catch (error) {
    liveVoice = null
    return notify(error.message)
  }
  dialog.close()
  render()
  void live.voice.connect()
}

function appendLiveLine(speaker, text, timeSeconds, properties = {}) {
  if (!recording || !voiceMonitor || !text?.trim()) return
  state.segments = [...state.segments, { recordingId: voiceMonitor.recordingId, provisional: true, speaker, text: text.trim(), timeSeconds, ...properties }]
  state.extracted = null
  save()
}

function scheduleLiveQuestion(live, delay = 800) {
  clearTimeout(live.timer)
  if (!live.queued || live.hearing || live.pending || live.turn) return
  const remainingCooldown = live.queued.automatic ? live.cooldownUntil - Date.now() : 0
  live.timer = setTimeout(() => {
    if (liveVoice !== live || live.hearing || live.pending || live.turn || !live.queued) return
    let question = live.queued
    live.queued = null
    if (!openQuestions(question.repeat).some(item => item.id === question.id)) {
      if (!question.automatic) {
        render()
        return notify('That checklist question is already covered.')
      }
      question = nextQuestion()
      if (!question) return render()
    }
    speakLiveQuestion(live, question)
  }, Math.max(delay, remainingCooldown))
}

function queueHandsFreeQuestion(live) {
  if (!live.auto || !live.lastText || live.queued || live.turn) return
  const question = nextQuestion()
  if (question) {
    live.queued = { ...question, automatic: true }
    scheduleLiveQuestion(live)
  }
}

function speakLiveQuestion(live, question) {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
    live.auto = false
    live.playbackFailed = true
    render()
    return
  }
  const utterance = new SpeechSynthesisUtterance(question.text)
  utterance.lang = voiceMonitor.language === 'de' ? 'de-DE' : 'en-GB'
  const turn = { question }
  live.turn = turn
  live.playbackFailed = false
  utterance.onstart = () => {
    if (liveVoice !== live || live.turn !== turn) return
    turn.spokenAt = (Date.now() - startedAt) / 1000
    live.cooldownUntil = Date.now() + 10_000
  }
  utterance.onboundary = event => {
    if (liveVoice === live && live.turn === turn) turn.spoken = question.text.slice(0, event.charIndex).trimEnd()
  }
  utterance.onend = () => {
    if (liveVoice !== live || live.turn !== turn) return
    clearTimeout(turn.timeout)
    live.turn = null
    askedQuestions.add(question.id)
    live.lastQuestion = question
    appendLiveLine('Copilot', question.text, turn.spokenAt ?? (Date.now() - startedAt) / 1000, { reference: question.field })
    report('/api/live-turn', { kind: 'question', model: 'device-speech', instructions: question.field, text: question.text,
      status: 'completed', questionId: question.id })
    render()
  }
  const failed = () => {
    if (liveVoice !== live || live.turn !== turn) return
    clearTimeout(turn.timeout)
    live.turn = null
    live.auto = false
    live.playbackFailed = true
    speechSynthesis.cancel()
    render()
  }
  utterance.onerror = failed
  turn.timeout = setTimeout(failed, 20_000)
  speechSynthesis.speak(utterance)
  render()
}

function cancelLiveQuestion(live) {
  clearTimeout(live.timer)
  live.queued = null
  if (live.turn) {
    const { timeout, question, spoken, spokenAt } = live.turn
    clearTimeout(timeout)
    live.turn = null
    window.speechSynthesis?.cancel()
    if (spoken) appendLiveLine('Copilot', spoken, spokenAt, { interrupted: true, reference: question.field })
    if (spokenAt != null) report('/api/live-turn', { kind: 'question', model: 'device-speech', instructions: question.field,
      text: spoken, status: 'interrupted', questionId: question.id })
  }
  render()
}

function handleLiveEvent(live, event) {
  if (liveVoice !== live) return
  switch (event.type) {
    case 'session.created':
      live.ready = true
      break
    case 'input_audio_buffer.speech_started':
      clearTimeout(live.timer)
      live.hearing = true
      if (live.turn) cancelLiveQuestion(live)
      live.starts.set(event.item_id, (Date.now() - startedAt) / 1000)
      break
    case 'input_audio_buffer.speech_stopped':
      live.hearing = false
      if (live.lastTranscribedItem === event.item_id) {
        scheduleLiveQuestion(live)
        break
      }
      live.pending = event.item_id
      clearTimeout(live.captionTimer)
      live.captionTimer = setTimeout(() => {
        if (liveVoice !== live || live.pending !== event.item_id) return
        live.pending = null
        scheduleLiveQuestion(live)
        render()
      }, 3500)
      break
    case 'conversation.item.input_audio_transcription.completed':
    case 'conversation.item.input_audio_transcription.failed': {
      live.lastTranscribedItem = event.item_id
      if (live.pending === event.item_id) {
        live.pending = null
        clearTimeout(live.captionTimer)
      }
      if (event.transcript?.trim()) {
        report('/api/live-turn', { kind: 'transcript', model: 'gpt-transcribe', text: event.transcript, usage: event.usage, status: 'completed' })
        live.lastText = event.transcript
        appendLiveLine('Unidentified speaker', event.transcript, live.starts.get(event.item_id) ?? (Date.now() - startedAt) / 1000)
        result = review(activeFields(), state)
        queueHandsFreeQuestion(live)
      }
      live.starts.delete(event.item_id)
      scheduleLiveQuestion(live)
      break
    }
    case 'error':
      cancelLiveQuestion(live)
      notify(event.error?.message || 'The live session returned an error.')
      break
    default:
      return
  }
  render()
}

async function photoData(file) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1920 / Math.max(image.width,image.height))
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.drawImage(image,0,0,canvas.width,canvas.height)
    const size = 96
    const thumbnail = document.createElement('canvas')
    thumbnail.width = thumbnail.height = size
    const sample = thumbnail.getContext('2d', { willReadFrequently: true })
    sample.drawImage(canvas,0,0,size,size)
    const pixels = sample.getImageData(0,0,size,size).data
    const luminance = Array.from({ length: size * size }, (_,i) => .2126 * pixels[i*4] + .7152 * pixels[i*4+1] + .0722 * pixels[i*4+2])
    const mean = luminance.reduce((sum,x) => sum+x,0) / luminance.length
    let edges = 0
    for (let i = size + 1; i < luminance.length - size - 1; i++) {
      edges += (4*luminance[i] - luminance[i-1] - luminance[i+1] - luminance[i-size] - luminance[i+size]) ** 2
    }
    const issues = []
    if (mean < 35) issues.push({ en:'The image is very dark. Add light and retake the photo.', de:'Das Bild ist sehr dunkel. Mit mehr Licht erneut fotografieren.' })
    else if (edges / luminance.length < 16) issues.push({ en:'The image has very little detail. Focus on the subject and retake.', de:'Das Bild zeigt wenige Details. Motiv scharfstellen und erneut fotografieren.' })
    return { url: canvas.toDataURL('image/jpeg',.88), quality: issues }
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function analyzeCapturedPhoto(image, expected) {
  if (photoChecks.has(image.id)) return
  photoChecks.add(image.id)
  image.review = { status: 'pending', slots: [] }
  refreshPhotoProgress(image)
  try {
    image.review = await request('/api/analyze-photo', { image: image.url, expected: expected || null, ...visitContext() })
    image.role = image.review.role || expected
    if (image.review.findings?.caption) image.name = image.review.findings.caption
  } catch (error) {
    image.review = { status: 'unavailable', slots: [], quality: [unavailablePhotoReview] }
    console.warn('Photo analysis failed:', error.message)
  } finally {
    photoChecks.delete(image.id)
  }
}

function investigateContextPhoto(image) {
  const findings = image.review?.findings
  if (Array.isArray(findings?.visibleText) && image.role !== 'meter' && (contextPhoto(image) || !findings.visibleText.length)) void investigatePhoto(image)
}

async function savePhoto(image) {
  const visitId = state.id
  photoSaves.set(image.id, 'saving')
  refreshPhotoProgress(image)
  const saved = await save()
  const current = state.id === visitId && state.photos.includes(image)
  if (saved || !current) photoSaves.delete(image.id)
  else photoSaves.set(image.id, 'error')
  if (current) refreshPhotoProgress(image)
  return Boolean(saved && current)
}

async function checkSavedPhoto(image, expected) {
  const visitId = state.id
  await analyzeCapturedPhoto(image, expected)
  if (state.id !== visitId || !state.photos.includes(image)) return false
  const saved = await savePhoto(image)
  if (saved) investigateContextPhoto(image)
  if (dialog.open && dialog.querySelector('[data-photo-progress]')?.dataset.photoProgress === image.id) {
    dialog.querySelector('[data-photo-meter-text]').innerHTML = meterTextPanel(image)
  }
  return saved
}

async function addPhoto(file, expected, slot = '', quiet = false, originalId = '') {
  const visitId = state.id
  let image
  try {
    const { url, quality } = await photoData(file)
    if (visitId !== state.id) return
    image = {
      url, id: uuid(), name: file.name, file: file.name, role: expected,
      ...(slot ? { contextSlot: slot } : {}),
      ...(originalId ? { retakeOf: originalId, ...(slot ? { retakeSlot: slot } : {}) } : {}),
      review: quality.length
        ? { status: 'retake', slots: [], quality }
        : { status: 'unavailable', slots: [], quality: [unavailablePhotoReview] },
    }
    const label = labelByFile[file.name]
    if (!boot.visionAvailable && label) {
      // Offline stand-in for the vision model: our hand-written labels for the Reonic challenge photos,
      // used only when the upload keeps its original file name. Treated like the demo's labelled examples.
      Object.assign(image, { sample: true, labelled: true, name: boot.guide[label.role]?.title || label.slots[0] || 'Site photo', role: label.role || expected, facts: label.facts, slotTitles: label.slots, quality: [...quality, ...label.quality] })
      delete image.review
    }
    if (boot.visionAvailable && !quality.length) image.review = { status: 'pending', slots: [] }
    if (slot && !boot.visionAvailable && !originalId && !reviewedPhotoSlots(image).length && image.review?.status !== 'retake' && !(image.sample && image.quality?.length)) image.confirmedSlots = [slot]
    state.photos = [image, ...state.photos]
    if (!await savePhoto(image)) return
    if (!quiet) notify('Photo saved.')
    if (image.review?.status === 'pending' && !await checkSavedPhoto(image, expected)) return
    const reason = photoReviewReason(image)
    if (!quiet && reason) notify({
      en: 'Photo saved. ' + reason.en,
      de: 'Foto gespeichert. ' + (reason.de || reason.en),
    })
  } catch {
    notify(image ? 'Could not finish saving this photo.' : '“' + file.name + '” could not be opened. Try a JPEG, PNG or WebP file.')
  }
}

// Unsorted photos go in together. Three run at a time, and the pipeline panel shows the progress.
async function addPhotos(files, expected = '', slot = '', partOfVisit = false, originalId = '') {
  if (!files.length) return
  if (files.length === 1 && !partOfVisit) return addPhoto(files[0], expected, slot, false, originalId)
  const visitId = state.id
  if (!partOfVisit) {
    pipeline = { running: true, photos: { done: 0, total: files.length }, transcript: null }
    changed = new Set()
  }
  const batch = pipeline
  render()
  const queue = [...files]
  const worker = async () => {
    while (queue.length && state.id === visitId) {
      await addPhoto(queue.shift(), expected, slot, true, originalId)
      batch.photos.done++
      if (state.id === visitId) render()
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, files.length) }, worker))
  if (state.id !== visitId) return
  if (!partOfVisit) {
    batch.running = false
    const open = state.photos.filter(image => photoReviewReason(image) && !image.confirmedSlots?.length).length
    notify(open ? 'Photo review finished. Open Photos to see saved images and follow-ups.' : 'Photo review finished. Open Photos to see saved images.')
  }
  render()
}

async function loadEvaluation(useModel = false) {
  if (useModel) {
    busy = 'Generating and scoring 24 model-written visits…'
    render()
  }
  try {
    if (useModel) modelEvaluation = await request('/api/model-evaluation', {})
    else evaluation = await request('/api/evaluation')
  } catch (error) {
    notify(error.message)
  } finally {
    if (useModel) busy = ''
    if (view === 'evaluation') render()
  }
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]')
  if (!button || button.disabled || !boot) return
  const { action: kind, id, role: photoRole } = button.dataset
  if (kind === 'spatial') tellParent('space')
  if (await homeAction(kind, button, ctx) || await guideAction(kind, button, ctx) || await customerAction(kind, button, ctx)) return
  if (kind === 'close') dialog.close()
  if (kind === 'new') {
    if (recording || busy) return notify('Finish the current capture first.')
    return void homeAction('new-customer', button, ctx)
    modal('New site visit', '<form id="new-form"><p class="muted">This replaces the visit currently stored on this device.</p><label class="field">Visit name<input name="name" placeholder="e.g. Weber residence" required></label><label class="field">Location<input name="place" placeholder="e.g. Munich, Germany"></label><div class="dialog-actions"><button class="btn primary">Create visit</button>' + action('reset-demo','Load demo',null,'outline') + '</div></form>' +
      '<div class="test-visits"><h3>Run a complete test visit</h3><p class="muted">A real Reonic conversation with our photo picks. Photos and transcript go through the whole pipeline' + (boot.connected ? ' with the model.' : ' with the local rules and photo labels.') + '</p><div class="dialog-actions">' +
      [['1','Heat pump and PV'],['2','PV, battery and heat pump'],['3','Oil heating to heat pump']].map(([number, label]) => action('load-case', 'Visit ' + number + ' · ' + label, 'play', 'outline', 'data-id="' + number + '"')).join('') + '</div></div>')
  }
  if (kind === 'reset-demo') {
    state = blank(true)
    pipeline = null
    clearAudio()
    save()
    dialog.close()
    navigate('visit')
  }
  if (kind === 'record') {
    const supportsLive = window.SpeechRecognition || window.webkitSpeechRecognition
    modal('Start visit recording', '<p class="muted">Confirm everyone present has agreed to the recording before continuing.</p>' +
      '<label class="field">Spoken language<select id="record-language"><option value="en">English</option><option value="de">Deutsch</option><option value="">Detect from recording</option></select></label>' +
      (supportsLive ? '<label class="field inline"><input id="live-captions" type="checkbox"> Enable optional live captions through the browser’s speech service</label>' : '') +
      '<p class="muted">' + (boot.transcription === 'local' ? 'The app transcribes the saved audio on this computer when you stop.'
        : boot.transcription === 'openai' ? 'The app sends the saved audio to OpenAI for transcription when you stop.'
          : 'Audio will be saved for playback. Connect a transcription engine to create the transcript, or enable browser live captions if offered.') + '</p>' +
      action('start-mic','Everyone agrees. Start recording','mic','primary'))
  }
  if (kind === 'start-mic') {
    button.disabled = true
    await startRecording()
    if (button.isConnected) button.disabled = false
  }
  if (kind === 'stop') stopRecording()
  if (kind === 'connect-live') confirmLiveVoice()
  if (kind === 'start-live') startLiveVoice()
  if (kind === 'disconnect-live') liveVoice?.voice?.close()
  if (kind === 'queue-live-question' && liveVoice?.ready) {
    liveVoice.queued = nextQuestion()
    scheduleLiveQuestion(liveVoice)
    render()
  }
  if (kind === 'play-question-now' && liveVoice?.ready && !liveVoice.hearing && !liveVoice.pending && !liveVoice.turn) {
    const question = nextQuestion()
    if (question) speakLiveQuestion(liveVoice, question)
  }
  if (kind === 'repeat-live-question' && liveVoice?.ready && !liveVoice.turn && !liveVoice.queued) {
    const question = openQuestions(true).find(item => item.id === liveVoice.lastQuestion?.id)
    if (question) {
      liveVoice.queued = { ...question, repeat: true }
      scheduleLiveQuestion(liveVoice)
      render()
    }
  }
  if (kind === 'cancel-live-question' && liveVoice) cancelLiveQuestion(liveVoice)
  if (kind === 'toggle-live-auto' && liveVoice?.ready) {
    liveVoice.auto = !liveVoice.auto
    if (!liveVoice.auto && liveVoice.queued?.automatic) {
      liveVoice.queued = null
      clearTimeout(liveVoice.timer)
    }
    if (liveVoice.auto) queueHandsFreeQuestion(liveVoice)
    render()
  }
  if (kind === 'next-question') {
    const next = nextQuestion()
    if (next && !window.speechSynthesis) notify('Speech is unavailable in this browser. You can read the question on screen.')
    else if (next && voiceMonitor?.analyser && voiceMonitor.context.state === 'running') {
      voiceMonitor.quietSince = 0
      queuedQuestion = { ...next, expires: Date.now() + 15000 }
      render()
    } else if (next) {
      speakQuestion(next)
    }
  }
  if (kind === 'cancel-question') { cancelQuestion(); render() }
  if (kind === 'import-audio') {
    if (busy || recording) return notify('Finish the current capture first.')
    $('#audio-input').click()
  }
  if (kind === 'retry-audio') await transcribeRecording(id)
  if (kind === 'recording-transcript') showRecordingTranscript(id)
  if (kind === 'photo' || kind === 'import-photos') {
    if (busy) return notify('Finish the current analysis first.')
    focusRole(photoRole, button.dataset.slot, kind === 'import-photos')
  }
  if (kind === 'retake-photo') {
    const image = state.photos.find(photo => photo.id === id)
    if (!image) return
    const slot = image.retakeSlot || image.contextSlot || reviewedPhotoSlots(image)[0] ||
      activeFields().find(field => field.type === 'Image' && field.title === boot.guide[image.role]?.field)?.id
    focusRole(image.role, slot, false, image.id)
  }
  if (kind === 'load-case') await loadCase(id)
  if (kind === 'dismiss-pipeline') { pipeline = null; render() }
  if (kind === 'dismiss-changes') { changed = new Set(); render() }
  if (kind === 'resolve') {
    // Settle a conflict with one tap: the chosen answer becomes the consultant's decision.
    const option = result.items.find(item => item.id === id)?.options?.[Number(button.dataset.option)]
    if (option) { state.edits[id] = option.values; save(); render() }
  }
  if (kind === 'accept') {
    const item = result.items.find(item => item.id === id)
    if (item?.values.length) { state.edits[id] = item.values; save(); render() }
  }
  if (kind === 'export-json') showExport()
  if (kind === 'download-json') downloadExport()
  if (kind === 'copy-json') {
    try { await navigator.clipboard.writeText($('#export-json').textContent); notify('Checklist JSON copied.') } catch { notify('Select the text and copy it with Ctrl/Cmd+C.') }
  }
  if (kind === 'import-checklist') showChecklistPicker()
  if (kind === 'upload-checklist') $('#checklist-input').click()
  if (kind === 'sample-checklist' || kind === 'default-checklist') {
    try {
      state.checklist = kind === 'default-checklist' ? null : await request('/api/checklist/electrical')
      state.edits = {}
      state.extracted = null
      save()
      dialog.close()
      navigate('checklist')
      notify(kind === 'default-checklist' ? 'Back to the example checklist.' : 'Electrical pre-check loaded. The same pipeline fills it.')
      if (boot.connected && state.segments.length) await analyzeTranscript(state.segments)
    } catch (error) { notify(error.message) }
  }
  if (kind === 'add-message') showMessageForm()
  if (kind === 'guide') showGuide(photoRole)
  if (kind === 'sample-retake') {
    const image = retakes[photoRole]
    state.photos = [image, ...state.photos.filter(photo => photo.id !== image.id)]
    save()
    dialog.close()
    render()
    notify(image.quality[0] || 'Sample retake added. Checklist updated.')
  }
  if (kind === 'photo-detail') showPhotoDetail(id)
  if (kind === 'retry-photo-check' || kind === 'retry-photo-save') {
    const image = state.photos.find(photo => photo.id === id)
    if (!image || photoChecks.has(id) || photoSaves.get(id) === 'saving') return
    if (kind === 'retry-photo-save' && !await savePhoto(image)) return
    if (kind === 'retry-photo-check' || image.review?.status === 'pending') await checkSavedPhoto(image, image.role)
    else investigateContextPhoto(image)
  }
  if (kind === 'investigate-photo') {
    const image = state.photos.find(photo => photo.id === id)
    if (image) await investigatePhoto(image)
  }
  if (kind === 'photo-sources') {
    const heading = dialog.querySelector('[data-photo-source-start]')
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: 'start' })
  }
  if (kind === 'meter-text-review') {
    const image = state.photos.find(photo => photo.id === id)
    const { key, choice } = button.dataset
    if (image?.review?.meterText?.[key]?.status !== 'review' || !['yes', 'no'].includes(choice)) return
    image.meterTextReview = { ...image.meterTextReview, [key]: choice }
    save()
    render()
    showPhotoDetail(id)
  }
  if (kind === 'photo-planning-review') {
    const image = state.photos.find(photo => photo.id === id)
    const { index, choice } = button.dataset
    const concern = image?.infrastructureReview?.concerns?.[Number(index)]
    if (!concern || !['yes', 'no'].includes(choice)) return
    image.infrastructureDecisions = { ...image.infrastructureDecisions, [planningDecisionKey(concern)]: choice }
    save()
    render()
    showPhotoDetail(id)
  }
  if (kind === 'remove-photo') {
    photoSaves.delete(id)
    state.photos = state.photos.filter(image => image.id !== id)
    save()
    dialog.close()
    render()
  }
  if (kind === 'reminder') {
    const item = result.actions.find(item => item.id === id)
    if (!item) return
    if (item.photoId) return showPhotoDetail(item.photoId)
    modal('<span' + localized(item.title) + '</span>', '<p class="muted"' + localized(item.description) + '</p>' + orderTag(item) + evidence(item.evidence) + evidence(item.also) +
      '<div class="dialog-actions">' + (item.role ? action('guide','View photo guide','image','primary','data-role="' + item.role + '"') : action('confirm','Mark reviewed','check','primary','data-id="' + escape(id) + '"')) +
      (item.id === 'timeline' || item.id === 'person' ? action('transcript','Open transcript','file-text','outline') : '') + '</div>')
  }
  if (kind === 'confirm') {
    state.confirmed = [...new Set([...state.confirmed,id])]
    save()
    dialog.close()
    render()
  }
  if (kind === 'transcript') showTranscript()
  if (kind === 'upload-transcript') $('#transcript-input').click()
  if (kind === 'sample-transcript') {
    if (busy || recording) return notify('Finish the current capture first.')
    try {
      const { segments } = await request('/api/transcript/' + id)
      dialog.close()
      await analyzeTranscript(segments)
      notify('Sample transcript loaded.')
    } catch (error) { notify(error.message) }
  }
  if (kind.startsWith('filter-')) {
    filter = kind.slice(7)
    render()
    document.querySelector('[data-action="' + kind + '"]')?.focus()
  }
  if (kind === 'print') window.print()
  if (kind === 'copy-email') {
    const draft = document.querySelector('.email-draft')
    try {
      await navigator.clipboard.writeText(draft.value)
      notify(language === 'de' ? 'Entwurf kopiert.' : 'Draft copied.')
    } catch {
      draft.select()
      notify(language === 'de' ? 'Text markiert: mit Strg/Cmd+C kopieren.' : 'Text selected: copy it with Ctrl/Cmd+C.')
    }
  }
  if (kind === 'edit') {
    const field = result.items.find(item => item.id === id)
    if (!field) return
    const options = field.parts?.map(part => part.text) || []
    const control = options.length && field.type === 'Checkbox' ?
      options.map(option => '<label class="field inline"><input type="checkbox" name="value" value="' + escape(option) + '"' + (field.values.includes(option) ? ' checked' : '') + '>' + escape(option) + '</label>').join('') :
      options.length && field.type === 'Radio' ?
        '<label class="field">Answer<select name="value"><option value="">Use extracted evidence</option>' + options.map(option => '<option' + (field.values.includes(option) ? ' selected' : '') + '>' + escape(option) + '</option>').join('') + '</select></label>' :
        '<label class="field">Answer<textarea name="value" rows="3">' + escape(field.values[0]) + '</textarea></label>'
    modal('Correct ' + escape(field.title.toLowerCase()), '<form id="edit-form" data-id="' + id + '">' + control +
      (field.title === 'Roof pitch' ? '<label class="field">Pitch source<select name="pitchSource" required><option value="">Choose source</option><option value="plan">Building plan</option><option value="measurement">Consultant measurement</option></select></label><label class="field">Plan reference or measurement note<input name="pitchReference" required maxlength="300" placeholder="e.g. roof plan sheet 2, or inclinometer measurement"></label><p class="muted">Leave pitch empty when you only have an angled photo.</p>' : '') +
      '<div class="dialog-actions"><button class="btn primary">Save correction</button>' + (state.edits[id] ? action('reset-edit','Use extracted answer',null,'outline','data-id="' + id + '"') : '') + '</div></form>')
  }
  if (kind === 'reset-edit') {
    delete state.edits[id]
    save()
    dialog.close()
    render()
  }
  if (kind === 'evaluate-model' && !busy) await loadEvaluation(true)
  if (kind === 'retry-address' && !busy) await checkAddress(state.openData?.address || addressOf(state))
})

function clearAudio() {
  for (const url of audioUrls.values()) URL.revokeObjectURL(url)
  audioUrls.clear()
}

document.addEventListener('submit', async event => {
  event.preventDefault()
  const form = event.target
  const data = new FormData(form)
  if (await homeSubmit(form, data, ctx) || customerSubmit(form, data, ctx)) return
  if (form.id === 'new-form') {
    state = { ...blank(), name: data.get('name').trim() || 'New site visit', place: data.get('place').trim() || 'Location pending' }
    pipeline = null
    clearAudio()
    save()
    dialog.close()
    navigate('visit')
  }
  if (form.id === 'edit-form') {
    const values = data.getAll('value').map(value => value.trim()).filter(Boolean)
    if (result.items.find(item => item.id === form.dataset.id)?.title === 'Roof pitch' && values.length) {
      if (!['plan','measurement'].includes(data.get('pitchSource')) || !String(data.get('pitchReference') || '').trim()) return notify('Roof pitch needs a plan reference or a measurement note.')
      state.roofPitch = { value: values[0], source: data.get('pitchSource'), reference: String(data.get('pitchReference')).trim() }
    }
    if (values.length) state.edits[form.dataset.id] = values
    else delete state.edits[form.dataset.id]
    save()
    dialog.close()
    render()
  }
  if (form.id === 'photo-form') {
    const image = state.photos.find(photo => photo.id === form.dataset.id)
    const slot = data.get('slot')
    if (!image || !data.has('confirmed') || !activeFields().some(field => field.id === slot && field.type === 'Image')) return
    image.confirmedSlots = [slot]
    reportPhotoFeedback(image, [{ name: 'photo_slot_overridden', value: !image.review?.slots?.includes(slot), key: 'slot',
      comment: 'model: ' + (image.review?.status || 'none') + ' ' + (image.review?.role || '') + '; consultant chose ' + (boot.fields.find(field => field.id === slot)?.title || slot) }])
    save()
    dialog.close()
    render()
  }
  if (form.id === 'photo-readings-form') {
    const image = state.photos.find(photo => photo.id === form.dataset.id)
    if (!image || !data.has('confirmed')) return
    const readings = {}
    const suggestions = photoReadingSuggestions(image).filter(item => !(image.review?.meterText && item.key === 'meterReading'))
    for (const { key } of suggestions) {
      const value = readingValue(key, data.get(key))
      if (value) readings[key] = value
    }
    image.confirmedReadings = readings
    reportPhotoFeedback(image, suggestions.map(({ key, value }) => ({
      name: 'photo_reading_corrected', value: readings[key] !== value, key,
      comment: key + ': suggested ' + value + ', consultant ' + (readings[key] ? 'entered ' + readings[key] : 'left it empty'),
    })))
    save()
    dialog.close()
    render()
  }
  if (form.id === 'photo-context-form') {
    const image = state.photos.find(photo => photo.id === form.dataset.id)
    if (!image) return
    image.contextNote = String(data.get('note') || '').trim().slice(0, 1000)
    if (await save()) notify('Context note saved.')
    if (view === 'handover') render()
  }
  if (form.id === 'photo-context-link') {
    const image = state.photos.find(photo => photo.id === form.dataset.id), slot = data.get('slot')
    if (!image || slot && !activeFields().some(field => field.type === 'Image' && field.id === slot)) return
    if (slot) image.contextSlot = slot
    else delete image.contextSlot
    if (await save()) notify('Context link saved.')
    render()
  }
  if (form.id === 'transcript-form') {
    if (busy || recording) return notify('Finish the current capture first.')
    dialog.close()
    const raw = data.get('transcript')
    const spoken = state.segments.filter(segment => !segment.reference)
    const original = spoken.map(segment => segment.speaker + ': ' + segment.text).join('\n')
    // Emails and quoted reference lines are kept; only the spoken transcript is edited here.
    await analyzeTranscript(raw === original ? state.segments : [...parseTranscript(raw), ...state.segments.filter(segment => segment.reference)])
  }
  if (form.id === 'open-data-form') await checkAddress(data.get('address').trim())
  if (form.id === 'message-form') {
    if (busy || recording) return notify('Finish the current capture first.')
    dialog.close()
    const lines = data.get('message').split(/(?<=[.!?])\s+|\r?\n/).map(text => text.trim()).filter(Boolean)
    const from = data.get('from').trim() || 'Homeowner'
    await analyzeTranscript([...state.segments, ...lines.map(text => ({ timeSeconds: null, speaker: from, text, reference: 'Email' }))])
    const conflicts = result.items.filter(item => item.status === 'conflict').length
    notify(conflicts ? 'Message added. ' + conflicts + ' answer' + (conflicts === 1 ? '' : 's') + ' now disagree' + (conflicts === 1 ? 's' : '') + ' with another source.' : 'Message added as a source.')
    if (conflicts) { filter = 'conflict'; navigate('checklist') }
  }
})

for (const id of ['#photo-input', '#photos-input']) $(id).addEventListener('change', async event => {
  const files = [...event.target.files]
  event.target.value = ''
  if (files.length) closeGuidedCamera()
  await addPhotos(files, role, targetSlot, false, retakeOf)
})

$('#checklist-input').addEventListener('change', async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file) return
  try {
    const checklist = JSON.parse(await file.text())
    if (!flattenChecklist(checklist).some(field => ['Radio','Checkbox','Freetext','Image'].includes(field.type))) throw new Error('This file has no checklist blocks. Choose a Reonic checklist JSON.')
    state.checklist = { ...checklist, name: checklist.name || file.name.replace(/\.json$/i, '') }
    state.edits = {}
    state.extracted = null
    save()
    dialog.close()
    navigate('checklist')
    notify('Checklist loaded: ' + flattenChecklist(checklist).length + ' items.')
    if (boot.connected && state.segments.length) await analyzeTranscript(state.segments)
  } catch (error) { notify(error instanceof SyntaxError ? 'This file is not valid JSON.' : error.message) }
})

$('#transcript-input').addEventListener('change', async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file || busy || recording) return
  try {
    const raw = await file.text()
    let segments
    try { segments = /\.json$/i.test(file.name) ? JSON.parse(raw).segments : parseTranscript(raw) } catch { throw new Error('This file is not valid JSON. Choose a Reonic transcript JSON or a plain text file.') }
    if (!Array.isArray(segments) || !segments.every(segment => typeof segment?.text === 'string' && typeof segment?.speaker === 'string')) throw new Error('Choose a Reonic transcript JSON or a plain text file.')
    dialog.close()
    await analyzeTranscript(segments)
  } catch (error) { notify(error.message) }
})

$('#audio-input').addEventListener('change', async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file || busy || recording) return
  if (file.size === 0) return notify('This audio file is empty.')
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  const types = { webm: 'audio/webm', mp4: 'audio/mp4', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac' }
  const type = types[extension]
  if (!type) return notify('Choose a WebM, MP4, M4A, MP3, WAV, Ogg or FLAC recording.')
  if (dialog.open) dialog.close()
  await addRecording(new Blob([file], { type }), { name: file.name, language: state.language || '' })
})

window.addEventListener('hashchange', () => {
  $('#toast')?.classList.remove('shown')
  const target = location.hash.slice(1)
  if (target === 'priorities') {
    if (view !== 'visit') showView('visit')
    $('#priorities')?.scrollIntoView({ block: 'start' })
    return
  }
  if (!target || knownView(target.split('/')[0])) showView(target)
})

setupLanguage(next => {
  language = next
  if (state && view === 'handover') {
    const focused = document.activeElement?.matches('[data-ui-language]')
    render()
    if (focused) document.querySelector('[data-ui-language]')?.focus()
  }
})

requireConnection()
if (!embeddedVisit) retireOfflineWorkspace().catch(() => {})
try {
  boot = await request('/api/bootstrap')
  // Nothing saved yet: an empty, unnamed visit. The demo starts only from "See a demo".
  state = blank(false)
  if (embeddedVisit) {
    document.body.classList.add('embedded-visit')
    tellParent('ready')
  }
  state.recordings ||= []
  // People land on Home. A link straight to a page (#checklist) opens it when there is a record to show.
  if (embeddedVisit) render()
  else { view = 'home'; showView(location.hash.slice(1)) }
  if (embeddedVisit && view === 'evaluation') loadEvaluation()
  if (!embeddedVisit) {
    window.addEventListener('online', () => { refreshRecords(ctx); retryCustomerSaves(ctx) })
    window.addEventListener('focus', () => { retryCustomerSaves(ctx); if (view === 'customers') refreshRecords(ctx) })
  }
  window.addEventListener('beforeunload', event => {
    if (recording || hasPendingCustomerSave() || bridgeSaves.size) { event.preventDefault(); event.returnValue = '' }
  })
} catch (error) {
  main.textContent = 'Could not load the visit. ' + error.message
  main.setAttribute('aria-busy','false')
  window.addEventListener('online', () => location.reload(), { once: true })
}
