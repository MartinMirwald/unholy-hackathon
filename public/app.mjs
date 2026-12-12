import { requireConnection, retireOfflineWorkspace } from './online-workspace.mjs'
import { exportChecklist, flattenChecklist, labelledPhoto, parseTranscript, retakes, review, visitQuestions } from './visit.mjs'
import { realtimeVoice } from './realtime.mjs'
import { confirmedPhotoReadings, factDe, imageMeasures, issueText, labelObservation, measuredIssues, measureSide, modelObservation, photoReadingChoices, photoReadingSuggestions, photoReviewReason, photoVerdict, readingValue, reviewedPhotoSlots, slotName, unavailablePhotoReview, uncheckedPhoto, verdictStatus } from './photo-review.mjs'
import { labelByFile } from './photo-labels.mjs'
import { offlineTranscript } from './transcript-rules.mjs'
import { OPTION_DE, agenda as checkInAgenda } from './customer-agenda.mjs'
import { addressOf, counts, customersPage, homeAction, homePage, homeSubmit, showLaunch, isDemo, photoCount, recordBar, recordLanguage, recentRecords, recentRow, refreshRecords, retryCustomerSaves, hasPendingCustomerSave, saveRecord, showActiveTab, toCheckItems } from './home.mjs'
import { continueCard, guideAction, guidePage, NOT_TRANSCRIBED } from './guide.mjs'
import { talkPause, talkSpeech, talkSubmit } from './talk.mjs'
import { closeCamera } from './camera.mjs'
import { revealTitle, rollNumbers } from './motion.mjs'
import { bindCustomer, customerAction, customerLeave, customerPage, customerShown, customerSubmit, onSiteCard, reaskOpenQuestion, shareLine } from './customer.mjs'
import { fieldTitle, getLanguage, guideEntry, labelText, locale, noteText, onLanguageChange, optionLabel, registerFields, sectionLabel, setLanguage, t } from './i18n.mjs'
import { browserStore, createAuth } from './auth.mjs'
import { wireSlides } from './slide.mjs'
import { accountAction, accountSubmit, initials, signinPage } from './account.mjs'
// Every import above has loaded: index.html stops waiting for a module that never arrives.
window.reonicStarted = true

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
const brand = '<div class="brand"><img class="brand-logo" src="/reonic-logo.png" alt="Reonic" width="877" height="282"><small>Site Visit Copilot</small></div>'
let boot, state, result, evaluation, modelEvaluation
const extraViews = ['home', 'customer', 'customers', 'guide', 'conversation', 'signin']
// Prototype auth (auth.mjs): accounts in this browser, the signed-in user in localStorage. See README "Sign in".
const auth = createAuth(browserStore())
let user = null
// A page asked for while signed out; opened after sign-in when the role may see it.
let pendingTarget = ''
// The sections of one customer's record. The tab bar is the only way between them.
const recordTabs = [['visit', 'Overview'], ['conversation', 'Conversation'], ['checklist', 'Checklist'], ['photos', 'Photos'], ['handover', 'Handover']]
// One calm line on the record after an action ("Visit finished and saved."), gone when you leave the page.
let flashLine = ''
const knownView = name => tabs.some(tab => tab[0] === name) || extraViews.includes(name)
let view = knownView(location.hash.slice(1)) ? location.hash.slice(1) : 'visit'
let filter = 'all'
let role = ''
let targetSlot = ''
// Set by "Take again" on a rejected photo: the next photo replaces that one.
let replacePhotoId = ''
let language = 'en'
// Set by "Take again" too: the new photo links to the one it was taken for and targets its slot (Deyan's verified retakes).
let retakeOf = ''
let busy = ''
let recording = false
let startedAt = 0
let timer
let recorder, recognition
let voiceMonitor, queuedQuestion, speakingQuestion
let liveVoice
// Private pause (nothing is recorded) and the live reconnect after a dropped call.
let recordingPaused = false
let liveRetry = null, liveRetries = 0
const audioUrls = new Map()
const askedQuestions = new Set()
const photoInvestigations = new Set()
const photoChecks = new Set()
const photoSaves = new Map()
let toastTimer
let database
// Pipeline progress shown on the visit page while photos and the transcript are processed.
let pipeline = null
// Checklist items whose answer or status changed with the last photo, transcript or correction.
let changed = new Set()
let lastSignature = null
// The checklist this visit fills: its own imported one, or the example checklist from the challenge.
const activeFields = () => state?.checklist ? flattenChecklist(state.checklist) : boot.fields
const visitContext = () => ({ visit: state.id, ...(state.checklist ? { checklist: state.checklist } : {}) })
let recoveredRecording
// Resolves when the running recorder has stopped and its audio is saved. Set while signing out (no transcription then).
let recorderStopped = null
let signingOut = false
const draftKey = () => 'draft:' + (embeddedVisit || 'active')
/** The recording checkpoint of an interrupted recording comes back only into its own visit, for its own owner. */
function restoreDraft() {
  const draft = recoveredRecording
  if (!draft || !state || state.recordings.some(capture => capture.id === draft.id)) return
  if (draft.visitId !== state.id || (draft.ownerId || '') !== (state.ownerId || '')) return
  const { visitId, ownerId, ...capture } = draft
  state.recordings.unshift(capture)
}
const embeddedVisit = new URL(location.href).searchParams.has('embedded') ? new URL(location.href).searchParams.get('visit') : null
// The launch screen (wordmark reveal), once per session; never inside the Field Atlas.
showLaunch({ icon, skip: Boolean(embeddedVisit) })
// Her logo files, if they are in public/brand/ (reonic-mark.png, reonic-logo.png): used as soon as they load.
for (const [name, className] of [['reonic-mark', 'has-mark'], ['reonic-logo', 'has-wordmark']]) {
  const probe = new Image()
  probe.onload = () => document.documentElement.classList.add(className)
  probe.src = '/brand/' + name + '.png'
}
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
    restoreDraft()
    for (const capture of state.recordings) if (capture.audioData) capture.audio = await (await fetch(capture.audioData)).blob()
    applySpatial(message.document)
    bridgeInitialized = true
    view = message.view || 'visit'
    render()
  }
  if (!bridgeInitialized) return
  if (message.type === 'camera-hide') closeCamera()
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
  state: () => state, setState: next => { state = next; pipeline = null; clearAudio() }, result: () => result, fresh: () => review(activeFields(), state), view: () => view, db: () => database,
  get embedded() { return Boolean(embeddedVisit) },
  save: () => save(), cloud: () => Boolean(boot?.customerSync), updateSaveStatus: () => updateSaveStatus(), render: () => render(), navigate: target => navigate(target), notify: message => notify(message), flash: message => { flashLine = message },
  request: (path, data) => request(path, data), addPhoto: (...args) => addPhoto(...args), photoReason: image => photoReviewReason(image), photoProgress: image => renderPhotoProgress(image), photoVerdictCard: (image, extra) => verdictCard(image, extra), lastPhoto: () => state.photos.find(image => image.id === state.lastPhotoId),
  // Photos a person still has to decide on (pending or rejected), and accepted ones nothing checked.
  photoDecisions: () => state.photos.filter(image => image.status === 'pending' || image.status === 'rejected').length, photosUnchecked: () => state.photos.filter(uncheckedPhoto).length,
  realtime: () => Boolean(boot?.realtime?.available), connected: () => Boolean(boot?.connected),
  // How long a self check-in is, counted the way the check-in itself counts: [questions, photos].
  checkInSize: () => { const list = checkInAgenda(review(boot.fields, blank(false))); return [list.filter(item => item.kind === 'question').length, list.filter(item => item.kind === 'photo').length] }, busy: () => busy, recording: () => recording, guide: () => Object.fromEntries(Object.entries(boot.guide).map(([role, entry]) => [role, guideEntry(role, entry)])), setFilter: value => { filter = value },
  blank: sample => blank(sample), modal: (title, body) => modal(title, body), closeDialog: () => dialog.close(), action, icon, escape,
  // The guided camera (camera.mjs): the next photo replaces a refused one, and the native file input as fallback.
  replaceNext: id => { replacePhotoId = id || '' }, chooseFile: (nextRole, slot, library, replace) => focusRole(nextRole, slot, library, replace),
  // The guided Talk step (talk.mjs): analysis, recording with consent, live voice, the private pause.
  analyze: segments => analyzeTranscript(segments), startRecording: () => startRecording(), startLive: () => startLiveVoice(),
  pause: () => pauseRecording(), resume: () => resumeRecording(), paused: () => recordingPaused, captions: () => Boolean(recognition),
  liveStatus: () => liveVoice ? (liveVoice.ready ? 'live' : 'connecting') : liveRetry ? 'reconnecting' : 'off', transcription: () => Boolean(boot?.transcription),
  // Sign-in (prototype): the signed-in user, the auth service, and what happens after signing in or out.
  user: () => user, auth, signedIn: next => signedIn(next), signOut: () => signOut(), pendingTarget: () => pendingTarget,
}
bindCustomer(ctx)

/** The check-in speaks the app's language (customer.mjs keeps it as state.customer.lang). True when it changed. */
function syncCheckInLanguage() {
  if (!state?.customer || state.customer.lang === getLanguage()) return false
  state.customer.lang = getLanguage()
  return true
}

/** After sign-in or sign-up: the open visit must be this user's, then go where they wanted to go. */
async function signedIn(next) {
  user = next
  // The open visit belongs to one user. Someone else's visit (or a demo) is put away, never shown to this user.
  if (state.ownerId !== user.id) { ctx.setState(blank(false)); save() }
  await refreshRecords(ctx)
  notify(t('auth.signedIn', { name: user.name }))
  const target = pendingTarget
  pendingTarget = ''
  navigate(target && allowedView(target) === target ? target : 'home')
}

/** Sign out here, or follow a sign-out that happened elsewhere (`elsewhere`: the session is already gone, another
 *  tab or the clock ended it). A running recording is stopped first and its audio saved into this user's record. */
async function signOut({ elsewhere = false, notice = 'auth.signedOut' } = {}) {
  if (signingOut) return
  signingOut = true
  try {
    if (recording) await stopRecording()
    if (view === 'customer') customerLeave(ctx)
    if (!elsewhere) await auth.signOut()
    user = null
    pendingTarget = ''
    // The recording checkpoint leaves with its user: the next person on this device never gets it back.
    recoveredRecording = null
    if (database) database.transaction('visit', 'readwrite').objectStore('visit').delete(IDBKeyRange.bound('draft:', 'draft:\uffff'))
    // Records stay saved under their owner; the device shows nothing of them once signed out.
    ctx.setState(blank(false))
    save()
    await refreshRecords(ctx)
    if (dialog.open) dialog.close()
    notify(t(notice))
    navigate('home')
  } finally { signingOut = false }
}

// ---- One session for all tabs. Another tab can sign out or sign in someone else; this tab follows. ----
/** True when the store's session is no longer the user this tab shows (unknown counts as fine). */
function sessionStale() {
  if (embeddedVisit) return false
  const id = auth.sessionId()
  return id !== undefined && id !== (user?.id || null)
}
let sessionCheck = null
/** Bring this tab in line with the session: the signed-out flow, then the signed-in flow if someone else is signed in now. */
function sessionChanged(fromOtherTab = false) {
  if (embeddedVisit || !boot) return Promise.resolve()
  return sessionCheck ||= (async () => {
    try {
      let next = null
      try { next = await auth.currentUser() } catch (error) { console.warn('Session could not be read:', error.message) }
      if ((next?.id || null) === (user?.id || null)) return
      if (user) await signOut({ elsewhere: true, notice: fromOtherTab ? 'auth.signedOutElsewhere' : 'auth.signedOut' })
      if (next) await adoptUser(next)
    } finally { sessionCheck = null }
  })()
}
/** Someone signed in in another tab: show their open visit (if it is theirs) and nothing of the previous user. */
async function adoptUser(next) {
  user = next
  const saved = await new Promise(resolve => {
    if (!database) return resolve(null)
    const read = database.transaction('visit').objectStore('visit').get('active')
    read.onsuccess = () => resolve(read.result || null)
    read.onerror = () => resolve(null)
  })
  ctx.setState(saved && !isDemo(saved) && saved.ownerId === next.id ? { ...saved, recordings: saved.recordings || [] } : blank(false))
  await refreshRecords(ctx)
  pendingTarget = ''
  view = 'home'
  showView(allowedView(location.hash.slice(1)) === location.hash.slice(1) ? location.hash.slice(1) : 'home')
}
window.addEventListener('storage', event => {
  if (event.key === 'session' || event.key === null) sessionChanged(true)
})

// Who may open which page. Signed out: Home, sign-in, the evaluation and demos. A homeowner: Home and their own
// check-in. A consultant: everything else, and the homeowner check-in only as a demo.
const consultantViews = ['customers', 'visit', 'conversation', 'checklist', 'photos', 'handover', 'guide']
function allowedView(target) {
  if (embeddedVisit) return target
  const [name] = String(target || '').split('/')
  if (name === 'signin') return user ? 'home' : target
  if (!user) {
    if (!knownView(name) || ['home', 'evaluation'].includes(name)) return target
    if (isDemo(state) && (consultantViews.includes(name) && name !== 'customers' || name === 'customer' && state.demoCheckIn)) return target
    return 'signin/' + (name === 'customer' ? 'homeowner' : 'consultant')
  }
  if (user.role === 'homeowner') {
    const own = state.mode === 'customer' && state.ownerId === user.id && !isDemo(state)
    if (name === 'customer') return own ? target : 'home'
    if (consultantViews.includes(name)) return own && !state.customer?.finished ? 'customer' : 'home'
    return target
  }
  if (name === 'customer' && !state.demoCheckIn) return state.named ? 'visit' : 'home'
  return target
}

async function loadSaved() {
  if (!window.indexedDB) return null
  return new Promise(resolve => {
    const open = indexedDB.open('reonic-site-visit', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('visit')
    open.onerror = () => resolve(null)
    open.onsuccess = () => {
      database = open.result
      const read = database.transaction('visit').objectStore('visit').get(embeddedVisit || 'active')
      read.onsuccess = () => {
        const draft = database.transaction('visit').objectStore('visit').get('draft:' + (embeddedVisit || 'active'))
        draft.onsuccess = () => { recoveredRecording = draft.result; resolve(read.result) }
        draft.onerror = () => resolve(read.result)
      }
      read.onerror = () => resolve(null)
    }
  })
}

function save() {
  // Embedded in the Field Atlas (survey.html): the survey page saves the conversation online with its own record (Martin).
  // The resolved value says whether the survey confirmed the save.
  if (embeddedVisit) return publishConversation().then(saved => saved !== false).catch(() => {
    notify(t('sync.surveyFailed'))
    return false
  })
  if (!database) return Promise.resolve(false)
  // A tab whose user was signed out elsewhere (or replaced by another user) must not overwrite the shared open visit.
  // Its own record ("record:<id>", owned by this user) is still saved.
  const stale = sessionStale()
  // Resolves true once the open visit is on disk, so a caller can say "saved" only when it is.
  let committed = Promise.resolve(false)
  if (!stale) {
    const tx = database.transaction('visit', 'readwrite')
    tx.objectStore('visit').put(state, 'active')
    committed = new Promise(resolve => {
      tx.oncomplete = () => resolve(true)
      tx.onabort = () => { notify(t('toast.saveFailed')); resolve(false) }
    })
  }
  // The customer record on this device, and online too when the server keeps records (home.mjs, customer-sync.mjs).
  saveRecord(ctx)
  if (stale) sessionChanged()
  return committed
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
  // A message in both languages ({ en, de }) is shown in the current one.
  if (typeof message === 'object' && message) message = said(message)
  if (view === 'guide' && message === t('toast.photoAdded')) return // the photo row already shows it
  $('#toast').textContent = message
  $('#toast').classList.add('shown')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => $('#toast').classList.remove('shown'), 2600)
}

function navigate(target) {
  if (target === 'guide') target = 'guide/' + Math.max(0, Math.min(3, state.guideStep || 0))
  if (location.hash !== '#' + target) location.hash = target
  else showView(target)
}

let viewArg = ''
// Pages that belong to one record. Without a named record (or a demo) they lead Home, never to an empty shell.
const recordViews = ['visit', 'conversation', 'checklist', 'photos', 'handover', 'guide', 'customer']
const stay = target => history.replaceState(null, '', '#' + target)

/** Every page change goes through here, so the browser's Back button walks the same way. */
function showView(target) {
  // The session changed in another tab: follow it first (it ends by showing the right page).
  if (sessionStale()) { sessionChanged(); return }
  if (dialog.open) dialog.close()
  // Signed out, or the wrong role: the page waits (after sign-in it opens) and the right screen shows instead.
  const allowed = allowedView(target)
  if (allowed !== target) {
    if (!user && allowed.startsWith('signin/')) pendingTarget = String(target)
    target = allowed
    stay(target)
  }
  // Going anywhere but a sign-in page drops the page that was waiting for sign-in.
  if (!String(target || '').startsWith('signin')) pendingTarget = ''
  let [name, arg] = String(target || '').split('/')
  // Leaving a page closes the guided camera that was open on it.
  if (name !== view) closeCamera()
  if (!name || !knownView(name)) name = 'home'
  viewArg = name === 'signin' ? String(target).split('/').slice(1).join('/') : ''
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
  if (target === 'home' || target === 'customers') refreshRecords(ctx)
}

function top() {
  // Outside a record there are two places: home and the customer list. A record brings its own tabs.
  // A consultant has Home and Customers; a homeowner and a visitor only Home. A record brings its own tabs.
  const shown = embeddedVisit ? tabs : user?.role === 'consultant' ? [['home','nav.home','nav.home','house'], ['customers','nav.customers','nav.customers','users'], ['evaluation','nav.evaluation','nav.evaluation','chart-no-axes-column-increasing']] : [['home','nav.home','nav.home','house']]
  const items = mobile => shown.map(([id,label,short,glyph]) => '<a href="#' + id + '" class="nav-link ' + (view === id ? 'active' : '') + '" ' + (view === id ? 'aria-current="page"' : '') + '>' + icon(glyph) + '<span>' + (embeddedVisit ? (mobile ? short : label) : t(label)) + '</span></a>').join('')
  const profile = user
    ? '<button type="button" class="side-profile" data-action="account-menu" aria-label="' + t('account.menu') + '"><span class="avatar">' + escape(initials(user.name)) + '</span><div><b>' + escape(user.name) + '</b><small>' + t('role.' + user.role) + (boot.connected ? ' · ' + t('account.openai') : '') + '</small></div></button>' +
      action('sign-out', t('account.signOut'), 'log-out', 'outline side-signout')
    : '<a class="side-profile" href="#signin/consultant"><span class="avatar">' + icon('user') + '</span><div><b>' + t('account.guest') + '</b><small>' + t('account.signIn') + (isDemo(state) ? ' · ' + t('account.demo') : '') + '</small></div></a>'
  $('.sidebar').innerHTML = brand + '<nav aria-label="' + t('nav.label') + '">' + items(false) + '</nav>' + (user?.role === 'consultant' && !embeddedVisit && recentRecords().length ? '<div class="side-recent"><div class="sec">' + t('home.recent') + '</div>' + recentRecords().map(record => recentRow(record, escape)).join('') + '</div>' : '') + '<div class="side-bottom">' + profile + '</div>'
  $('.mobile-nav').innerHTML = items(true)
  $('.mobile-nav').classList.toggle('single', shown.length < 2)
  $('.mobile-nav').style.gridTemplateColumns = embeddedVisit ? '' : 'repeat(' + shown.length + ',minmax(0,1fr))'
  const recordingStatus = '<span class="record-top"><i></i><span data-timer>00:00</span></span>'
  const liveStatus = liveVoice ? '<button type="button" class="live-indicator" data-action="disconnect-live" aria-label="' + t('rec.leaveLive') + '">' +
    icon('log-out') + '<span>' + (liveVoice.ready ? t('rec.live') : t('rec.connecting')) + '</span></button>' : ''
  // EN | DE on every screen, and the account (name, role, Sign out) one tap away.
  const lang = getLanguage()
  const languageSwitch = embeddedVisit ? '' : '<div class="lang-switch" role="group" aria-label="' + t('lang.label') + '">' + [['en', 'EN', 'English'], ['de', 'DE', 'Deutsch']].map(([code, label, title]) =>
    '<button type="button" data-action="set-lang" data-lang="' + code + '" lang="' + code + '" title="' + title + '" aria-pressed="' + (lang === code) + '"' + (lang === code ? ' class="active"' : '') + '>' + label + '</button>').join('') + '</div>'
  const accountButton = user && !embeddedVisit ? '<button type="button" class="account-button" data-action="account-menu" aria-label="' + t('account.menu') + ': ' + escape(user.name) + '"><span class="avatar">' + escape(initials(user.name)) + '</span></button>' : ''
  $('#topbar').classList.remove('quiet')
  $('#topbar').innerHTML = (embeddedVisit ? '<nav class="embedded-tabs" aria-label="Conversation tools">' + ['visit','checklist','photos'].map(id => '<a href="#' + id + '">' + tabs.find(t => t[0] === id)[2] + '</a>').join('') + '</nav>' : '') + // Inside a record the record bar says where you are; the crumb would only repeat it.
    (embeddedVisit || recordViews.includes(view) ? '<div class="desktop-crumb"></div>' : '<div class="desktop-crumb">' + t('nav.workspace') + ' ' + icon('chevron-right') + '<strong>' + (({ home: t('nav.home'), customers: t('nav.customers'), evaluation: t('nav.evaluation'), signin: t('account.signIn') })[view] || '') + '</strong></div>') + '<div class="mobile-brand">' + brand + '</div><div class="top-actions">' +
    (recording ? recordingStatus + liveStatus : '') + languageSwitch + accountButton + '<span id="customer-save-status" role="status">' + saveStatusButton() + '</span></div>'
}

/** An online save failed (home.mjs): one "Save changes" button in the top bar sends it again. */
function saveStatusButton() {
  return !embeddedVisit && hasPendingCustomerSave() ? action('retry-customer-save', t('sync.save'), 'upload', 'outline') : ''
}
function updateSaveStatus() {
  const node = $('#customer-save-status')
  if (node) node.innerHTML = saveStatusButton()
}

/** What was typed into the sign-in form or the check-in answer: put back after a re-render (an EN/DE switch). */
function keepTyped() {
  const typed = [...document.querySelectorAll('#auth-form input[name], #customer-form input[name]')].filter(input => input.value).map(input => [input.form.id, input.name, input.value])
  return () => {
    for (const [form, name, value] of typed) {
      const input = document.querySelector('#' + form + ' input[name="' + name + '"]')
      if (input && !input.value) input.value = value
    }
  }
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
  document.body.classList.toggle('signin-mode', view === 'signin')
  // The check-in speaks the app's language: one language state for the whole app.
  syncCheckInLanguage()
  let page = ({ visit: overview, conversation: conversationPage, checklist, photos, handover, evaluation: evaluationPage, home: () => homePage(ctx), customers: () => customersPage(ctx), guide: () => guidePage(ctx), customer: () => customerPage(ctx), signin: () => signinPage(ctx, viewArg) })[view]()
  // A new check-in is created inside customerPage (English by default): give it the app's language and draw again.
  if (view === 'customer' && syncCheckInLanguage()) page = customerPage(ctx)
  const inRecord = recordTabs.some(tab => tab[0] === view)
  main.innerHTML = (inRecord ? recordBar(ctx, recordTabs) : '') + (inRecord && flashLine ? '<p class="flash-line" role="status">' + icon('circle-check') + escape(flashLine) + '</p>' : '') + page
  if (inRecord) showActiveTab(main)
  wireSlides(main)
  revealTitle(main, view + ':' + viewArg)
  rollNumbers(main, view)
  // One language switch per screen: the top bar's. The check-in intro's own English/Deutsch pair is taken out.
  main.querySelector('.customer-intro .customer-lang')?.remove()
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

function orderTag(item, lang = getLanguage()) {
  if (item.cost) return '<span class="pill amber">' + t('tag.quoted', { price: new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(item.cost) }, lang) + '</span>'
  return '<span class="pill ' + (item.when === 'now' ? 'green' : 'neutral') + '">' + (item.when === 'now' ? t('tag.onSite', {}, lang) : t('tag.planner', {}, lang)) + '</span>'
}

// Flags carry their own English and German text (visit.mjs): shown in the app's language.
const said = text => text?.[getLanguage()] || text?.en || ''
function reminder(item) {
  return '<article class="reminder"><span class="reminder-icon ' + (item.when === 'planner' ? 'warm' : '') + '">' + icon(item.icon) + '</span><div class="reminder-copy"><div class="row-title"><h3>' + escape(said(item.title)) + '</h3>' + orderTag(item) + '</div><p>' + escape(said(item.description)) + '</p></div>' +
    '<button class="icon-button" type="button" aria-label="' + escape(t('common.open', { title: said(item.title) })) + '" data-action="reminder" data-id="' + escape(item.id) + '">' + icon('chevron-right') + '</button></article>'
}

function overview() {
  if (embeddedVisit) return embeddedOverview()
  // The consultant's demo check-in reads like a record: its overview offers to continue the check-in.
  if (state.named && (!isDemo(state) || state.demoCheckIn)) return recordSummary()
  return demoOverview()
}

/** A demo visit: the same summary as a record, with the recording controls on top. */
function demoOverview() {
  // The demo banner and the record bar already say whose visit this is: here only the capture buttons.
  return summaryBody(true)
}

/** A customer's record: the way back into an unfinished visit, then what was captured and what is open. */
function recordSummary() {
  // A sent homeowner check-in with open points: what the consultant has to check on site (customer.mjs).
  return continueCard(ctx) + onSiteCard(ctx) + summaryBody()
}

// The content of an overview: progress, a few figures, what is still open, the address check. No links.
function summaryBody(demo = false) {
  const { filled, total, toCheck: check } = counts(result)
  const photoTotal = photoCount(state)
  const latest = state.recordings[0]
  const figure = (value, label, tone = '') => '<div class="figure ' + tone + '"><b>' + value + '</b><small>' + label + '</small></div>'
  const captured = state.segments.length || state.photos.length
  const open = result.actions
  return pipelinePanel() + (demo ? changeBanner() : '') +
    (busy && !pipeline?.running ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    (demo && !recording && !busy && latest && latest.status !== 'ready' ? '<p class="flash-line quiet" role="status">' + icon('audio-lines') + escape(recordingError(latest)) + '</p>' : '') +
    // One card: one progress number and its bar, the other counts small under it, and in a demo the capture buttons.
    '<section class="visit-card">' +
    '<div class="figures" role="group" aria-label="' + t('fig.progress') + '">' + figure(filled + '<span>' + t('fig.of', { total }) + '</span>', t('fig.answered'), 'good') + figure(photoTotal, t('fig.photos', { n: photoTotal })) + figure(check, t('fig.toCheck'), check ? 'warn' : '') + '</div><div class="visit-bar" aria-hidden="true"><i style="width:' + (total ? Math.round(filled / total * 100) : 0) + '%"></i></div>' +
    (demo ? '<div class="demo-actions" role="group" aria-label="' + t('capture.label') + '">' + action(recording ? 'stop' : 'record', recording ? t('rec.stop') : t('rec.start'), recording ? 'square' : 'mic', 'primary', busy ? 'disabled' : '') +
      action('photo', t('photo.take'), 'camera', 'outline') + action('import-photos', t('photo.import'), 'images', 'outline') + '</div>' : '') + '</section>' +
    (demo && recording ? voiceControls() : '') +
    // Who covers what, folded: the homeowner's check-in and the consultant's share, counted from the real agenda and checklist.
    '<details class="panel how-filled"><summary>' + t('share.how') + icon('chevron-down') + '</summary>' + shareLine(result, 'share.consultant') + '</details>' +
    (captured ? '<section class="panel" id="priorities">' + cardHead(t('open.title'), t('open.lead'), open.length ? '<span class="pill dark">' + open.length + '</span>' : '') +
      (open.length ? '<div class="list">' + open.slice(0, 3).map(reminder).join('') + '</div>' +
        (open.length > 3 ? '<details class="more-open"><summary>' + t('open.showAll', { n: open.length }) + '</summary><div class="list">' + open.slice(3).map(reminder).join('') + '</div></details>' : '')
        : '<p class="empty">' + t('open.none') + '</p>') + '</section>'
      : '<p class="empty-line">' + t('captured.none') + '</p>') +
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
  // Speaker names are data; the role words and the placeholder for no name are translated.
  const roleWord = name => name === 'Homeowner' ? t('conv.homeowner') : name === 'Consultant' ? t('conv.consultant') : name
  const speakerName = name => !name || name === 'Unidentified speaker' ? t('conv.unidentified') : name === 'Homeowner' || name === 'Consultant' ? roleWord(name) : name
  const who = segment => [speakerName(segment.speaker), segment.reference || (role(segment).toLowerCase() === String(segment.speaker).toLowerCase() ? '' : roleWord(role(segment)))].filter(Boolean).join(' · ')
  const kind = segment => segment.speaker === 'Copilot' ? 'copilot' : role(segment) === 'Consultant' || /consultant|berater/i.test(segment.speaker) ? 'consultant' : 'other'
  const off = busy || recording ? 'disabled' : ''
  return '<section class="conversation-page"><div class="page-head conversation-head"><div><h1>' + t('conv.title') + '</h1><p>' + (lines.length ? t('conv.lines', { n: lines.length }) : state.recordings.length ? t('conv.savedNoTranscript') : t('conv.nothing')) + '</p></div>' +
    '<div class="head-actions">' + action('import-audio', t('conv.addRecording'), 'upload', 'outline', off) + action('upload-transcript', t('conv.uploadTranscript'), 'file-text', 'outline', off) + '</div></div>' +
    (busy && !pipeline?.running ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    (state.recordings.length ? '<div class="conversation-recordings">' + state.recordings.map(recordingCard).join('') + '</div>' : '') +
    (lines.length ? '<ol class="transcript-lines">' + lines.map(segment => '<li class="' + kind(segment) + '"><div class="line-meta"><b>' + escape(who(segment)) + '</b>' + (segment.timeSeconds != null ? '<time>' + timestamp(segment.timeSeconds) + '</time>' : '') + '</div><p>' + escape(segment.text) + '</p></li>').join('') + '</ol>'
      : state.recordings.length ? '' : '<div class="panel empty-state">' + icon('message-circle') + '<b>' + t('conv.empty') + '</b><p class="muted">' + t('conv.emptyText') + '</p></div>') +
    '<div class="conversation-more">' + action('add-message', t('conv.addEmail'), 'mail', 'link') + action('transcript', t('conv.editText'), 'pencil', 'link') + '</div></section>'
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
    '<h1>' + escape(state.name) + '</h1><p>' + icon('map-pin') + escape(state.place) + '</p>' +
    '<div class="hero-actions">' + action(recording ? 'stop' : 'record', recording ? 'Stop recording' : 'Start recording', recording ? 'square' : 'mic', 'bright', busy ? 'disabled' : '') + action('photo', 'Take photo', 'camera', 'hero-secondary') + action('import-photos', 'Import photos', 'images', 'hero-secondary') + (embeddedVisit ? action('spatial','Spatial survey ↗','box','hero-secondary') : '') + '</div></div></section>' +
    (recording && (state.sample || state.caseId || embeddedVisit) ? voiceControls() : '') +
    pipelinePanel() + changeBanner() +
    (busy && !pipeline?.running ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    (!recording && !busy && latest?.status === 'ready' ? '<div class="recording-ready">' + icon('circle-check') + '<strong>Recording transcribed</strong>' +
      action('recording-transcript', 'Read transcript', 'file-text', 'outline', 'data-id="' + latest.id + '"') + '</div>' : '') +
    '<section class="stats" aria-label="Visit progress">' + stats.map(([glyph,value,label,target]) => '<a class="stat" href="#' + target + '">' + icon(glyph) + '<div><b>' + value + '</b><small>' + label + '</small></div>' + icon('arrow-up-right','stat-arrow') + '</a>').join('') + '</section>' +
    '<details class="panel visit-brief"><summary>' + icon('clipboard-list') + '<strong>Planner summary</strong><span>' + result.actions.filter(item => item.when === 'planner').length + ' planning follow-ups</span>' + icon('chevron-down') + '</summary>' +
    '<div><p>' + escape([result.facts.house, result.facts.customer].filter(Boolean).join(' · ') || 'Property and customer goals are awaiting confirmation.') + '</p>' +
    '<ul>' + result.actions.slice(0,3).map(item => '<li>' + escape(said(item.title)) + '</li>').join('') + '</ul>' +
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
    ['camera', t('pipe.sort'), pipeline.photos.total ? t('pipe.photosOf', { done: pipeline.photos.done, total: pipeline.photos.total }) + (reading ? t('pipe.read', { n: reading }) : '') : t('pipe.noPhotos'), pipeline.photos.total ? pipeline.photos.done >= pipeline.photos.total : null],
    ['quote', t('pipe.extract'), pipeline.transcript === 'working' ? t('pipe.reading', { n: state.segments.length }) : state.segments.length ? (facts != null ? t('pipe.facts', { n: facts }) : t('pipe.local')) + t('pipe.segments', { n: state.segments.length }) : t('pipe.noTranscript'), pipeline.transcript === 'working' ? false : state.segments.length ? true : null],
    ['git-compare', t('pipe.cross'), t('pipe.toCheck', { n: open }), pipeline.running ? false : true],
    ['list-checks', t('pipe.fill'), t('pipe.filled', { filled, flags: result.actions.length }), pipeline.running ? false : true],
  ]
  return '<section class="panel pipeline" aria-label="' + t('pipe.label') + '"><div class="pipeline-head"><h2>' + (pipeline.running ? t('pipe.running') : t('pipe.done')) + '</h2>' +
    (pipeline.running ? '' : '<div class="pipeline-actions">' + action('dismiss-pipeline', t('common.hide'), 'x', 'outline') + '</div>') + '</div>' +
    '<ol>' + steps.map(([glyph, title, detail, done], index) => '<li class="' + (done === true ? 'done' : done === false ? 'working' : 'idle') + '"><span class="step-mark">' + icon(done === true ? 'check' : glyph) + '</span><div><b>' + (index + 1) + '. ' + title + '</b><small>' + escape(detail) + '</small></div></li>').join('') + '</ol></section>'
}

function changeBanner() {
  if (!changed.size || pipeline?.running) return ''
  const titles = [...new Set(result.items.filter(item => changed.has(item.id)).map(item => fieldTitle(item)))]
  if (!titles.length) return ''
  return '<div class="change-banner" role="status">' + icon('refresh-cw') + '<span><b>' + t('change.updated', { n: titles.length }) + '</b> ' +
    escape(titles.slice(0, 3).join(' · ') + (titles.length > 3 ? t('change.more', { n: titles.length - 3 }) : '')) + '</span>' +
    (view === 'checklist' ? '' : '<a href="#checklist">' + t('common.show') + '</a>') + action('dismiss-changes', t('common.dismiss'), null, 'link') + '</div>'
}

// More sources: what public registers say about the address, without asking the homeowner.
// The address is checked once, from the record's own address. A second input only when there is no address.
const addressTried = new Set()
let addressBusy = false
async function checkAddress(address) {
  const visitId = state.id
  addressTried.add(visitId)
  state.openDataError = false
  busy = t('addr.checking')
  addressBusy = true
  render()
  try {
    const found = await request('/api/open-data?address=' + encodeURIComponent(address))
    if (state.id === visitId) state.openData = { ...found, address }
  } catch (error) {
    console.warn('Address check failed:', error.message)
    if (state.id === visitId) { state.openData = null; state.openDataError = true }
  }
  busy = ''
  addressBusy = false
  save()
  render()
}

function openDataPanel() {
  const found = state.openData
  const own = isDemo(state) ? '' : addressOf(state)
  const text = { listed: t('addr.listed'), ensemble: t('addr.ensemble'), none: t('addr.none'), outside: t('addr.outside'), unknown: t('addr.unknown') }
  if (own && !found && !busy && !state.openDataError && !addressTried.has(state.id)) setTimeout(() => { if (addressOf(state) === own && !busy && !state.openData) checkAddress(own) }, 0)
  const checking = addressBusy
  return '<section class="panel open-data">' + cardHead(t('addr.title'), t('addr.lead', { address: own ? escape(own) : t('addr.this') })) +
    (own || found ? '' : '<form id="open-data-form"><label class="field"><span class="sr-only">' + t('addr.street') + '</span><input name="address" placeholder="' + t('form.addressPh') + '" autocomplete="street-address" required></label>' +
      '<button class="btn outline full" type="submit"' + (busy ? ' disabled' : '') + '>' + icon('landmark') + '<span>' + t('addr.check') + '</span></button></form>') +
    (checking ? '<p class="open-data-status" role="status">' + icon('loader-circle', 'spin') + t('addr.checking') + '</p>' : '') +
    (!checking && state.openDataError ? '<p class="open-data-status">' + icon('info') + '<span>' + t('addr.unreachable') + '</span>' + action('retry-address', t('common.retry'), 'rotate-ccw', 'outline') + '</p>' : '') +
    (found ? '<div class="open-data-result ' + (['listed', 'ensemble'].includes(found.status) ? 'warn' : '') + '"><b>' + text[found.status] + '</b><small>' + escape([found.label, ...(found.hits || []).slice(0, 2).map(hit => [hit.name, hit.id].filter(Boolean).join(' · ')), found.note].filter(Boolean).join(' · ')) + '</small>' +
      (found.neighbours?.status === 'found' ? '<small><b>' + t('addr.neighbour', { m: escape(String(found.neighbours.metres ?? t('addr.more'))) }) + '</b>' + t('addr.neighbourTail') + '</small>' : '') +
      (['listed', 'ensemble'].includes(found.status) || found.neighbours?.status === 'found' ? '<small>' + t('addr.hint') + '</small>' : '') + (found.attribution ? '<small class="attribution">' + escape(found.attribution) + '</small>' : '') + '</div>' : '') + '</section>'
}

// A recording's problem as shown: the stored English sentence or the recovery note, in the app's language.
const recordingName = capture => capture.recovered || capture.name === 'Recovered visit recording' ? t('rec.recoveredName') : capture.name
const recordingError = capture => /^Recovered/.test(capture.error || '') ? t('rec.recovered') : !capture.error || capture.error === NOT_TRANSCRIBED ? t('rec.notTranscribed') : capture.error
function recordingCard(capture) {
  if (!capture.audio) return '<div class="recording-card"><div class="recording-label"><b>' + escape(recordingName(capture)) + '</b></div><p class="muted" role="status">' + t('rec.audioDeleted') + '</p>' +
    (capture.status === 'ready' ? '<div class="recording-actions">' + action('recording-transcript', t('rec.read'), 'file-text', 'outline', 'data-id="' + capture.id + '"') + '</div>' : '') + '</div>'
  if (!audioUrls.has(capture.id)) audioUrls.set(capture.id, URL.createObjectURL(capture.audio))
  const url = audioUrls.get(capture.id)
  const duration = capture.duration ? ' · ' + Math.floor(capture.duration / 60) + 'm ' + capture.duration % 60 + 's' : ''
  const status = capture.status === 'ready'
    ? t('rec.ready')
    : capture.status === 'working' && busy ? t('rec.transcribing') : recordingError(capture)
  const name = recordingName(capture)
  return '<div class="recording-card"><div class="recording-label"><b>' + escape(name + duration) + '</b>' +
    '<a href="' + escape(url) + '" download="' + escape(capture.filename) + '" aria-label="' + escape(t('rec.download', { name })) + '">' + icon('download') + '</a></div>' +
    '<audio controls preload="none" aria-label="' + escape(name) + '" src="' + escape(url) + '"></audio>' +
    '<p class="muted" role="status">' + escape(status) + '</p><div class="recording-actions">' +
    (capture.status === 'ready' ? action('recording-transcript', t('rec.read'), 'file-text', 'outline', 'data-id="' + capture.id + '"') :
      action('retry-audio', t('common.retry'), 'rotate-ccw', 'outline', 'data-id="' + capture.id + '"' + (busy || recording ? ' disabled' : '')) + action('upload-transcript', t('rec.uploadTranscript'), 'file-text', 'outline')) + '</div>' +
    '</div>'
}

function showRecordingTranscript(id) {
  const capture = state.recordings.find(item => item.id === id)
  if (!capture) return
  const segments = capture.transcript || state.segments.filter(segment => segment.recordingId === id)
  const timestamp = seconds => seconds == null ? '' : String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
  modal(escape(t('rec.transcriptOf', { name: recordingName(capture) })), segments.length ? '<div class="recording-transcript">' +
    segments.map(segment => '<p><b>' + escape([timestamp(segment.timeSeconds), segment.speaker].filter(Boolean).join(' · ')) + '</b>' + escape(segment.text) + '</p>').join('') +
    '</div>' : '<p class="muted">' + t('rec.transcriptEdited') + '</p>')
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
  return '<section class="panel voice-panel" aria-label="' + t('voice.title') + '"><div><h2>' + t('voice.title') + '</h2><p role="status">' +
    escape(queuedQuestion ? t('voice.waiting', { q: question.text }) : speakingQuestion ? t('voice.speaking', { q: question.text }) : question?.text || t('voice.none')) +
    '</p></div>' + (queuedQuestion || speakingQuestion
    ? action('cancel-question', t('voice.cancel'), 'x', 'outline')
    : question ? action('next-question', canWait ? t('voice.atPause') : t('voice.ask'), 'volume-2', 'outline') : '') +
    '<div class="live-join">' + action('connect-live', t('voice.connect'), 'headphones', 'outline') +
    '<small class="muted">' + (boot.realtime.available ? t('voice.billed') : t('voice.configure')) + '</small></div></section>'
}

function realtimeControls(live) {
  const question = live.turn?.question || live.queued || nextQuestion()
  const canRepeat = live.lastQuestion && openQuestions(true).some(item => item.id === live.lastQuestion.id)
  const status = !live.ready ? t('live.connecting')
    : live.turn ? t('live.asking')
      : live.hearing ? t('live.hearing')
        : live.pending ? t('live.pending')
          : live.queued ? (live.queued.automatic && live.cooldownUntil > Date.now() ? t('live.cooldown') : t('live.queued'))
            : live.auto && !question ? t('live.noMatch')
              : t('live.next')
  return '<section class="panel voice-panel realtime-panel" aria-label="' + t('live.label') + '"><div class="voice-head"><div><h2>' + t('live.title') + '</h2><p role="status">' +
    escape(status) + '</p></div>' + action('disconnect-live', t('live.leave'), 'log-out', 'outline') + '</div>' +
    (live.ready ? '<div class="live-body">' +
      (question ? '<p class="live-question">' + escape(question.text) + '</p><p class="muted">' + escape(t('live.field', { field: question.field })) + '</p>' : '') +
      (live.playbackFailed ? '<p class="muted">' + t('live.playFailed') + '</p>' : '') +
      (live.lastQuestion ? '<p class="live-caption"><strong>' + t('live.lastAsked') + '</strong> ' + escape(live.lastQuestion.text) + '</p>' : '') +
      (live.lastText ? '<p class="live-caption"><strong>' + t('live.lastHeard') + '</strong> ' + escape(live.lastText.slice(0, 260)) + '</p>' : '') +
      '<div class="voice-actions">' +
      (live.turn || live.queued ? action('cancel-live-question', t('live.cancel'), 'x', 'outline') :
        question ? action('queue-live-question', t('live.queue'), 'message-circle', 'primary') : '') +
      (question && live.playbackFailed && !live.turn && !live.queued && !live.hearing && !live.pending
        ? action('play-question-now', t('live.play'), 'volume-2', 'outline') : '') +
      (canRepeat && !live.turn && !live.queued ? action('repeat-live-question', t('live.repeat'), 'rotate-ccw', 'outline') : '') +
      action('toggle-live-auto', t('live.auto'), 'mic', live.auto ? 'primary' : 'outline', 'aria-pressed="' + live.auto + '"') +
      '</div></div>' : '') + '</section>'
}

function evidence(item) {
  if (!item) return ''
  return '<div class="evidence' + (item.superseded ? ' superseded' : '') + '">' + icon(item.kind === 'photo' ? 'image' : item.kind === 'manual' ? 'pencil' : item.kind === 'rule' ? 'scan-search' : 'quote') +
    '<div><b>' + escape(labelText(item.label)) + (item.superseded ? t('ev.superseded') : '') + '</b>' + (item.quote ? '<p>“' + escape(item.quote) + '”</p>' : '') +
    (item.url ? '<img src="' + escape(item.url) + '" alt="' + escape(item.label) + '">' : '') + '</div></div>'
}

function checklist() {
  const status = { filled: 'green', missing: 'neutral', conflict: 'red', 'needs human': 'amber' }
  // The same counts as Review and Overview (home.mjs counts): one per field.
  const tally = counts(result)
  const checkIds = new Set(toCheckItems(result).map(item => item.id))
  const conflicts = tally.conflicts
  if (filter === 'conflict' && !conflicts) filter = 'all' // the last conflict was settled
  const filters = [['all', t('cl.all'), tally.total], ...(conflicts ? [['conflict', t('cl.conflicts'), conflicts]] : []), ['review', t('cl.review'), tally.toCheck], ['missing', t('cl.missing'), tally.open], ['filled', t('cl.filled'), tally.filled]]
  const sections = new Map()
  for (const item of result.items) {
    if (filter === 'review' && !checkIds.has(item.id) || filter !== 'all' && item.type === 'Signature') continue
    if (filter === 'missing' && item.status !== 'missing' || filter === 'filled' && item.status !== 'filled' || filter === 'conflict' && !(checkIds.has(item.id) && item.status === 'conflict')) continue
    const name = sectionLabel(item.section.startsWith(item.block) ? item.section : item.block + ' · ' + item.section)
    sections.set(name, [...(sections.get(name) || []), item])
  }
  // Values stay canonical English in the data; options are shown in the app's language.
  const answer = item => item.values.map(value => optionLabel(value)).join(', ') || (item.type === 'Signature' ? t('cl.signEmpty') : item.mentioned ? t('cl.photoMentioned') : t('cl.noAnswer'))
  const proof = item => {
    const first = item.evidence.find(source => !source.superseded)
    if (!first || item.type === 'Signature') return ''
    const from = first.kind === 'photo' ? t('src.photo') + (first.ai ? t('src.model') : '') : first.kind === 'transcript' ? (first.label.includes('Email') ? t('src.email') : first.label.includes('Customer self-check') ? t('src.customer') : t('src.conversation')) + (first.quote ? ' · “' + first.quote.slice(0, 54) + (first.quote.length > 54 ? '…' : '') + '”' : '')
      : first.kind === 'manual' ? t('src.consultant') : first.kind === 'opendata' ? t('src.monument') : first.kind === 'map' ? t('src.map') : t('src.rule')
    const more = item.evidence.filter(source => !source.superseded).length - 1
    const sure = item.confidence != null && (item.type !== 'Image' || item.values.length) && item.type !== 'Signature' && item.status !== 'conflict' ? ' · ' + Math.round(item.confidence * 100) + '%' : ''
    return '<em class="proof">' + icon(first.kind === 'photo' ? 'camera' : first.kind === 'manual' ? 'pencil' : first.kind === 'opendata' ? 'landmark' : first.kind === 'map' ? 'house' : 'message-circle') + '<span>' + escape(from + (more > 0 ? ' +' + more : '') + sure) + '</span></em>'
  }
  const body = item => {
    const openConflict = item.status === 'conflict' && item.options?.length > 1
    // An upload slot that is not done: the photo waiting on a decision for it (refused or unsure), or the photo behind "needs human".
    const photo = item.type === 'Image' && item.status !== 'filled' && (state.photos.find(image => image.verdict && image.status !== 'accepted' && image.verdict.slotIds?.includes(item.id)) ||
      (item.status === 'needs human' && state.photos.find(image => item.evidence.some(source => source.kind === 'photo' && source.url === image.url))))
    const meterNumberPhoto = item.title === 'Meter number' && item.status !== 'filled' && state.photos.find(image =>
      image.review?.meterText?.meterNumber?.status === 'review' && !image.meterTextReview?.meterNumber)
    const related = item.type === 'Image' ? state.photos.filter(image => image.contextSlot === item.id && !reviewedPhotoSlots(image).includes(item.id)) : []
    return '<div class="check-body">' +
      (item.note ? '<p class="note">' + icon(item.status === 'conflict' ? 'triangle-alert' : 'info') + '<span>' + escape(noteText(item.note)) + '</span></p>' : '') +
      (openConflict ? '<div class="resolve"><b>' + t('cl.which') + '</b>' + item.options.map((option, index) => '<button type="button" class="btn outline" data-action="resolve" data-id="' + item.id + '" data-option="' + index + '">' + icon('check') + '<span>' + escape(option.values.map(value => optionLabel(value)).join(', ')) + '<small>' + escape(labelText(option.evidence.label)) + '</small></span></button>').join('') + '</div>' : '') +
      (item.suggestion ? '<div class="resolve"><b>' + escape(t('cl.evidenceSays', { value: item.suggestion.values.map(value => optionLabel(value)).join(', ') })) + '</b><small>' + escape(item.suggestion.evidence?.label || '') + t('cl.correctionStays') + '</small>' +
        action('reset-edit', t('cl.useEvidence'), 'rotate-ccw', 'outline', 'data-id="' + item.id + '"') + '</div>' : '') +
      item.evidence.map(evidence).join('') + (item.confidence != null && (item.type !== 'Image' || item.values.length) && item.type !== 'Signature' && item.status !== 'conflict' ? '<p class="muted">' + t('cl.confidence', { n: Math.round(item.confidence * 100) }) + '</p>' : '') +
      // Photos linked to this field as context (Deyan): shown with their progress until the field is filled.
      (related.length ? '<div class="photo-related"><b>' + t('ph.related') + '</b>' + related.map(image =>
        action('photo-detail', escape(labelText(image.name)), 'image', 'outline', 'data-id="' + escape(image.id) + '"') +
        (item.status === 'filled' ? '' : renderPhotoProgress(image))).join('') + '</div>' : '') +
      (item.type === 'Signature' ? '' : item.type === 'Image' ?
        (photo ? photoReason(photo.verdict ? photo.verdict.message : photoReviewReason(photo)) + photoReason(reviewDetail(photo)) + action('photo-detail', t('ph.review'), 'arrow-up-right', 'outline', 'data-id="' + escape(photo.id) + '"') : '') +
        action('photo', t('cl.addPhoto'), 'camera', 'outline', 'data-slot="' + item.id + '"') + action('import-photos', t('cl.importLib'), 'images', 'outline', 'data-slot="' + item.id + '"')
        : '<div class="dialog-actions">' + (meterNumberPhoto ? action('photo-detail', t('ph.reviewMeterNumber'), 'arrow-up-right', 'outline', 'data-id="' + escape(meterNumberPhoto.id) + '"') : '') +
          action('edit', item.values.length ? t('cl.correct') : t('cl.add'), 'pencil', 'outline', 'data-id="' + item.id + '"') +
          (item.status === 'needs human' && item.values.length && !state.edits[item.id] ? action('accept', t('cl.confirm'), 'check', 'primary', 'data-id="' + item.id + '"') : '') + '</div>') + '</div>'
  }
  // Export and the other-checklist import sit under the list: the screen opens on the answers, as in the mock.
  return pageHead(t('cl.title'), t('cl.lead', { name: escape(state.checklist?.name || t('cl.example')) })) +
    changeBanner() +
    '<div class="segmented checklist-filter" role="group" aria-label="' + t('cl.filter') + '">' + filters.map(([id, label, total]) => action('filter-' + id, label + ' <i>' + total + '</i>', null, filter === id ? 'selected' : '')).join('') + '</div>' +
    '<div class="checklist">' + ([...sections].map(([name,items]) => '<section class="panel"><div class="check-heading"><h2>' + escape(name) + '</h2><span>' + t('cl.fields', { n: items.length }) + '</span></div>' +
    items.map(item => '<details data-field="' + escape(item.id) + '" class="check-item' + (changed.has(item.id) ? ' changed' : '') + (item.status === 'conflict' ? ' is-conflict' : '') + '"' + (item.status === 'conflict' ? ' open' : '') + '><summary><span><b>' + escape(fieldTitle(item)) + '</b><small>' + escape(answer(item)) + '</small>' + proof(item) + '</span>' +
      (changed.has(item.id) ? '<span class="pill blue">' + t('cl.updated') + '</span>' : '') + (item.type === 'Signature' ? '<span class="pill neutral">' + t('status.signature') + '</span>' : '<span class="pill ' + status[item.status] + '">' + t('status.' + item.status) + '</span>') + icon('chevron-down') + '</summary>' + body(item) + '</details>').join('') + '</section>').join('') ||
      '<p class="empty">' + t('cl.none') + '</p>') + '</div>' +
    '<div class="checklist-tools">' + action('export-json', t('cl.export'), 'download', 'outline') + action('import-checklist', t('cl.other'), 'file-json', 'outline') + '</div>'
}

// Photos sorted into the checklist's upload slots: what is in each slot, what is only suggested, what is missing.
function slotBoard() {
  const slots = new Map()
  for (const item of result.items.filter(item => item.type === 'Image')) if (!slots.has(item.title)) slots.set(item.title, item)
  const thumbs = item => state.photos.filter(image => item.evidence.some(source => source.url === image.url)).slice(0, 3)
  // The latest refused photo meant for this slot: the slot says why and offers to take it again.
  const refused = item => state.photos.find(image => image.status === 'rejected' && image.verdict?.slot === item.title)
  const roleOf = item => Object.keys(boot.guide).find(id => boot.guide[id].field === item.title) || ''
  return '<section class="panel slot-board">' + cardHead(t('ph.slots'), t('ph.slotsLead'), '<span class="pill dark">' + t('ph.slotsFilled', { n: [...slots.values()].filter(item => item.status === 'filled').length, total: slots.size }) + '</span>') +
    '<div class="slot-grid">' + [...slots.values()].map(item => '<div class="slot ' + (item.status === 'filled' ? 'filled' : item.status === 'needs human' ? 'suggested' : 'empty') + '"><div class="slot-thumbs">' +
      (thumbs(item).map(image => '<button type="button" data-action="photo-detail" data-id="' + escape(image.id) + '" aria-label="' + escape(t('ph.open', { name: image.name })) + '"><img src="' + escape(image.url) + '" alt=""></button>').join('') || icon(item.mentioned ? 'image-off' : 'image-plus')) + '</div>' +
      '<b>' + escape(fieldTitle(item)) + '</b><small>' + (item.status === 'filled' ? t('ph.nPhotos', { n: item.evidence.length }) : refused(item) ? t('ph.needsNew') : item.status === 'needs human' ? t('ph.suggested') : item.mentioned ? t('ph.takenNotUploaded') : t('ph.missing')) + '</small>' +
      (item.status !== 'filled' && refused(item) ? '<small class="slot-reason">' + escape(said(refused(item).verdict.message)) + '</small>' : '') +
      // No capture button per slot: the one Take photo on top sorts every photo. Each slot links its example.
      (roleOf(item) ? '<button type="button" class="link slot-example" data-action="guide" data-role="' + roleOf(item) + '" aria-label="' + escape(t('need.show', { title: fieldTitle(item) })) + '">' + icon('image') + t('ph.example') + '</button>' : '') + '</div>').join('') + '</div></section>'
}

function photos() {
  const rejected = state.photos.filter(image => image.status === 'rejected')
  const kept = state.photos.filter(image => image.status !== 'rejected')
  const chips = image => photoFacts(imageFacts(image)).slice(0, 4)
  // Context line and verified meter text, shown on both the verdict card and the plain photo card.
  const notes = image => (contextPhoto(image) ? '<p class="muted">' + t('ph.context') + '</p>' : '') + meterTextLines(image)
  const total = photoCount(state)
  return pageHead(t('ph.title'), t('ph.count', { n: total }) + (boot.visionAvailable ? t('ph.leadVision') : t('ph.leadPlain')),
    // One capture button (the guided camera, every photo sorted by its check) and a small gallery link.
    '<div class="head-actions photo-head">' + action('photo',t('photo.take'),'camera','primary','data-camera') + '<button type="button" class="link photo-gallery" data-action="import-photos">' + icon('images') + t('g.chooseGallery') + '</button></div>') +
    (busy ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    slotBoard() +
    '<section class="photo-grid">' + (kept.length ? kept.map(image => image.verdict ? '<div class="panel photo-card verdict-card">' + verdictCard(image, (image.status === 'accepted' && chips(image).length ? '<p class="chips">' + chips(image).join('') + '</p>' : '') + notes(image)) + '</div>' : '<article class="panel photo-card"><img src="' + escape(image.url) + '" alt="' + escape(labelText(image.name)) + '"><div><h2>' + escape(labelText(image.name)) + '</h2>' +
      renderPhotoProgress(image) + meterTextLines(image) +
      (chips(image).length ? '<p class="chips">' + chips(image).join('') + '</p>' : '') +
      action('photo-detail', photoReviewReason(image) && !image.confirmedSlots?.length ? t('ph.review') : t('ph.details'), 'arrow-up-right', 'outline', 'data-id="' + escape(image.id) + '"') + '</div></article>').join('') : '<p class="empty">' + t('ph.empty') + '</p>') +
    '</section>' + (rejected.length ? '<section class="panel rejected-group" aria-label="' + t('ph.rejectedLabel') + '">' + cardHead(t('ph.rejected', { n: rejected.length }), t('ph.rejectedLead')) + '<div class="photo-grid">' +
      rejected.map(image => verdictCard(image)).join('') + '</div></section>' : '')
}

// ---- The verdict on one photo, and the person's choice. Same card in the guided visit, the Photos tab and the photo dialog.
// A slot by its short subject name (Meter cabinet), or by its checklist title in the shown language.
const slotTitle = (title, lang = getLanguage()) => {
  const slot = photoSlots().find(item => item.title === title)
  return slot?.role ? slotName(slot).title[lang] || slotName(slot).title.en : fieldTitle({ id: slot?.ids[0], title }, lang)
}
// What a person overrode: stored in both languages ({ en, de }); older visits kept English text only.
const despiteText = (despite, lang = getLanguage()) => typeof despite === 'string' ? despite : despite?.[lang] || despite?.en || ''
function verdictState(image) {
  const v = image.verdict
  if (!v) return null
  if (image.status === 'accepted') return image.override ? [t('ph.usedAnyway'), 'amber'] : image.movedBy ? [t('ph.placedByYou'), 'green'] : v.checked || image.confirmedSlots?.length ? [t('ph.accepted'), 'green'] : [t('ph.notChecked'), 'amber']
  if (image.status === 'pending') return [t('ph.pleaseConfirm'), 'amber']
  return v.action === 'wrong' ? [t('ph.wrongSubject'), 'red'] : [t('ph.needsNew'), 'amber']
}
function verdictMessage(image) {
  const v = image.verdict
  if (image.override) return t('ph.despite', { reason: despiteText(image.override.despite) })
  if (image.movedBy) return t('ph.movedBy', { slot: slotTitle(image.movedBy.to) })
  return said(v.message)
}
function moveForm(image, label, button) {
  const slots = photoSlots()
  const current = image.status === 'accepted' ? (image.movedBy?.to || image.verdict.slot) : ''
  const preset = image.verdict.suggested || (image.status === 'accepted' ? '' : image.verdict.slot)
  return '<form class="photo-move" data-id="' + escape(image.id) + '"><label class="field">' + escape(label) + '<select name="slot" required><option value="">' + t('ph.chooseSlotPhoto') + '</option>' +
    slots.filter(slot => slot.title !== current).map(slot => '<option value="' + escape(slot.title) + '"' + (slot.title === preset && image.verdict.action !== 'wrong' ? ' selected' : '') + '>' + escape(slotTitle(slot.title)) + '</option>').join('') +
    '</select></label><button class="btn outline" type="submit">' + escape(button) + '</button></form>'
}
/** The verdict card: what the photo shows, where it went, why it was refused, and what the person can do. */
function verdictCard(image, extra = '') {
  const v = image.verdict
  if (!v) return ''
  const [label, tone] = verdictState(image)
  const where = image.status === 'accepted' ? t('ph.in', { slot: slotTitle(image.movedBy?.to || v.slot) }) : v.slot ? t('ph.for', { slot: slotTitle(v.slot) }) : t('ph.noSlot')
  const id = 'data-id="' + escape(image.id) + '"'
  let actions = ''
  if (image.status === 'rejected' && v.action === 'retake') {
    // "Use anyway" fills the photo's slot; a photo with no slot is moved to one instead.
    actions = '<div class="verdict-actions">' + action('photo-retake', t('ph.takeAgain'), 'camera', 'primary', id) + (v.slotIds?.length ? action('photo-use-anyway', t('ph.useAnyway'), 'check', 'outline', id) : '') + action('remove-photo', t('ph.delete'), 'trash-2', 'ghost', id) + '</div>' +
      (v.slotIds?.length ? '' : moveForm(image, t('ph.useFor'), t('ph.useBtn')))
  } else if (image.status === 'rejected') {
    actions = '<div class="verdict-actions">' + action('photo-retake', t('ph.takeAgain'), 'camera', 'primary', id) +
      (v.suggested ? action('photo-move', t('ph.moveTo', { slot: slotTitle(v.suggested) }), 'arrow-right', 'outline', id + ' data-slot="' + escape(v.suggested) + '"') : '') +
      action('remove-photo', t('ph.delete'), 'trash-2', 'ghost', id) + '</div>' +
      (v.suggested ? '<details class="verdict-more"><summary>' + t('ph.somethingElse') + '</summary>' + moveForm(image, t('ph.itIs'), t('ph.move')) + '</details>' : moveForm(image, t('ph.itIs'), t('ph.move')))
  } else if (image.status === 'pending') {
    actions = moveForm(image, t('ph.which'), t('ph.assignBtn')) + '<div class="verdict-actions">' + action('remove-photo', t('ph.delete'), 'trash-2', 'ghost', id) + '</div>'
  } else {
    // Added to the slot the person chose but checked by nothing: one tap confirms it shows that slot.
    actions = (uncheckedPhoto(image) && v.slotIds?.length ? '<div class="verdict-actions">' + action('photo-confirm', t('ph.confirmSlot'), 'check', 'primary', id) + '</div>' : '') +
      '<details class="verdict-more"><summary>' + t('ph.wrongSlot') + '</summary>' + moveForm(image, t('ph.moveLabel'), t('ph.move')) + '<div class="verdict-actions">' + action('remove-photo', t('ph.delete'), 'trash-2', 'ghost', id) + '</div></details>'
  }
  return '<article class="verdict ' + tone + '" data-photo-id="' + escape(image.id) + '"><button type="button" class="verdict-thumb" data-action="photo-detail" ' + id + ' aria-label="' + escape(t('ph.openPhoto', { name: image.name })) + '"><img src="' + escape(image.url) + '" alt=""></button>' +
    '<div class="verdict-body"><p class="verdict-head"><span class="pill ' + tone + '">' + label + '</span><small>' + escape(where) + '</small></p>' +
    '<p class="verdict-msg" role="status">' + escape(verdictMessage(image)) + '</p>' + photoReason(reviewDetail(image)) + extra + actions + '</div></article>'
}

// The person's choice on a verdict. Every choice is kept on the photo, so the record shows who decided what.
function usePhotoAnyway(image) {
  const v = image.verdict
  image.status = 'accepted'
  // The reason is kept in both languages, so the card, the handover and the export each show their own.
  const despite = v.quality.length ? issueText(v.quality.map(item => item.code), v.slotRole) : { en: v.message.en.replace(/\.$/, ''), de: (v.message.de || v.message.en).replace(/\.$/, '') }
  image.override = { despite, at: new Date().toISOString(), action: v.action }
  image.confirmedSlots = v.slotIds
  reportPhotoFeedback(image, [{ name: 'photo_verdict_overridden', value: true, key: 'verdict', comment: v.action + ': ' + v.message.en }])
}
function movePhoto(image, title) {
  const slot = photoSlots().find(item => item.title === title)
  if (!slot) return false
  image.movedBy = { from: image.verdict.slot, to: title, at: new Date().toISOString(), was: image.status }
  image.status = 'accepted'
  image.confirmedSlots = slot.ids
  if (image.verdict.quality.length) image.override = { despite: issueText(image.verdict.quality.map(item => item.code), slot.role), at: image.movedBy.at, action: image.verdict.action }
  image.role = slot.role
  reportPhotoFeedback(image, [{ name: 'photo_slot_overridden', value: title !== image.verdict.slot, key: 'slot', comment: 'verdict ' + image.verdict.action + ' for ' + (image.verdict.slot || 'no slot') + '; person chose ' + title }])
  return true
}

function imageFacts(image) {
  const facts = image.review?.findings?.facts || (image.labelled ? image.facts : {}) || {}
  // Meter number and 1.8.0 reading checked by OCR are shown (and confirmed) as meter text, not as chips.
  if (!image.review?.meterText) return facts
  const { meterReading, meterNumber, ...context } = facts
  return context
}

// The photo check's own, more specific reason (e.g. "add a photo with the serial number"), shown under the
// verdict while the photo waits on a decision. The verdict still decides; this only says what to do next.
function reviewDetail(image) {
  const detail = image.verdict && image.status !== 'accepted' && !image.override ? image.review?.quality?.[0] : null
  return detail?.en && detail.en !== image.verdict.message?.en ? detail : null
}

function photoReason(reason) {
  return reason ? '<p class="muted">' + escape(said(reason)) + '</p>' : ''
}

function photoFacts(facts) {
  return Object.entries(facts || {}).map(([key, value]) => '<span class="pill neutral">' +
    (key === 'obstacles' ? String(value).split(', ').map(part => '<span>' + escape(part) + '</span>').join(', ') : escape(getLanguage() === 'de' ? factDe(value) : value)) + '</span>')
}

function meterTextLines(image) {
  return Object.entries(image.review?.meterText || {}).filter(([key, item]) => Object.hasOwn(meterTextKeys, key) && (item.status === 'verified' || image.meterTextReview?.[key] === 'yes')).map(([key, item]) =>
    '<p><b>' + t(meterTextKeys[key]) + '</b> <span>' + escape(item.value) + '</span></p>').join('')
}

function photoReviewLabel(image) {
  // Saved, the check still running (or not yet run): the photo is kept and fills nothing yet.
  if (image.review?.status === 'pending' && !image.verdict) return photoChecks.has(image.id) ? t('ph.checking') : t('ph.checkPending')
  if (image.verdict) return verdictState(image)[0]
  if (image.confirmedSlots?.length) return t('ph.confirmedBy')
  // The live check did not answer (Deyan): said so, with "Retry photo check" next to it.
  if (image.review?.status === 'unavailable' && boot.visionAvailable) return t('ph.checkFailed')
  if (image.review?.status === 'retake' || (image.sample && image.quality?.length)) return t('ph.retake')
  if (reviewedPhotoSlots(image).length || image.sample) return t('ph.evidence')
  return t('ph.needsConfirm')
}

// Saving and checking are separate steps (Deyan): a photo is saved first, then checked in the background.
// This block says where the photo is (saving, saved, not saved, checking, failed) and offers the retry for that step.
function renderPhotoProgress(image) {
  const saveStatus = photoSaves.get(image.id)
  const photoId = 'data-id="' + escape(image.id) + '"'
  const retake = !image.verdict && (image.review?.status === 'retake' || (image.sample && image.quality?.length))
  return '<div class="photo-progress" data-photo-progress="' + escape(image.id) + '"><div role="status">' +
    '<p><strong>' + photoReviewLabel(image) + '</strong></p>' +
    '<p class="muted">' + (saveStatus === 'saving' ? t('ph.saving') : saveStatus === 'error' ? t('ph.saveError') :
      contextPhoto(image) ? t('ph.context') : t('ph.saved')) + '</p>' +
    photoReason(image.verdict ? null : photoReviewReason(image)) + '</div>' +
    (saveStatus === 'error' ? action('retry-photo-save', t('ph.retrySave'), 'refresh-cw', 'outline', photoId) :
      !saveStatus && boot.visionAvailable && !photoChecks.has(image.id) && ['pending', 'unavailable'].includes(image.review?.status) ?
        action('retry-photo-check', t('ph.retryCheck'), 'refresh-cw', 'outline', photoId) : '') +
    (retake ? action('photo-retake', t('ph.retakeBtn'), 'camera', 'outline', photoId) : '') + '</div>'
}

/** Redraw after a photo's save or check moved on, keeping open checklist rows open and the photo dialog current. */
function refreshPhotoProgress(image) {
  const expanded = new Set([...main.querySelectorAll('details[data-field][open]')].map(row => row.dataset.field))
  render()
  for (const row of main.querySelectorAll('details[data-field]')) if (expanded.has(row.dataset.field)) row.open = true
  const progress = dialog.querySelector('[data-photo-progress]')
  if (dialog.open && progress?.dataset.photoProgress === image.id) progress.outerHTML = renderPhotoProgress(image)
}

// Visit context: a photo kept with the visit that fits no checklist slot. It is shown to the planner as
// context, never fills a slot and never counts as done. With a verdict, only an unsure photo with no slot
// is context; one that fills a slot, or was refused (retake, wrong subject), is not.
function contextPhoto(image) {
  if (image.atlasDeviceId || image.sample || reviewedPhotoSlots(image).length) return false
  if (image.verdict) return image.status === 'pending' && !image.verdict.slot
  return true
}

const meterTextKeys = { meterReading: 'mt.reading', meterNumber: 'mt.number' }

function meterTextPanel(image) {
  const readings = Object.entries(image.review?.meterText || {}).filter(([key]) => Object.hasOwn(meterTextKeys, key))
  if (!readings.length) return ''
  return '<section class="panel handover-card"><h3>' + t('mt.title') + '</h3>' + readings.map(([key, item]) => {
    const decision = image.meterTextReview?.[key]
    const status = item.status === 'verified' ? t('mt.verified') : decision === 'yes' ? t('mt.confirmed') : decision === 'no' ? t('mt.rejected') : t('mt.question')
    const buttons = item.status === 'verified' ? '' : '<div class="dialog-actions">' + ['yes', 'no'].map(choice =>
      action('meter-text-review', choice === 'yes' ? t('common.yes') : t('common.no'), null, 'outline',
        'data-id="' + escape(image.id) + '" data-key="' + key + '" data-choice="' + choice + '" aria-pressed="' + (decision === choice) + '"')).join('') + '</div>'
    return '<div class="summary-row"><b>' + t(meterTextKeys[key]) + '</b> <strong>' + escape(item.value) + '</strong><p class="muted">' + status + '</p>' +
      (item.alternative ? '<p><span>' + t('mt.ocr') + '</span> <span>' + escape(item.alternative) + '</span></p>' : '') + buttons + '</div>'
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
    const copy = '<li class="photo-reference"><p>' + escape(item.text) + '</p><ul class="photo-source-links">' +
      [...sources.values()].map(({ url, title }) => '<li><a href="' + escape(url.href) + '" target="_blank" rel="noopener noreferrer">' +
        '<span><b>' + escape(title) + '</b><small>' + escape(url.hostname.replace(/^www\./, '')) + '</small></span>' + icon('external-link') + '</a></li>').join('') + '</ul></li>'
    groups[kind === 'price' ? 'price' : 'guidance'].push(copy)
  }
  const section = (title, items) => '<h5>' + title + '</h5><ul class="photo-reference-list">' + items.join('') + '</ul>'
  return '<section class="photo-references"><h4 tabindex="-1" data-photo-source-start>' + t('inv.refs') + '</h4>' +
    (groups.guidance.length ? section(t('inv.guidance'), groups.guidance) : '') +
    (groups.price.length ? section(t('inv.prices'), groups.price) : '') +
    (!groups.guidance.length && !groups.price.length ? '<p class="muted">' + (data.searchStatus === 'unavailable' ? t('inv.refsUnavailable') : t('inv.refsNone')) + '</p>' : '') +
    (data.searchStatus === 'sourced' && !groups.price.length ? '<p class="muted">' + t('inv.noPrice') + '</p>' : '') + '</section>'
}

function photoInvestigation(image) {
  if (photoInvestigations.has(image.id)) return '<p role="status">' + t('inv.running') + '</p>'
  const data = image.infrastructureReview
  if (!data) return boot.visionAvailable && image.url.startsWith('data:')
    ? action('investigate-photo', t('inv.start'), 'search', 'outline', 'data-id="' + escape(image.id) + '"') : ''
  const preferred = getLanguage()
  return '<section class="photo-investigation"><header><h3>' + t('inv.title') + '</h3>' + action('photo-sources', t('inv.view'), 'arrow-down', 'outline') + '</header>' +
    (data.observations.length ? '<section class="photo-observations"><h4>' + t('inv.visible') + '</h4><ul>' + data.observations.map(text => '<li>' + escape(text) + '</li>').join('') + '</ul></section>' : '') +
    (data.concerns.length ? '<section class="photo-review-concerns"><h4>' + t('inv.whatVerify') + '</h4>' : '') +
    data.concerns.map((item, index) => {
      const decision = image.infrastructureDecisions?.[planningDecisionKey(item)]
      return '<article class="photo-concern"><h5>' + escape(item.possibility) + '</h5>' + photoRecommendation(item) +
        '<div class="photo-decision"><p>' + t('inv.include') + '</p><div class="dialog-actions">' + ['yes', 'no'].map(choice =>
          action('photo-planning-review', choice === 'yes' ? t('common.yes') : t('common.no'), null, 'outline',
            'data-id="' + escape(image.id) + '" data-index="' + index + '" data-choice="' + choice + '" aria-pressed="' + (decision === choice) + '"')).join('') + '</div></div></article>'
    }).join('') +
    (data.concerns.length ? '<p class="muted">' + t('inv.verify') + '</p></section>' : '<p class="muted">' + t('inv.none') + '</p>') +
    photoReferences(data) +
    // Research written in another language than the app's offers a refresh in the app's language.
    (boot.visionAvailable && image.url.startsWith('data:') ? action('investigate-photo', !data.language || data.language === preferred ? t('inv.refresh') : preferred === 'de' ? t('inv.refreshDe') : t('inv.refreshEn'),
      'refresh-cw', 'outline', 'data-id="' + escape(image.id) + '"') : '') + '</section>'
}

// The planning recommendation of a concern (Deyan), labelled in the app's language (rec.<code> in i18n.mjs).
const recommendations = ['keep', 'monitor', 'reorganize', 'repair', 'renovate', 'replace', 'check_first']

function photoRecommendation(item) {
  const label = recommendations.includes(item.recommendation) ? t('rec.' + item.recommendation) : ''
  return '<dl class="photo-recommendation">' + (label ? '<dt>' + t('inv.ai') + '</dt><dd><span class="pill neutral">' + label + '</span></dd>' : '') +
    '<dt>' + t('inv.evidence') + '</dt><dd>' + escape(item.visibleBasis) + '</dd>' +
    '<dt>' + (label ? t('inv.first') : t('inv.next')) + '</dt><dd>' + escape(item.nextStep) + '</dd>' +
    (item.whenToEscalate ? '<dt>' + t('inv.escalate') + '</dt><dd>' + escape(item.whenToEscalate) + '</dd>' : '') + '</dl>'
}

const planningDecisionKey = item => JSON.stringify(item.recommendation
  ? [item.possibility, item.visibleBasis, item.nextStep, item.recommendation, item.whenToEscalate]
  : [item.possibility, item.visibleBasis, item.nextStep])

function photoPlanningHandover() {
  const approved = state.photos.flatMap(image => (image.infrastructureReview?.concerns || []).filter(item =>
    image.infrastructureDecisions?.[planningDecisionKey(item)] === 'yes').map(item => ({ item, image })))
  if (!approved.length) return ''
  return '<section class="panel handover-card"><h2>' + t('ho.photoFollowUps') + '</h2>' + approved.map(({ item, image }) =>
    '<div class="summary-row"><b>' + escape(item.possibility) + '</b>' + photoRecommendation(item) +
    action('photo-detail', t('ph.details'), 'image', 'outline', 'data-id="' + escape(image.id) + '"') + '</div>').join('') + '</section>'
}

function photoContextHandover() {
  const images = state.photos.filter(image => contextPhoto(image) || image.contextNote)
  if (!images.length) return ''
  const fields = activeFields()
  return '<section class="panel handover-card"><h2>' + t('ho.photoContext') + '</h2>' + images.map(image => {
    const linked = fields.find(field => field.id === image.contextSlot)
    return '<div class="summary-row"><b>' + escape(labelText(image.name)) + '</b>' +
    (linked ? '<p><b>' + t('ho.linkedField') + '</b> <span>' + escape(fieldTitle(linked)) + '</span></p>' : '') +
    (image.contextNote ? '<p>' + escape(image.contextNote) + '</p>' : '') +
    (image.infrastructureReview?.observations || []).map(text => '<p>' + escape(text) + '</p>').join('') +
    '<div class="slot-thumbs"><button type="button" data-action="photo-detail" data-id="' + escape(image.id) + '" aria-label="' + t('ph.details') + '"><img src="' + escape(image.url) + '" alt="' + escape(labelText(image.name)) + '"></button></div></div>'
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
    const result = await request('/api/investigate-photo', { image: image.url, language: getLanguage() })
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
  const retakeFor = image.retakeSlot && slots.find(field => field.id === image.retakeSlot)
  modal(escape(labelText(image.name)), '<div class="photo-detail"><img class="guide-example" src="' + escape(image.url) + '" alt="' + escape(labelText(image.name)) + '">' +
    (image.verdict ? '<p class="verdict-msg"><strong>' + photoReviewLabel(image) + '</strong> · ' + escape(verdictMessage(image)) + '</p>' + photoReason(reviewDetail(image)) + (image.status === 'rejected' ? '<div class="dialog-actions">' +
      action('photo-retake', t('ph.takeAgain'), 'camera', 'primary', 'data-id="' + escape(image.id) + '"') + (image.verdict.action === 'retake' && image.verdict.slotIds?.length ? action('photo-use-anyway', t('ph.useAnyway'), 'check', 'outline', 'data-id="' + escape(image.id) + '"') : '') + '</div>' : '') : '') +
    // Saving and checking, each with its own retry (Deyan).
    renderPhotoProgress(image) +
    (retakeFor ? '<p class="muted">' + escape(t('ph.retakeFor', { slot: fieldTitle(retakeFor) })) + '</p>' : '') +
    '<form id="photo-context-form" data-id="' + escape(id) + '"><label class="field">' + t('ph.contextNote') + '<textarea name="note" rows="2" maxlength="1000">' + escape(image.contextNote || '') + '</textarea></label><div class="dialog-actions"><button class="btn outline" type="submit">' + t('ph.saveNote') + '</button></div></form>' +
    '<form id="photo-context-link" data-id="' + escape(id) + '"><label class="field">' + t('ph.linkContext') + '<select name="slot"><option value="">' + t('ph.noField') + '</option>' +
    slots.map(field => '<option value="' + escape(field.id) + '"' + (field.id === image.contextSlot ? ' selected' : '') + '>' + escape(fieldTitle(field) + ' · ' + sectionLabel(field.section)) + '</option>').join('') +
    '</select></label><p class="muted">' + t('ph.linkLead') + '</p><button class="btn outline" type="submit">' + t('ph.linkSave') + '</button></form>' +
    (read.length ? '<p class="chips"><b>' + t('ph.readFrom') + '</b> ' + read.join('') + '</p>' : '') +
    (visibleText.length ? '<p><b>' + t('ph.visibleText') + '</b></p><ul>' + visibleText.map(line => '<li>' + escape(line) + '</li>').join('') + '</ul>' : '') +
    '<div data-photo-meter-text>' + meterTextPanel(image) + '</div><div data-photo-research="' + escape(image.id) + '">' + photoInvestigation(image) + '</div>' +
    '<form id="photo-form" data-id="' + escape(id) + '"><label class="field">' + t('ph.slot') + '<select name="slot" required><option value="">' + t('ph.chooseSlot') + '</option>' +
    slots.map(field => '<option value="' + field.id + '"' + (field.id === (suggestions[0] || image.slots?.[0]) ? ' selected' : '') + '>' + escape(fieldTitle(field) + ' · ' + sectionLabel(field.section)) + '</option>').join('') + '</select></label>' +
    '<label class="field inline"><input type="checkbox" name="confirmed" required>' + t('ph.canSee') + '</label>' +
    '<div class="dialog-actions"><button class="btn primary" type="submit">' + t('ph.assign') + '</button>' +
    // One "Take again" per dialog: the rejected verdict and a poor unjudged photo already offer theirs.
    (image.status === 'rejected' || (!image.verdict && (image.review?.status === 'retake' || (image.sample && image.quality?.length))) ? '' : action('photo-retake',t('ph.retakeBtn'),'camera','outline','data-id="' + escape(id) + '"')) +
    action('remove-photo',t('ph.remove'),'trash-2','outline','data-id="' + escape(id) + '"') + '</div></form>' +
    photoReadingsForm(image) + '</div>')
}

// Fuse type, board material and the 1.8.0 reading suggested by the photo model. They stay out of the
// checklist rules until the consultant confirms them here; uncertain values are not pre-filled.
function photoReadingsForm(image) {
  const suggestions = photoReadingSuggestions(image).filter(item => !(image.review?.meterText && item.key === 'meterReading'))
  if (!suggestions.length) return ''
  const confirmed = confirmedPhotoReadings(image)
  const control = item => photoReadingChoices[item.key]
    ? '<select name="' + item.key + '"><option value="">' + t('ph.notConfirmed') + '</option>' + photoReadingChoices[item.key].map(choice => '<option' + (choice === item.prefill ? ' selected' : '') + '>' + escape(choice) + '</option>').join('') + '</select>'
    : '<input name="' + item.key + '" inputmode="decimal" placeholder="' + escape(item.level === 'confident' ? '' : t('ph.readIt')) + '" value="' + escape(item.prefill) + '">'
  return '<form id="photo-readings-form" data-id="' + escape(image.id) + '"><h3>' + t('ph.values') + '</h3>' +
    '<p class="muted">' + t('ph.valuesLead') + '</p>' +
    suggestions.map(item => '<label class="field">' + escape(item.title) + ' <small>' +
      escape(confirmed[item.key] ? t('ph.confirmed') : t('ph.suggestedValue', { value: item.value, p: Math.round(item.confidence * 100) }) + (item.level === 'confident' ? '' : t('ph.uncertain'))) +
      '</small>' + control(item) + '</label>').join('') +
    '<label class="field inline"><input type="checkbox" name="confirmed" required>' + t('ph.checked') + '</label>' +
    '<div class="dialog-actions"><button class="btn primary" type="submit">' + t('ph.confirmValues') + '</button></div></form>'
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
  // The handover opens in the record's language; the switch above it changes it for this record.
  // The handover follows the app's language (EN | DE in the top bar, or the switch above it).
  language = getLanguage()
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
  return pageHead(title, escape([state.name, addressOf(state)].filter(Boolean).join(' · ')), '<div class="head-actions"><div class="segmented" aria-label="' + t('ho.language') + '">' +
    action('en','English',null,!de ? 'selected' : '', 'aria-pressed="' + !de + '"') + action('de','Deutsch',null,de ? 'selected' : '', 'aria-pressed="' + de + '"') + '</div>' +
    action('print', de ? 'Drucken / PDF' : 'Print / PDF', 'printer', 'outline') + '</div>') +
    '<div lang="' + language + '">' + spatialHandover(language) + photoPlanningHandover() + photoContextHandover() + '<section class="panel handover-card">' + cardHead(de ? 'Besuchsübersicht' : 'Visit summary', de ? 'Für die Planung und Angebotserstellung.' : 'For design and offer preparation.') +
    '<dl class="brief">' + brief.map((value,i) => '<div><dt>' + labels[i] + '</dt><dd' + (i === 1 && /^“/.test(value) ? ' class="quote"' : '') + '>' + escape(value || fallback) + '</dd></div>').join('') +
    (f.wallboxLocation ? '<div><dt>' + (de ? 'Stellplatz zum Laden' : 'Parking for charging') + '</dt><dd>' + escape(f.wallboxLocation) + '</dd></div>' : '') +
    keyFacts.map(([en, deLabel, item]) => '<div><dt>' + (de ? deLabel : en) + '</dt><dd>' + escape(item.values.map(shown).join(', ')) + (item.status === 'filled' ? '' : ' <span class="pill ' + (item.status === 'conflict' ? 'red' : 'amber') + '">' + t('status.' + item.status) + '</span>') + '</dd></div>').join('') + '</dl></section>' +
    '<div class="handover-grid">' + [[risks,3], [pending,4]].map(([list,i]) => '<section class="panel handover-card"><h2>' + labels[i] + '</h2>' +
      (list.length ? list.map(item => '<div class="summary-row"><div class="row-title"><b>' + escape(item.title[language]) + '</b>' + orderTag(item, language) + '</div><p>' + escape(item.description[language]) + '</p></div>').join('') : '<p class="muted">' + (de ? 'Keine offenen Punkte.' : 'No open items.') + '</p>') + '</section>').join('') +
    '</div><section class="panel handover-card"><h2>' + labels[5] + '</h2>' + (result.promises.length ? result.promises.map(evidence).join('') : '<p class="muted">' + (de ? 'Keine Zusagen erfasst.' : 'No commitments captured.') + '</p>') + '</section>' +
    (email ? '<section class="panel handover-card follow-up"><h2>' + (de ? 'Nachfrage an die Kundschaft (Entwurf)' : 'Follow-up to the homeowner (draft)') + '</h2>' +
      '<p class="muted">' + (de ? 'Nur ein Entwurf: Prüfen und selbst versenden. Es wird nichts automatisch verschickt.' : 'A draft only: check it and send it yourself. Nothing is sent automatically.') + '</p>' +
      '<textarea class="email-draft" readonly rows="' + (email.split('\n').length + 1) + '" aria-label="' + (de ? 'E-Mail-Entwurf' : 'Email draft') + '">' + escape(email) + '</textarea>' +
      '<div class="dialog-actions">' + action('copy-email', de ? 'Entwurf kopieren' : 'Copy draft', 'copy', 'outline') + '</div></section>' : '') + rejectedHandover(de) + '</div>'
}

// Refused photos are listed for the planner: what was uploaded, for which slot, and why. They fill nothing.
function rejectedHandover(de) {
  const list = state.photos.filter(image => image.status === 'rejected')
  const overridden = state.photos.filter(image => image.override)
  const lang = de ? 'de' : 'en'
  // Photos placed in a slot that nothing checked: listed so the planner knows a person still has to look.
  const unchecked = state.photos.filter(uncheckedPhoto)
  const notChecked = unchecked.length ? '<section class="panel handover-card unchecked-photos"><h2>' + t('ho.notCheckedTitle', {}, lang) + '</h2><p class="muted">' + t('ho.notCheckedLead', {}, lang) + '</p>' +
    unchecked.map(image => '<div class="summary-row"><div class="row-title"><b>' + escape(image.file || image.name) + '</b><span class="pill amber">' + t('ho.notChecked', {}, lang) + '</span></div><p>' +
      escape(t('ph.in', { slot: slotTitle(image.verdict.slot, lang) }, lang)) + '</p></div>').join('') + '</section>' : ''
  if (!list.length && !overridden.length) return notChecked
  const heading = list.length && overridden.length ? (de ? 'Abgelehnte und trotzdem verwendete Fotos' : 'Rejected and overridden photos') : list.length ? (de ? 'Abgelehnte Fotos' : 'Rejected photos') : (de ? 'Trotzdem verwendete Fotos' : 'Photos used despite the check')
  return '<section class="panel handover-card rejected-photos"><h2>' + heading + '</h2><p class="muted">' +
    (list.length ? (de ? 'Abgelehnte Fotos sind mit Grund aufbewahrt und füllen kein Feld der Checkliste.' : 'Rejected photos are kept with the reason and fill no checklist field.') : '') +
    (overridden.length ? (de ? ' Trotzdem verwendete Fotos füllen ihr Feld, mit Ihrem Vermerk.' : ' Photos used anyway fill their slot, marked with your decision.') : '') + '</p>' +
    list.map(image => '<div class="summary-row"><div class="row-title"><b>' + escape(image.file || image.name) + '</b><span class="pill ' + (image.verdict?.action === 'wrong' ? 'red' : 'amber') + '">' +
      (de ? (image.verdict?.action === 'wrong' ? 'falsches Motiv' : 'neues Foto nötig') : (image.verdict?.action === 'wrong' ? 'wrong subject' : 'needs a new photo')) + '</span></div><p>' +
      escape((image.verdict?.slot ? t('ph.for', { slot: slotTitle(image.verdict.slot, lang) }, lang) + '. ' : '') + (image.verdict?.message?.[lang] || image.verdict?.message?.en || '')) + '</p></div>').join('') +
    overridden.map(image => '<div class="summary-row"><div class="row-title"><b>' + escape(image.file || image.name) + '</b><span class="pill amber">' + (de ? 'trotzdem verwendet' : 'used anyway') + '</span></div><p>' +
      escape(t('ph.despite', { reason: despiteText(image.override.despite, lang) }, lang)) + '</p></div>').join('') + '</section>' + notChecked
}

function spatialHandover(lang = getLanguage()) {
  if (!state.spatial) return ''
  const { floors, devices, completedAt } = state.spatial
  const say = (key, vars) => t(key, vars, lang)
  return '<section class="panel handover-card"><h2>' + say('sp.title') + '</h2><p class="muted">' + (completedAt ? escape(say('sp.confirmed', { at: completedAt })) : say('sp.incomplete')) + '</p>' +
    floors.map(floor => '<h3>' + escape(floor.name) + '</h3>' + floor.rooms.map(room => '<div class="summary-row"><b>' + escape(room.name) + '</b> · ' + escape(room.walk) +
      devices.filter(d => d.roomId === room.id).map(device => '<p>' + escape(device.name) + ' · ' + say(device.positionConfirmed ? 'sp.posConfirmed' : 'sp.posUnconfirmed') +
        ' · ' + say('sp.pin', { x: Math.round(device.x * 100), y: Math.round(device.y * 100) }) + '</p>' + ['cabinet','meter'].map(kind => {
          const photo = device.photos[kind]
          return photo ? '<figure><img style="max-width:220px;max-height:160px" src="' + escape(photo.url) + '" alt="' + escape(device.name + ' ' + say('sp.kind.' + kind)) + '"><figcaption>' + escape(say('sp.kind.' + kind)) + ' · ' + say(photo.confirmedAt ? 'sp.human' : 'sp.needs') +
            (photo.values ? ' · ' + escape(say('sp.serial', { serial: photo.values.serial })) + ' · 1.8.0 ' + escape(photo.values.reading) + ' kWh' : '') + '</figcaption></figure>' : '<p>' + escape(say('sp.missing', { kind: say('sp.kind.' + kind) })) + '</p>'
        }).join('')).join('') + '</div>').join('')).join('') + '</section>'
}

// Suite names come from the server in English: shown in the app's language where they are known.
function suiteLabel(label) {
  const text = String(label || '')
  const known = { 'Scripted variants': 'eval.suite.scripted', 'Hand-written visits': 'eval.suite.manual', 'Model-generated transcripts': 'eval.suite.model' }
  if (known[text]) return t(known[text])
  if (/^Reonic transcript \(/.test(text)) return t('eval.suite.real1')
  const many = text.match(/^Reonic transcripts 1 to (\d+)/)
  if (many) return t('eval.suite.realN', { n: many[1] })
  if (/^Synthetic cases/.test(text)) return t('eval.suite.synthetic')
  return text
}

function evaluationPage() {
  const report = modelEvaluation || evaluation
  const value = text => text == null ? t('eval.noAnswer') : optionLabel(String(text))
  return pageHead(t('eval.title'), t('eval.lead'), boot.connected ? action('evaluate-model', t('eval.run'), 'flask-conical', 'primary', busy ? 'disabled' : '') : '') +
    (busy ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    (!report ? '<p class="empty">' + t('eval.loading') + '</p>' : '<div class="handover-grid">' +
    report.suites.map(suite => '<section class="panel handover-card eval-card"><div class="eval-head"><h2>' + escape(suiteLabel(suite.label)) + '</h2><b class="eval-score">' + suite.correct + '/' + suite.fields + '</b></div><div class="bar eval-bar"><i style="width:' + Math.round(100 * suite.correct / suite.fields) + '%"></i></div><p class="metric">' +
      Math.round(100 * suite.correct / suite.fields) + '%</p><p class="muted">' + escape(t(suite.real ? 'eval.checksReal' : 'eval.checksField', { correct: suite.correct, fields: suite.fields, visits: t('eval.visits', { n: suite.visits }) })) + '</p>' +
      (suite.real && !modelEvaluation ? '<p class="muted">' + t('eval.localOnly') + '</p>' : '') +
      (suite.real ? '<p class="muted">' + t('eval.traps') + '</p>' : '') + '<h3>' + t('eval.calibration') + '</h3>' +
      '<div class="chart-key"><i></i> ' + t('eval.predicted') + ' <i></i> ' + t('eval.observed') + '</div>' +
      suite.calibration.map(bin => '<div class="chart-row"><span>' + Math.round(bin.min * 100) + '–' + Math.round(bin.max * 100) + '% · n=' + bin.count + '</span><div><div class="bar predicted" style="--width:' + (bin.predicted * 100) + '%">' + Math.round(bin.predicted * 100) + '%</div><div class="bar observed" style="--width:' + (bin.observed * 100) + '%">' + Math.round(bin.observed * 100) + '%</div></div></div>').join('') +
      (suite.misses.length ? '<details><summary>' + t('eval.missed', { n: suite.misses.length }) + '</summary><ul>' +
        suite.misses.map(miss => '<li>' + escape(t('eval.miss', { visit: miss.visit, field: fieldTitle({ title: miss.field }), expected: value(miss.expected), actual: value(miss.actual) })) + (miss.why ? '<small class="muted"> (' + escape(miss.why) + ')</small>' : '') + '</li>').join('') + '</ul></details>' : '') +
      '</section>').join('') + '</div><p class="evaluation-note">' + t('eval.note') + '</p>' +
      '<section class="panel handover-card"><h2>' + t('eval.sample') + '</h2>' + report.sample.map(segment => '<p><b>' + escape(segment.speaker) + '</b> ' + escape(segment.text) + '</p>').join('') + '</section>')
}

// Dialogs: the close button comes first in the tab order, Tab stays inside, and focus returns where it was.
let dialogOpener = null
function modal(title, body) {
  dialog.innerHTML = '<div class="dialog-head"><button type="button" class="icon-button dialog-close" aria-label="' + t('common.close') + '" data-action="close">' + icon('x') + '</button><h2>' + title + '</h2></div>' + body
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
  const output = exportChecklist(result, { name: state.name, photos: state.photos, marks: state.talkMarks, followUpAnswers: state.followUpAnswers, segments: state.segments, extracted: state.extracted })
  modal(t('dlg.export'), '<p class="muted">' + t('dlg.exportLead') + '</p>' +
    '<pre id="export-json" class="export" tabindex="0">' + escape(JSON.stringify(output, null, 2)) + '</pre><div class="dialog-actions">' +
    action('download-json', t('common.download'), 'download', 'primary') + action('copy-json', t('common.copy'), 'copy', 'outline') + '</div>')
}

function downloadExport() {
  const blob = new Blob([JSON.stringify(exportChecklist(result, { name: state.name, photos: state.photos, marks: state.talkMarks, followUpAnswers: state.followUpAnswers, segments: state.segments, extracted: state.extracted }), null, 2)], { type: 'application/json' })
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'reonic-checklist-' + state.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.json' })
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function showChecklistPicker() {
  modal(t('dlg.other'), '<p class="muted">' + t('dlg.otherLead') + '</p><div class="dialog-actions">' +
    action('upload-checklist', t('dlg.importChecklist'), 'upload', 'primary') + action('sample-checklist', t('dlg.sampleChecklist'), 'file-json', 'outline') +
    (state.checklist ? action('default-checklist', t('dlg.backExample'), 'rotate-ccw', 'outline') : '') + '</div>')
}

// Stretch goal "more sources": an email or message from the homeowner fills what the visit did not cover.
function showMessageForm() {
  modal(t('msg.title'), '<p class="muted">' + t('msg.lead') + '</p>' +
    '<form id="message-form"><label class="field">' + t('msg.from') + '<input name="from" value="' + t('conv.homeowner') + '" required></label><label class="field">' + t('msg.message') + '<textarea name="message" rows="6" required placeholder="' + t('msg.placeholder') + '"></textarea></label><button class="btn primary" type="submit">' + t('msg.submit') + '</button></form>')
}

function showGuide(id) {
  const entry = boot.guide[id] && guideEntry(id, boot.guide[id])
  if (!entry) return
  modal(escape(entry.title), '<img class="guide-example" src="/photo/' + entry.image + '" alt="' + escape(t('ph.exampleAlt', { title: entry.title })) + '"><p class="muted">' + escape(entry.hint) + '</p><div class="dialog-actions">' +
    action('photo',t('ph.capture'),'camera','primary','data-role="' + id + '"') +
    (state.sample ? action('sample-retake',t('ph.sampleRetake'),'image','outline','data-role="' + id + '"') : '') + '</div>')
}

function showTranscript() {
  const options = '<div class="dialog-actions">' + action('upload-transcript',t('tr.import'),'file-text','outline') +
    action('import-audio',t('tr.importRec'),'upload','outline', busy || recording ? 'disabled' : '') +
    action('add-message',t('tr.addMsg'),'mail','outline') +
    [1,2,3].map(id => action('sample-transcript',t('tr.sample', { n: id }),null,'outline','data-id="' + id + '"')).join('') + '</div>'
  const text = state.segments.filter(segment => !segment.reference).map(segment => segment.speaker + ': ' + segment.text).join('\n')
  modal(t('tr.title'), '<p class="muted">' + t('tr.lead') + '</p>' + options +
    '<form id="transcript-form"><label class="field">' + t('tr.label') + '<textarea name="transcript" rows="9" placeholder="' + t('tr.placeholder') + '">' + escape(text) + '</textarea></label><button class="btn primary" type="submit">' + t('tr.analyze') + '</button></form>')
}

// `slot` is set when the user adds a photo from a checklist item: the photo then goes to that slot.
function focusRole(nextRole, slot, library = false, replace = '', original = '') {
  // A photo for a checklist field is expected to show that field's subject (Deyan).
  const field = slot && activeFields().find(item => item.id === slot)
  role = nextRole || (field && Object.keys(boot.guide).find(key => boot.guide[key].field === field.title)) || ''
  targetSlot = slot || ''
  replacePhotoId = replace
  retakeOf = original || replace
  if (dialog.open) dialog.close()
  // The guided visit opens the guided camera (camera.mjs, guide.mjs); here the phone's own camera or the library.
  $(library ? '#photos-input' : '#photo-input').click()
}

async function analyzeTranscript(segments) {
  state.segments = segments
  state.extracted = null
  save()
  if (!boot.connected || !segments.length) return render()
  const visitId = state.id
  busy = t('busy.analyzing')
  if (pipeline) pipeline.transcript = 'working'
  render()
  try {
    const extraction = await request('/api/analyze-transcript', { segments, ...visitContext() })
    if (state.id === visitId && state.segments === segments) state.extracted = extraction
  } catch (error) {
    notify(error.message + t('toast.localAnalysis'))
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
  if (recording || busy) return notify(t('toast.finishCapture'))
  let visit
  try { visit = await request('/api/case/' + number) } catch (error) { return notify(error.message) }
  clearAudio()
  // Named like the demo dialog names it, so the record and the dialog agree.
  state = { ...blank(), name: DEMO_CASES[number] ? t('demo.visit', { n: number, label: t('demo.case' + number) }) : visit.name.replace(/^First appointment - /, ''), place: '', caseId: visit.id, language: getLanguage() }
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
  if (recording || busy) return
  recordingPaused = false
  liveRetries = 0
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    return notify(t('toast.mic'))
  }
  const visitId = state.id
  const draftOwner = state.ownerId || ''
  const live = $('#live-captions')?.checked
  // The record dialog asks for the language; the guided visit keeps it on the visit (English by default).
  const picker = $('#record-language')
  const language = picker ? picker.value : state.language || 'en'
  const id = uuid()
  let stream
  busy = t('busy.mic')
  render()
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    const media = new MediaRecorder(stream, { audioBitsPerSecond: 32000 })
    recorder = media
    const chunks = []
    askedQuestions.clear()
    setupVoiceMonitor(stream, id, language)
    let checkpointAt = 0
    media.addEventListener('dataavailable', event => {
      if (!event.data.size) return
      chunks.push(event.data)
      if (database && media.state !== 'inactive' && Date.now() - checkpointAt >= 5000) {
        checkpointAt = Date.now()
        const tx = database.transaction('visit', 'readwrite')
        // The draft names its visit and owner: it comes back only into that visit, for that user (see restoreDraft).
        // The stored name and error stay English; recordingName and recordingError show them in the app's language.
        tx.objectStore('visit').put({ id, name: 'Recovered visit recording', recovered: true, filename: 'recovered-visit.' + (media.mimeType.includes('mp4') ? 'm4a' : 'webm'), language,
          duration: Math.round((Date.now() - startedAt) / 1000), audio: new Blob(chunks, { type: media.mimeType }), status: 'pending',
          error: 'Recovered after recording was interrupted. Review or download this audio before continuing.', visitId, ownerId: draftOwner }, draftKey())
        tx.onerror = () => notify(t('toast.recoveryFailed'))
      }
    })
    let stopped
    recorderStopped = new Promise(resolve => { stopped = resolve })
    media.addEventListener('stop', async () => {
      recording = false
      liveVoice?.voice.close()
      try { recognition?.stop() } catch {}
      recognition = null; clearInterval(timer); closeVoiceMonitor()
      stream.getTracks().forEach(track => track.stop())
      const audio = new Blob(chunks, { type: media.mimeType || chunks[0]?.type || 'audio/webm' })
      try {
        if (state.id !== visitId) return
        busy = ''
        // Signing out: the audio goes into this user's record now, untranscribed; no request runs for a user who is leaving.
        if (audio.size) await addRecording(audio, { id, language, duration: Math.round((Date.now() - startedAt) / 1000), transcribe: !signingOut })
        else { render(); notify(t('toast.noAudio')) }
        if (database && audio.size) database.transaction('visit', 'readwrite').objectStore('visit').delete(draftKey())
      } finally { stopped() }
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
        if (!recording || recordingPaused || state.id !== visitId || speakingQuestion || liveVoice?.ready) return
        const newLines = Array.from(event.results).slice(event.resultIndex).filter(result => result.isFinal)
        if (!newLines.length) return
        state.segments = [...state.segments, ...newLines.map(result => ({ recordingId: id, provisional: true, speaker:'Unidentified speaker', timeSeconds:(Date.now()-startedAt)/1000, text:result[0].transcript }))]
        state.extracted = null
        save()
        render()
      }
      recognition.onerror = () => notify(t('toast.captionsOff'))
      try { recognition.start() } catch { notify(t('toast.captionsNoStart')) }
    }
    dialog.close()
    timer = setInterval(updateTimer, 1000)
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop())
    closeVoiceMonitor()
    notify(error.message || t('toast.micFail'))
  } finally {
    busy = ''
    render()
  }
}

/** Stops the recorder. Resolves when its audio is saved to the visit (the recorder's stop handler has run). */
function stopRecording() {
  if (!recording) return recorderStopped || Promise.resolve()
  recording = false
  recordingPaused = false
  clearTimeout(liveRetry); liveRetry = null
  liveVoice?.voice.close()
  try { recognition?.stop() } catch {}
  recognition = null
  clearInterval(timer)
  closeVoiceMonitor()
  busy = t('busy.saving')
  recorder.stop()
  render()
  return recorderStopped || Promise.resolve()
}

async function addRecording(audio, options = {}) {
  const extension = audio.type.includes('mp4') ? 'm4a' : audio.type.includes('ogg') ? 'ogg' : 'webm'
  const capture = {
    id: options.id || uuid(),
    name: options.name || t('rec.name', { n: state.recordings.length + 1 }),
    filename: options.name || 'reonic-visit-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + extension,
    language: options.language || '',
    duration: options.duration,
    audio, status: 'pending',
    // Recorded after the consent card: the audio is deleted once it is text (talk.mjs).
    ...(state.consent?.deleteAudio || options.deleteAfter ? { deleteAfter: true } : {}),
  }
  state.recordings = [capture, ...state.recordings]
  save()
  if (boot.transcription && options.transcribe !== false) await transcribeRecording(capture.id)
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
  busy = t('busy.transcribing', { name: recordingName(capture) })
  save()
  render()
  try {
    const maxSize = boot.transcription === 'openai' ? 25_000_000 : 80_000_000
    if (capture.audio.size > maxSize) throw new Error(t('toast.tooLarge'))
    const output = await request('/api/transcribe?language=' + encodeURIComponent(capture.language), capture.audio)
    if (state.id !== visitId) return
    const prompts = state.segments.filter(segment => segment.recordingId === id && segment.speaker === 'Copilot')
    const extracted = removePromptAudio(output.segments || [], prompts, id)
    if (!extracted.length) throw new Error(t('toast.noSpeech'))
    const replacements = [...extracted, ...prompts].sort((a,b) => (a.timeSeconds ?? 0) - (b.timeSeconds ?? 0))
    const first = state.segments.findIndex(segment => segment.recordingId === id)
    const earlier = first < 0 ? state.segments : state.segments.slice(0, first)
    const later = first < 0 ? [] : state.segments.slice(first).filter(segment => segment.recordingId !== id)
    capture.transcript = replacements
    capture.status = 'ready'
    if (capture.deleteAfter) {
      // As promised on the consent card: the audio goes, the text stays.
      capture.audio = null
      capture.audioDeleted = true
      if (audioUrls.has(capture.id)) { URL.revokeObjectURL(audioUrls.get(capture.id)); audioUrls.delete(capture.id) }
    }
    busy = ''
    await analyzeTranscript([...earlier, ...replacements, ...later])
    notify(t('toast.transcriptReady'))
  } catch (error) {
    if (state.id !== visitId) return
    // The reason goes to the console; people get one plain sentence, the same everywhere.
    console.warn('Transcription failed:', error.message)
    capture.status = 'error'
    capture.error = NOT_TRANSCRIBED
    notify(t('rec.notTranscribed'))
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
  if (!voiceMonitor?.analyser) return
  if (queuedQuestion && Date.now() > queuedQuestion.expires) {
    queuedQuestion = null
    render()
    return notify(t('toast.noPause'))
  }
  if (voiceMonitor.context.state !== 'running') return
  const { analyser, samples } = voiceMonitor
  analyser.getFloatTimeDomainData(samples)
  const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)
  if (rms >= .012) voiceMonitor.quietSince = 0
  else if (!voiceMonitor.quietSince) voiceMonitor.quietSince = Date.now()
  // The guided Talk step: after three quiet seconds one quiet nudge on the costliest open question; speech clears it.
  const quiet = voiceMonitor.quietSince ? Date.now() - voiceMonitor.quietSince : 0
  if (quiet >= 3000 && !voiceMonitor.pauseSeen && !recordingPaused) {
    voiceMonitor.pauseSeen = true
    if (view === 'guide' && talkPause()) render()
  } else if (!quiet && voiceMonitor.pauseSeen) {
    voiceMonitor.pauseSeen = false
    if (view === 'guide' && talkSpeech()) render()
  }
  if (queuedQuestion && quiet >= 1500) {
    const question = queuedQuestion
    queuedQuestion = null
    const current = nextQuestion()
    if (current?.id === question.id) speakQuestion(question)
    else { render(); notify(t('toast.checklistMoved')) }
  }
}

/** Private pause: nothing is recorded or streamed until the consultant resumes. */
function pauseRecording() {
  if (!recording || recordingPaused || recorder?.state !== 'recording') return
  recorder.pause()
  recordingPaused = true
  // A muted track sends silence to live voice; browser captions use their own microphone and are stopped.
  voiceMonitor?.stream.getAudioTracks().forEach(track => { track.enabled = false })
  try { recognition?.stop() } catch {}
  render()
}

function resumeRecording() {
  if (!recording || !recordingPaused) return
  recordingPaused = false
  voiceMonitor?.stream.getAudioTracks().forEach(track => { track.enabled = true })
  if (recorder?.state === 'paused') recorder.resume()
  try { recognition?.start() } catch {}
  render()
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
    if (speakingQuestion === question) notify(t('toast.cannotSpeak'))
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
  if (!window.RTCPeerConnection) return notify(t('toast.noWebrtc'))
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
        // A dropped call (or the session limit) reconnects while the visit is still recording, up to three times in a row.
        // Leaving on purpose closes without a reason and does not reconnect.
        if (reason && recording && liveRetries < 3) {
          liveRetries++
          notify(t('talk.reconnecting'))
          liveRetry = setTimeout(() => { liveRetry = null; if (recording && !liveVoice) startLiveVoice(); else render() }, 1500)
          return render()
        }
        if (reason && recording) notify(t('toast.liveContinues', { reason }))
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
        return notify(t('toast.covered'))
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
      liveRetries = 0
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
      notify(event.error?.message || t('toast.liveError'))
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
    // A small grey copy for the offline measures: brightness, detail and tilt (see imageMeasures).
    // Its longest side is measureSide (256), so a tall or wide panorama is no slower to measure than any photo.
    const shrink = Math.min(1, measureSide / Math.max(canvas.width, canvas.height))
    const width = Math.max(1, Math.round(canvas.width * shrink)), height = Math.max(1, Math.round(canvas.height * shrink))
    const thumbnail = document.createElement('canvas')
    thumbnail.width = width; thumbnail.height = height
    const sample = thumbnail.getContext('2d', { willReadFrequently: true })
    sample.drawImage(canvas,0,0,width,height)
    const pixels = sample.getImageData(0,0,width,height).data
    const measures = imageMeasures(Array.from({ length: width * height }, (_,i) => .2126 * pixels[i*4] + .7152 * pixels[i*4+1] + .0722 * pixels[i*4+2]), width, height)
    const measured = measuredIssues(measures)
    const issues = []
    if (measured.includes('dark')) issues.push({ en:'The image is very dark. Add light and retake the photo.', de:'Das Bild ist sehr dunkel. Mit mehr Licht erneut fotografieren.' })
    else if (measured.includes('blur')) issues.push({ en:'The image has very little detail. Focus on the subject and retake.', de:'Das Bild zeigt wenige Details. Motiv scharfstellen und erneut fotografieren.' })
    return { url: canvas.toDataURL('image/jpeg',.88), quality: issues, measured }
  } finally {
    URL.revokeObjectURL(url)
  }
}

// The checklist's upload slots, one per title, with the guide subject that documents it. Open slots
// come first, so a free photo goes to the best matching slot that still needs one.
function photoSlots() {
  const slots = new Map()
  for (const field of activeFields().filter(field => field.type === 'Image')) {
    if (!slots.has(field.title)) slots.set(field.title, { title: field.title, titleDe: fieldTitle(field, 'de'), ids: [], role: Object.keys(boot.guide).find(id => boot.guide[id].field === field.title) || '' })
    slots.get(field.title).ids.push(field.id)
  }
  const filled = title => result?.items.some(item => item.title === title && item.status === 'filled')
  return [...slots.values()].sort((a, b) => filled(a.title) - filled(b.title))
}

// The vision check for one photo. Returns the model's observation for the verdict, or null when the check
// failed (the photo is then judged by its image measures alone and offers "Retry photo check").
async function analyzeCapturedPhoto(image, expected, target, slots) {
  if (photoChecks.has(image.id)) return null
  photoChecks.add(image.id)
  image.review = { status: 'pending', slots: [] }
  refreshPhotoProgress(image)
  try {
    image.review = await request('/api/analyze-photo', { image: image.url, expected: expected || target?.title || null, ...visitContext() })
    image.role = image.review.role || expected
    if (image.review.findings?.caption) image.name = image.review.findings.caption
    const suggested = image.review.findings?.suggested || []
    return image.review.observation || { ...modelObservation(image.review), slotTitles: slots.filter(item => item.ids.some(id => suggested.includes(id))).map(item => item.title) }
  } catch (error) {
    image.review = { status: 'unavailable', slots: [], quality: [unavailablePhotoReview] }
    console.warn('Photo analysis failed:', error.message)
    return null
  } finally {
    photoChecks.delete(image.id)
  }
}

// The verdict: the same rules online and offline. The image measures add dark, blur and tilt.
function judgePhoto(image, observation, target, slots) {
  const verdict = photoVerdict({ ...(observation || { source: 'measures' }), issues: [...(observation?.issues || []), ...(image.measured || [])] }, target, slots)
  image.verdict = verdict
  image.status = verdictStatus(verdict)
  if (verdict.action === 'accept' && verdict.slotRole && !image.role) image.role = verdict.slotRole
  return verdict
}

// A photo that fills no slot (visit context, or refused and waiting on a decision) gets the infrastructure
// research once, in the background. The research is a planning aid for the handover; it never fills a slot.
function investigateContextPhoto(image) {
  const findings = image.review?.findings
  const fillsNothing = !image.atlasDeviceId && !image.sample && !reviewedPhotoSlots(image).length
  if (Array.isArray(findings?.visibleText) && image.role !== 'meter' && (fillsNothing || !findings.visibleText.length)) void investigatePhoto(image)
}

// Saving and checking are separate (Deyan): the photo is saved first and its progress shown ("Saving photo…",
// "Photo saved", "Photo changes not saved" with a retry); the check then runs in the background.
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

/**
 * Add one photo and judge it. `expected` is a guide subject (cabinet, meter …) and `slot` a checklist
 * field id; both empty for a free photo, which then goes to the best matching slot. Returns the verdict
 * ({ subject, subjectMatchesSlot, quality, confidence, action, message, slot … }) plus photoId and status,
 * or undefined when the file cannot be opened. The photo is always kept: a rejected one does not fill its
 * slot or the checklist, and a person decides (take again, use anyway, move, delete).
 */
async function addPhoto(file, expected, slot = '', quiet = false) {
  const visitId = state.id
  const replace = replacePhotoId
  replacePhotoId = ''
  // A retake (Deyan): linked to the photo it replaces or was taken for, and aimed at that photo's slot.
  const original = retakeOf
  retakeOf = ''
  const before = original && state.photos.find(photo => photo.id === original)
  const retakeSlot = original ? slot || before?.retakeSlot || before?.verdict?.slotIds?.[0] || before?.contextSlot || '' : ''
  let image
  try {
    const { url, quality, measured } = await photoData(file)
    if (visitId !== state.id) return
    const slots = photoSlots()
    const target = (slot && slots.find(item => item.ids.includes(slot))) || (expected && slots.find(item => item.role === expected)) || null
    image = {
      url, id: uuid(), name: file.name, file: file.name, role: expected, addedAt: new Date().toISOString(),
      // What was asked for and what the image measures found: a "Retry photo check" judges the photo the same way again.
      requested: target?.title || '', measured,
      // Taken for a checklist field: linked to it as context, so a refused photo still shows under that field.
      ...(slot ? { contextSlot: slot } : {}),
      ...(original ? { retakeOf: original, ...(retakeSlot ? { retakeSlot } : {}) } : {}),
      review: quality.length
        ? { status: 'retake', slots: [], quality }
        : { status: 'unavailable', slots: [], quality: [unavailablePhotoReview] },
    }
    let observation = null
    const label = labelByFile[file.name]
    if (!boot.visionAvailable && label) {
      // Offline stand-in for the vision model: our hand-written labels for the Reonic challenge photos,
      // used only when the upload keeps its original file name. Treated like the demo's labelled examples.
      Object.assign(image, { sample: true, labelled: true, name: boot.guide[label.role]?.title || label.slots[0] || 'Site photo', role: label.role || expected, facts: label.facts, slotTitles: label.slots, quality: [...quality, ...label.quality] })
      delete image.review
      observation = labelObservation(label)
    }
    const live = boot.visionAvailable && !quality.length
    if (live) image.review = { status: 'pending', slots: [] }
    // Kept on the visit before any check, so a slow or failed check never loses a photo. Until it is
    // judged it has no verdict and fills nothing (reviewedPhotoSlots is empty for a pending review).
    state.photos = [image, ...state.photos.filter(photo => photo.id !== replace)]
    // Kept on the visit, so the guide's verdict card for the latest photo survives a reload.
    state.lastPhotoId = image.id
    const kept = savePhoto(image)
    if (live) {
      // The photo shows as "Checking photo…" while the check runs; nothing else waits for it.
      observation = await analyzeCapturedPhoto(image, expected, target, slots)
      if (image.review.status === 'unavailable' && !quiet) notify(t('toast.photoCheckFailed'))
    }
    await kept
    if (visitId !== state.id || !state.photos.includes(image)) return
    const verdict = judgePhoto(image, observation, target, slots)
    if (await savePhoto(image)) investigateContextPhoto(image)
    if (dialog.open && dialog.querySelector('[data-photo-progress]')?.dataset.photoProgress === image.id) {
      const node = dialog.querySelector('[data-photo-meter-text]')
      if (node) node.innerHTML = meterTextPanel(image)
    }
    // In the guided visit the verdict card shows this; no toast over the buttons.
    if (!quiet && view !== 'guide') notify(said(verdict.message))
    return { ...verdict, photoId: image.id, status: image.status }
  } catch (error) {
    console.warn(error)
    notify(image ? t('toast.photoNotFinished') : t('toast.photoOpen', { name: file.name }))
  } finally {
    // Open checklist rows stay open: the photo was often added from one of them.
    if (!quiet) { if (image) refreshPhotoProgress(image); else render(); showVerdict() }
  }
}

// In the guided visit the photo's verdict appears above the list: bring it into view after a photo.
function showVerdict() {
  if (view !== 'guide') return
  const card = document.querySelector('.guide-verdict')
  if (card) card.scrollIntoView({ block: 'center' })
}

// Unsorted photos go in together. Three run at a time, and the pipeline panel shows the progress.
async function addPhotos(files, expected = '', slot = '', partOfVisit = false) {
  if (!files.length) return
  if (files.length === 1 && !partOfVisit) return addPhoto(files[0], expected, slot)
  const visitId = state.id
  if (!partOfVisit) {
    pipeline = { running: true, photos: { done: 0, total: files.length }, transcript: null }
    changed = new Set()
  }
  // No busy line: each photo shows its own progress, and the pipeline panel counts them (Deyan).
  const batch = pipeline
  render()
  const queue = [...files]
  const worker = async () => {
    while (queue.length && state.id === visitId) {
      await addPhoto(queue.shift(), expected, slot, true)
      if (batch) batch.photos.done++
      if (state.id === visitId) render()
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, files.length) }, worker))
  if (state.id !== visitId) return
  if (!partOfVisit && batch) {
    batch.running = false
    const open = state.photos.filter(image => photoReviewReason(image) && !image.confirmedSlots?.length).length
    notify(t('toast.photosSorted', { n: files.length }) + (open ? t('toast.photosOpen', { n: open }) : t('toast.photosAll')))
  }
  render()
  showVerdict()
}

async function loadEvaluation(useModel = false) {
  if (useModel) {
    busy = t('busy.eval')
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
  // EN | DE in the top bar: the one language switch of the app.
  if (kind === 'set-lang') {
    setLanguage(button.dataset.lang)
    document.querySelector('[data-action="set-lang"][data-lang="' + button.dataset.lang + '"]')?.focus()
    return
  }
  if (await accountAction(kind, button, ctx)) return
  if (kind.startsWith('customer-')) syncCheckInLanguage()
  if (await homeAction(kind, button, ctx) || await guideAction(kind, button, ctx) || await customerAction(kind, button, ctx)) return
  if (kind === 'close') dialog.close()
  if (kind === 'new') {
    if (recording || busy) return notify(t('toast.finishCapture'))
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
    // The spoken language starts as the app's language; it can still be set per recording here.
    const spoken = getLanguage()
    modal(t('rec.modalTitle'), '<p class="muted">' + t('rec.consent') + '</p>' +
      '<label class="field">' + t('rec.spoken') + '<select id="record-language"><option value="en"' + (spoken === 'en' ? ' selected' : '') + '>English</option><option value="de"' + (spoken === 'de' ? ' selected' : '') + '>Deutsch</option><option value="">' + t('rec.detect') + '</option></select></label>' +
      (supportsLive ? '<label class="field inline"><input id="live-captions" type="checkbox"> ' + t('rec.captions') + '</label>' : '') +
      '<p class="muted">' + (boot.transcription === 'local' ? t('rec.local') : boot.transcription === 'openai' ? t('rec.openai') : t('rec.none')) + '</p>' +
      action('start-mic',t('rec.agree'),'mic','primary'))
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
    if (next && !window.speechSynthesis) notify(t('toast.noSpeechApi'))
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
    if (busy || recording) return notify(t('toast.finishCapture'))
    $('#audio-input').click()
  }
  if (kind === 'retry-audio') await transcribeRecording(id)
  if (kind === 'recording-transcript') showRecordingTranscript(id)
  if (kind === 'photo' || kind === 'import-photos') {
    if (busy) return notify(t('toast.finishAnalysis'))
    focusRole(photoRole, button.dataset.slot, kind === 'import-photos')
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
    // Confirming a photo slot confirms the photos in it that nothing checked (an edit does not count for photos).
    if (item?.type === 'Image') for (const image of state.photos) if (uncheckedPhoto(image) && item.evidence.some(source => source.url === image.url)) image.confirmedSlots = image.verdict.slotIds
    if (item?.values.length) { state.edits[id] = item.values; save(); render() }
  }
  if (kind === 'export-json') showExport()
  if (kind === 'download-json') downloadExport()
  if (kind === 'copy-json') {
    try { await navigator.clipboard.writeText($('#export-json').textContent); notify(t('toast.jsonCopied')) } catch { notify(t('toast.copyManual')) }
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
      notify(kind === 'default-checklist' ? t('toast.backExample') : t('toast.electrical'))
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
  if (kind === 'photo-retake') {
    // Take again, for the same slot. Only a poor photo of the right subject is replaced by the new one;
    // a photo of another subject stays (it may belong elsewhere) until the person moves or deletes it.
    const image = state.photos.find(photo => photo.id === id)
    if (!image) return
    // The new photo is linked to this one and aimed at its slot (Deyan's verified retakes), replaced or not.
    const slot = image.verdict?.slotIds?.[0] || image.retakeSlot || image.contextSlot || reviewedPhotoSlots(image)[0] ||
      activeFields().find(field => field.type === 'Image' && field.title === boot.guide[image.role]?.field)?.id || ''
    return focusRole(image.verdict?.slotRole || image.role, slot, false, image.verdict?.action === 'retake' || (!image.verdict && image.review?.status === 'retake') ? id : '', id)
  }
  if (kind === 'photo-use-anyway' || kind === 'photo-move' || kind === 'photo-confirm') {
    const image = state.photos.find(photo => photo.id === id)
    if (!image?.verdict) return
    // "Use anyway" needs a slot to fill; a photo without one is moved instead (the card offers the form).
    if (kind === 'photo-use-anyway') { if (!image.verdict.slotIds?.length) return; usePhotoAnyway(image) }
    else if (kind === 'photo-confirm') { if (!image.verdict.slotIds?.length) return; image.confirmedSlots = image.verdict.slotIds }
    else if (!movePhoto(image, button.dataset.slot)) return
    changed = new Set()
    save()
    if (dialog.open) dialog.close()
    render()
    if (view === 'guide') return // the verdict card says it
    return notify(kind === 'photo-use-anyway' ? t('ph.usedToast', { reason: despiteText(image.override.despite) }) : kind === 'photo-confirm' ? t('ph.confirmedToast', { slot: slotTitle(image.verdict.slot) }) : t('ph.movedBy', { slot: slotTitle(button.dataset.slot) }))
  }
  if (kind === 'retry-photo-save') {
    const image = state.photos.find(photo => photo.id === id)
    if (!image || photoSaves.get(id) === 'saving') return
    if (await savePhoto(image)) investigateContextPhoto(image)
    return
  }
  if (kind === 'retry-photo-check') {
    const visitId = state.id
    const image = state.photos.find(photo => photo.id === id)
    if (!image || photoChecks.has(id) || photoSaves.get(id) === 'saving') return
    button.disabled = true
    const slots = photoSlots()
    const target = slots.find(item => item.title === image.requested) || null
    const observation = await analyzeCapturedPhoto(image, image.role, target, slots)
    if (state.id !== visitId || !state.photos.includes(image)) return
    // A new verdict only where no person has decided yet: a choice (moved, used anyway, confirmed) stands.
    if (!image.movedBy && !image.override && !image.confirmedSlots?.length) judgePhoto(image, observation, target, slots)
    changed = new Set()
    if (await savePhoto(image)) investigateContextPhoto(image)
    if (dialog.open && dialog.querySelector('[data-photo-research]')?.dataset.photoResearch === id) showPhotoDetail(id)
    return
  }
  if (kind === 'investigate-photo') {
    const image = state.photos.find(photo => photo.id === id)
    if (image) await investigatePhoto(image)
    return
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
    return showPhotoDetail(id)
  }
  if (kind === 'photo-planning-review') {
    const image = state.photos.find(photo => photo.id === id)
    const { index, choice } = button.dataset
    const concern = image?.infrastructureReview?.concerns?.[Number(index)]
    if (!concern || !['yes', 'no'].includes(choice)) return
    image.infrastructureDecisions = { ...image.infrastructureDecisions, [planningDecisionKey(concern)]: choice }
    save()
    render()
    return showPhotoDetail(id)
  }
  if (kind === 'remove-photo') {
    if (state.lastPhotoId === id) delete state.lastPhotoId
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
    modal(escape(said(item.title)), '<p class="muted">' + escape(said(item.description)) + '</p>' + orderTag(item) + evidence(item.evidence) + evidence(item.also) +
      '<div class="dialog-actions">' + (item.role ? action('guide',t('rem.guide'),'image','primary','data-role="' + item.role + '"') : action('confirm',t('rem.reviewed'),'check','primary','data-id="' + escape(id) + '"')) +
      (item.id === 'timeline' || item.id === 'person' ? action('transcript',t('rem.transcript'),'file-text','outline') : '') + '</div>')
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
    if (busy || recording) return notify(t('toast.finishCapture'))
    try {
      const { segments } = await request('/api/transcript/' + id)
      dialog.close()
      await analyzeTranscript(segments)
      notify(t('toast.sampleTranscript'))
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
      notify(t('toast.draftCopied'))
    } catch {
      draft.select()
      notify(t('toast.draftSelected'))
    }
  }
  if (kind === 'en' || kind === 'de') {
    // The handover's own English / Deutsch buttons switch the one app language.
    setLanguage(kind)
    document.querySelector('[data-action="' + kind + '"]')?.focus()
  }
  if (kind === 'edit') {
    const field = result.items.find(item => item.id === id)
    if (!field) return
    const options = field.parts?.map(part => part.text) || []
    const control = options.length && field.type === 'Checkbox' ?
      // The value filed is the canonical English option; the label is in the app's language.
      options.map(option => '<label class="field inline"><input type="checkbox" name="value" value="' + escape(option) + '"' + (field.values.includes(option) ? ' checked' : '') + '>' + escape(optionLabel(option)) + '</label>').join('') :
      options.length && field.type === 'Radio' ?
        '<label class="field">' + t('edit.answer') + '<select name="value"><option value="">' + t('edit.useExtracted') + '</option>' + options.map(option => '<option value="' + escape(option) + '"' + (field.values.includes(option) ? ' selected' : '') + '>' + escape(optionLabel(option)) + '</option>').join('') + '</select></label>' :
        '<label class="field">' + t('edit.answer') + '<textarea name="value" rows="3">' + escape(field.values[0]) + '</textarea></label>'
    const shownTitle = fieldTitle(field)
    modal(escape(t('edit.title', { title: getLanguage() === 'de' || !/^[A-Z][a-z]/.test(shownTitle) ? shownTitle : shownTitle.charAt(0).toLowerCase() + shownTitle.slice(1) })), '<form id="edit-form" data-id="' + id + '">' + control +
      (field.title === 'Roof pitch' ? '<label class="field">' + t('edit.pitchSource') + '<select name="pitchSource" required><option value="">' + t('edit.chooseSource') + '</option><option value="plan">' + t('edit.plan') + '</option><option value="measurement">' + t('edit.measure') + '</option></select></label><label class="field">' + t('edit.pitchRef') + '<input name="pitchReference" required maxlength="300" placeholder="' + t('edit.pitchPh') + '"></label><p class="muted">' + t('edit.pitchHint') + '</p>' : '') +
      '<div class="dialog-actions"><button class="btn primary">' + t('edit.save') + '</button>' + (state.edits[id] ? action('reset-edit',t('edit.useExtractedAnswer'),null,'outline','data-id="' + id + '"') : '') + '</div></form>')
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
  if (accountSubmit(form, data, ctx) || await homeSubmit(form, data, ctx) || customerSubmit(form, data, ctx) || talkSubmit(form, data, ctx)) return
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
      if (!['plan','measurement'].includes(data.get('pitchSource')) || !String(data.get('pitchReference') || '').trim()) return notify(t('edit.pitchNeeds'))
      state.roofPitch = { value: values[0], source: data.get('pitchSource'), reference: String(data.get('pitchReference')).trim() }
    }
    if (values.length) state.edits[form.dataset.id] = values
    else delete state.edits[form.dataset.id]
    save()
    dialog.close()
    render()
  }
  if (form.classList.contains('photo-move')) {
    const image = state.photos.find(photo => photo.id === form.dataset.id)
    if (!image?.verdict || !movePhoto(image, data.get('slot'))) return
    save()
    if (dialog.open) dialog.close()
    render()
    if (view !== 'guide') notify(t('ph.movedBy', { slot: slotTitle(data.get('slot')) }))
    return
  }
  if (form.id === 'photo-form') {
    const image = state.photos.find(photo => photo.id === form.dataset.id)
    const slot = data.get('slot')
    if (!image || !data.has('confirmed') || !activeFields().some(field => field.id === slot && field.type === 'Image')) return
    const title = activeFields().find(field => field.id === slot).title
    // A photo with a verdict that changes slot (or was not accepted) is moved like on its card, so the guide,
    // the card and the slot board agree on where it is (movedBy, role, override).
    const current = image.movedBy?.to || (image.status === 'accepted' ? image.verdict?.slot : '')
    const moved = Boolean(image.verdict) && (image.status !== 'accepted' || title !== current) && movePhoto(image, title)
    image.confirmedSlots = [slot]
    if (!moved) reportPhotoFeedback(image, [{ name: 'photo_slot_overridden', value: !image.review?.slots?.includes(slot), key: 'slot',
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
    if (await save()) notify(t('toast.contextSaved'))
    if (view === 'handover') render()
  }
  if (form.id === 'photo-context-link') {
    const image = state.photos.find(photo => photo.id === form.dataset.id), slot = data.get('slot')
    if (!image || slot && !activeFields().some(field => field.type === 'Image' && field.id === slot)) return
    if (slot) image.contextSlot = slot
    else delete image.contextSlot
    if (await save()) notify(t('ph.linkSaved'))
    render()
  }
  if (form.id === 'transcript-form') {
    if (busy || recording) return notify(t('toast.finishCapture'))
    dialog.close()
    const raw = data.get('transcript')
    const spoken = state.segments.filter(segment => !segment.reference)
    const original = spoken.map(segment => segment.speaker + ': ' + segment.text).join('\n')
    // Emails and quoted reference lines are kept; only the spoken transcript is edited here.
    await analyzeTranscript(raw === original ? state.segments : [...parseTranscript(raw), ...state.segments.filter(segment => segment.reference)])
  }
  if (form.id === 'open-data-form') await checkAddress(data.get('address').trim())
  if (form.id === 'message-form') {
    if (busy || recording) return notify(t('toast.finishCapture'))
    dialog.close()
    const lines = data.get('message').split(/(?<=[.!?])\s+|\r?\n/).map(text => text.trim()).filter(Boolean)
    const from = data.get('from').trim() || t('conv.homeowner')
    await analyzeTranscript([...state.segments, ...lines.map(text => ({ timeSeconds: null, speaker: from, text, reference: 'Email' }))])
    const conflicts = result.items.filter(item => item.status === 'conflict').length
    notify(conflicts ? t('toast.msgConflicts', { n: conflicts }) : t('toast.msgAdded'))
    if (conflicts) { filter = 'conflict'; navigate('checklist') }
  }
})

for (const id of ['#photo-input', '#photos-input']) $(id).addEventListener('change', async event => {
  const files = [...event.target.files]
  event.target.value = ''
  await addPhotos(files, role, targetSlot)
})

$('#checklist-input').addEventListener('change', async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file) return
  try {
    const checklist = JSON.parse(await file.text())
    if (!flattenChecklist(checklist).some(field => ['Radio','Checkbox','Freetext','Image'].includes(field.type))) throw new Error(t('toast.noBlocks'))
    state.checklist = { ...checklist, name: checklist.name || file.name.replace(/\.json$/i, '') }
    state.edits = {}
    state.extracted = null
    save()
    dialog.close()
    navigate('checklist')
    notify(t('toast.checklistLoaded', { n: flattenChecklist(checklist).length }))
    if (boot.connected && state.segments.length) await analyzeTranscript(state.segments)
  } catch (error) { notify(error instanceof SyntaxError ? t('toast.notJson') : error.message) }
})

$('#transcript-input').addEventListener('change', async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file || busy || recording) return
  try {
    const raw = await file.text()
    let segments
    try { segments = /\.json$/i.test(file.name) ? JSON.parse(raw).segments : parseTranscript(raw) } catch { throw new Error(t('toast.transcriptJson')) }
    if (!Array.isArray(segments) || !segments.every(segment => typeof segment?.text === 'string' && typeof segment?.speaker === 'string')) throw new Error(t('toast.chooseTranscript'))
    dialog.close()
    await analyzeTranscript(segments)
  } catch (error) { notify(error.message) }
})

$('#audio-input').addEventListener('change', async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file || busy || recording) return
  if (file.size === 0) return notify(t('toast.audioEmpty'))
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  const types = { webm: 'audio/webm', mp4: 'audio/mp4', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac' }
  const type = types[extension]
  if (!type) return notify(t('toast.audioType'))
  if (dialog.open) dialog.close()
  // From the guided visit the uploaded audio is also deleted once it is text; the file stays on the phone.
  await addRecording(new Blob([file], { type }), { name: file.name, language: state.language || '', deleteAfter: view === 'guide' })
})

window.addEventListener('hashchange', () => {
  $('#toast')?.classList.remove('shown')
  const target = location.hash.slice(1)
  if (target === 'priorities') {
    if (view !== 'visit') showView('visit')
    $('#priorities')?.scrollIntoView({ block: 'start' })
    return
  }
  if (target === 'demo') return void openDemoLink()
  if (target === 'checkin') { history.replaceState(null, '', '#home'); return void showView('signin/homeowner') }
  if (!target || knownView(target.split('/')[0])) showView(target)
})

// The demo picker has no button in the app. #demo opens it (reviewers and tests), then the address goes back to Home.
function openDemoLink() {
  history.replaceState(null, '', '#home')
  showView('home')
  homeAction('demo', null, ctx)
}

// Embedded in the Field Atlas (survey.html), the visit follows that page's own EN/DE switch, which keeps its choice
// under "reonic-ui-language". The app itself has one switch (i18n.mjs); this only listens.
if (embeddedVisit) {
  const atlasLanguage = 'reonic-ui-language'
  try { const chosen = localStorage.getItem(atlasLanguage); if (chosen === 'en' || chosen === 'de') setLanguage(chosen) } catch {}
  window.addEventListener('storage', event => { if (event.key === atlasLanguage && (event.newValue === 'en' || event.newValue === 'de')) setLanguage(event.newValue) })
}

// The Field Atlas no longer caches an offline copy (Martin): old service workers and caches are retired.
if (!embeddedVisit) retireOfflineWorkspace().catch(() => {})
try {
  boot = await request('/api/bootstrap')
  // Nothing saved yet: an empty, unnamed visit. The demo starts only from "See a demo".
  // Embedded in the Field Atlas the survey page keeps the conversation (online, with its record): no browser copy here.
  state = (embeddedVisit ? null : await loadSaved()) || blank(false)
  if (embeddedVisit) {
    document.body.classList.add('embedded-visit')
    tellParent('ready')
  }
  state.recordings ||= []
  registerFields(boot.fields)
  setLanguage(getLanguage())
  if (!embeddedVisit) {
    try { user = await auth.currentUser() } catch (error) { console.warn('Session could not be read:', error.message) }
    // The open visit on this device is shown only to its owner. Demos stay (they belong to nobody).
    if (!isDemo(state) && state.ownerId !== user?.id && (state.named || state.ownerId)) state = blank(false)
    await refreshRecords(ctx)
  }
  // After the owner check: an interrupted recording returns only to the visit and user it was made for.
  restoreDraft()
  // People land on Home. A link straight to a page (#checklist) opens it when there is a record to show.
  if (embeddedVisit) render()
  else { view = 'home'; if (location.hash === '#demo') openDemoLink(); else showView(location.hash.slice(1)) }
  if (embeddedVisit && view === 'evaluation') loadEvaluation()
  // Saving online (Martin): offline, a notice waits until the connection is back. Not on a deployment without
  // online saving: there the app is local-only as before and works offline once loaded.
  if (embeddedVisit || boot.customerSync) requireConnection({ label: t('net.label'), title: t('net.title'), text: t('net.text') })
  refreshRecords(ctx)
  // One language state: a switch re-renders whatever is open and keeps everything else as it is.
  onLanguageChange(lang => {
    const restoreTyped = keepTyped()
    if (state && !embeddedVisit && (state.named || isDemo(state))) {
      state.language = lang
      if (state.customer) state.customer.lang = lang
      save()
    }
    // The open question, unanswered so far, is asked again in the new language.
    if (view === 'customer' && (syncCheckInLanguage(), reaskOpenQuestion(ctx))) save()
    render()
    restoreTyped()
  })
  // Online saving (Martin): a failed upload is sent again when the connection or the tab comes back.
  if (!embeddedVisit && boot.customerSync) {
    window.addEventListener('online', () => { refreshRecords(ctx); retryCustomerSaves(ctx) })
    window.addEventListener('focus', () => { if (hasPendingCustomerSave()) retryCustomerSaves(ctx); if (view === 'customers') refreshRecords(ctx) })
  }
  // Leaving while recording, while an online save failed, or before the survey confirmed a save asks first.
  window.addEventListener('beforeunload', event => {
    if (recording || hasPendingCustomerSave() || bridgeSaves.size) { event.preventDefault(); event.returnValue = '' }
  })
} catch (error) {
  main.innerHTML = '<div class="load-failed" role="alert"><h1>' + t('load.failedTitle') + '</h1><p>' + escape(t('toast.loadFailed') + error.message) + '</p>' +
    '<button type="button" class="btn primary" data-reload>' + icon('rotate-ccw') + '<span>' + t('load.reload') + '</span></button></div>'
  main.querySelector('[data-reload]').addEventListener('click', () => location.reload())
  main.setAttribute('aria-busy','false')
  window.addEventListener('online', () => location.reload(), { once: true })
}
