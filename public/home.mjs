// Home, the customer list, and the frame around one customer's record.
//
// Home asks one thing: who are you? The consultant starts a guided site visit, the homeowner a self
// check-in. Records never show on Home: everything that belongs to one customer (conversation, photos,
// checklist, handover) lives inside that customer's record, reached from Customers in the navigation.
// Records are kept in the same browser database as the open visit, under "record:<visit id>".
// Every record belongs to the signed-in user who made it (ownerId); the list shows only that user's records.
// Online saving (customer-sync.mjs, Martin): when the server can keep records (Supabase, or a local/test server's own
// folder; bootstrap says customerSync), every save also goes to the server, one upload at a time per customer, with a
// version so a stale tab cannot overwrite a newer save. The browser copy stays first: without the server (no Supabase
// on a deployment, offline, a failed upload) everything works locally as before, and the list merges both.
import { getLanguage, locale, t } from './i18n.mjs'
import { downloadCustomer, listCustomers, uploadCustomer } from './customer-sync.mjs'

let cache = []
// Online: this user's records on the server (summaries, no state), the last list error, uploads in flight, versions.
let remote = []
let listError = ''
let listRequest = 0
const saves = new Map()
const versions = new Map()
// The server answered "not configured" (503): stay local-only for this page, without a word to the user.
let cloudOff = false
const cloudOn = ctx => Boolean(ctx.cloud?.()) && !cloudOff && !ctx.embedded
export const hasPendingCustomerSave = () => [...saves.values()].some(pending => pending.failed)

/** A demo (sample visit, Reonic case, or the consultant's demo check-in): shown, never saved as a record. */
export const isDemo = state => Boolean(state?.sample || state?.caseId || state?.demoCheckIn)

// ---- One way to count, used on every screen (Review, Overview, Checklist, Customers, pipeline). ----
// The rule: every checklist FIELD counts once (signatures are left to people). A question that appears in two blocks
// is two fields and counts twice, exactly as the Checklist lists it, so the numbers on every screen agree.
const fillable = result => result.items.filter(item => item.type !== 'Signature')
/** Fields a person has to look at: a conflict or "needs human". */
export const toCheckItems = result => fillable(result).filter(item => item.status === 'conflict' || item.status === 'needs human')
/** Checklist answers: how many fields are filled, out of how many. */
export const answered = result => ({ filled: fillable(result).filter(item => item.status === 'filled').length, total: fillable(result).length })
/** All the counts the screens show, by the one rule: total, answered (filled), to check, still open (missing). */
export function counts(result) {
  const fields = fillable(result)
  const of = status => fields.filter(item => item.status === status).length
  return { total: fields.length, filled: of('filled'), toCheck: toCheckItems(result).length, open: of('missing'), conflicts: of('conflict') }
}
/** Photos of the visit: each distinct picture once. */
export const photoCount = state => new Set((state?.photos || []).map(photo => photo.url || photo.id)).size
/** An address worth showing: placeholders from older visits are not addresses. */
export const addressOf = state => { const place = String(state?.place || '').trim(); return /^(address pending|add visit details|location pending)$/i.test(place) ? '' : place }

export async function refreshRecords(ctx) {
  const db = ctx.db()
  const owner = ctx.user()?.id
  const before = shown().map(record => record.id + record.updated).join()
  if (db) cache = await new Promise(resolve => {
    const read = db.transaction('visit').objectStore('visit').getAll(IDBKeyRange.bound('record:', 'record:\uffff'))
    // Only the signed-in user's records. Records from before sign-in existed have no owner and stay hidden.
    read.onsuccess = () => resolve((read.result || []).filter(record => owner && record.ownerId === owner).sort((a, b) => b.updated - a.updated))
    read.onerror = () => resolve(cache)
  })
  for (const record of cache) if (Number.isSafeInteger(record.syncVersion) && !versions.has(record.id)) versions.set(record.id, record.syncVersion)
  if (cloudOn(ctx) && owner) {
    const request = ++listRequest
    try {
      const rows = await listCustomers()
      if (request !== listRequest) return
      // The server list is shared; this user sees only their own records on it.
      remote = rows.filter(row => row.ownerId === owner)
      listError = ''
    } catch (error) {
      if (request !== listRequest) return
      if (error.status === 503) { cloudOff = true; remote = []; listError = '' } else listError = t('sync.listFailed')
    }
  } else { remote = []; listError = '' }
  if (shown().map(record => record.id + record.updated).join() !== before && ctx.view() === 'customers') ctx.render()
  else if (ctx.view() === 'customers' && listError) ctx.render()
}

/** The customer list: this device's records, plus this user's records saved online from another device or tab.
 *  The newer copy wins; a row only online (or newer online) is downloaded when opened. */
function shown() {
  const byId = new Map(cache.map(record => [record.id, record]))
  for (const row of remote) {
    const local = byId.get(row.id)
    if (!local || (row.version > (local.syncVersion || 0) && (row.updated || 0) > (local.updated || 0))) byId.set(row.id, { ...row, photos: local?.photos, remote: true })
  }
  return [...byId.values()].sort((a, b) => (b.updated || 0) - (a.updated || 0))
}

/** Keep the open visit in the customer list. Demo visits and untouched blanks are not records. */
export function saveRecord(ctx) {
  const state = ctx.state()
  const db = ctx.db()
  const owner = ctx.user()?.id
  if (!db || !state || isDemo(state) || ctx.embedded || !state.named || !owner) return
  state.ownerId ||= owner
  if (state.ownerId !== owner) return
  // Counted from the visit as it is now, not from the page that happens to be on screen.
  const fresh = ctx.fresh()
  const { filled, total } = answered(fresh)
  const record = {
    id: state.id, ownerId: owner, name: state.name, place: addressOf(state), mode: state.mode || 'consultant', done: Boolean(state.done), created: state.created || Date.now(), updated: Date.now(),
    total, filled, photos: photoCount(state), review: toCheckItems(fresh).length, visitAt: Number(state.visitAt) || 0, state,
    ...(versions.has(state.id) ? { syncVersion: versions.get(state.id) } : {}),
  }
  db.transaction('visit', 'readwrite').objectStore('visit').put(record, 'record:' + state.id)
  cache = [record, ...cache.filter(other => other.id !== record.id)]
  if (cloudOn(ctx)) {
    const { syncVersion, ...upload } = record
    queueUpload(ctx, { ...upload, state: structuredClone(state) })
  }
}

// ---- Online saving (Martin's customer sync): one upload at a time per customer; the latest snapshot wins. ----
function queueUpload(ctx, record) {
  let pending = saves.get(record.id)
  if (!pending) { pending = { next: null, flight: null, promise: null, failed: false }; saves.set(record.id, pending) }
  pending.next = record
  // A failed upload waits for "Save changes" (or the next save) and then sends the newest snapshot.
  pending.promise ||= flushCustomer(record.id, pending, ctx)
  return pending.promise
}

async function flushCustomer(id, pending, ctx) {
  try {
    while (pending.next || pending.flight) {
      if (!pending.flight) {
        pending.flight = { ...pending.next, sync: { version: versions.get(id) || 0, pending: crypto.randomUUID() } }
        pending.next = null
      }
      const result = await uploadCustomer(pending.flight)
      versions.set(id, result.version)
      pending.flight = null
    }
    saves.delete(id)
    rememberVersion(ctx, id)
    if (ctx.view() === 'customers') refreshRecords(ctx)
    else ctx.updateSaveStatus?.()
    return true
  } catch (error) {
    pending.promise = null
    if (error.status === 503) {
      // The server keeps no records (no Supabase on this deployment): local-only from now on, silently.
      cloudOff = true
      saves.clear()
      ctx.updateSaveStatus?.()
      return false
    }
    pending.failed = true
    ctx.notify(error.status === 409 ? t('sync.conflict') : t('sync.failed', { reason: error.message }))
    if (error.status === 409) saves.delete(id)
    if ([400, 413, 422].includes(error.status)) {
      pending.next ||= pending.flight
      pending.flight = null
    }
    ctx.updateSaveStatus?.()
    return false
  }
}

/** The server's version of a record, kept with the browser copy so the next session continues from it. */
function rememberVersion(ctx, id) {
  const db = ctx.db()
  const version = versions.get(id)
  if (!db || !Number.isSafeInteger(version)) return
  const store = db.transaction('visit', 'readwrite').objectStore('visit')
  const read = store.get('record:' + id)
  read.onsuccess = () => { if (read.result && read.result.syncVersion !== version) store.put({ ...read.result, syncVersion: version }, 'record:' + id) }
  const local = cache.find(record => record.id === id)
  if (local) local.syncVersion = version
}

/** "Save changes": send every customer whose upload failed again. */
export function retryCustomerSaves(ctx) {
  return [...saves].map(([id, pending]) => {
    pending.failed = false
    pending.promise ||= flushCustomer(id, pending, ctx)
    return pending.promise
  })
}

/** A record of this user that is only online (or newer there): download it, keep it on this device too. */
async function fetchRecord(ctx, id) {
  const record = await downloadCustomer(id)
  if (record.ownerId !== ctx.user()?.id || record.state?.ownerId !== ctx.user()?.id) throw new Error(t('sync.notYours'))
  versions.set(id, record.sync.version)
  const { sync, ...rest } = record
  return { ...rest, syncVersion: sync.version }
}

const date = time => new Date(time).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })
const kind = record => record.mode === 'customer' ? t('kind.checkin') : t('kind.visit')
const status = record => record.done ? ['green', t('status.done')] : ['amber', t('status.progress')]
const finished = record => record.state ? Boolean(record.state.customer?.finished) : Boolean(record.done)
const unfinishedCheckIn = () => shown().find(record => record.mode === 'customer' && !finished(record))
export const ownCheckIn = () => shown().find(record => record.mode === 'customer')
export const recordCount = () => shown().length

/** Home: who are you (signed out), or the one thing each role starts here (signed in). */
/** The part of the day: "morning", "afternoon" or "evening" (her greeting). */
const dayPart = () => { const hour = new Date().getHours(); return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening' }
/** When a visit is: the time the consultant entered ("Date and time" on New visit), else when it was last worked on. */
const slotOf = record => { const time = Number(record.visitAt || record.state?.visitAt) || record.updated || record.created; return sameDay(time) ? clock(time) : new Date(time).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) + ' ' + clock(time) }
const clock = time => new Date(time).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
const sameDay = time => new Date(time).toDateString() === new Date().toDateString()
/** The signed-in user's newest records, for the sidebar's Recent list. */
export const recentRecords = () => shown().slice(0, 3)
export const recentRow = (record, escape) => '<a class="recent-row" href="#customers" data-action="open-record" data-id="' + escape(record.id) + '"><span class="ring initial" aria-hidden="true">' +
  escape((String(record.name || '?').trim()[0] || '?').toUpperCase()) + '</span><span><b>' + escape(record.name) + '</b><small>' + kind(record) + '</small></span></a>'

export function homePage(ctx) {
  const { icon, escape } = ctx
  const user = ctx.user()
  const [questions, photos] = ctx.checkInSize()
  // Her "opt" card: an icon tile, a title, a quiet line.
  const start = (action, glyph, title, text, primary = false, attrs = '') => '<button type="button" class="home-start' + (primary ? ' primary' : '') + '" data-action="' + action + '" ' + attrs + '><span class="ib">' + icon(glyph) + '</span><span><b>' + title + '</b><small>' + text + '</small></span></button>'
  if (!user) return '<section class="home"><div class="home-sheet"><h1 class="home-ask">' + t('home.ask') + '</h1><div class="home-actions">' +
    start('signin-role', 'briefcase', t('home.consultant'), t('home.consultantSub'), true, 'data-role="consultant"') +
    start('signin-role', 'house', t('home.homeowner'), t('home.homeownerSub', { q: questions, p: photos }), false, 'data-role="homeowner"') + '</div></div></section>'
  const name = escape(String(user.name || '').split(' ')[0])
  const hello = '<h1 class="home-ask">' + t('home.greet.' + dayPart(), { name }) + '</h1>'
  if (user.role === 'homeowner') {
    const own = ownCheckIn()
    const sent = own && finished(own)
    return '<section class="home"><div class="home-sheet">' + hello + (sent ? '<p class="home-note">' + icon('circle-check') + '<span>' + t('home.checkinSent') + '</span></p>' : '') + '<div class="home-actions">' +
      (own && !sent ? start('resume-checkin', 'message-circle', t('home.checkinContinue'), t('home.checkinContinueSub'), true, 'data-id="' + escape(own.id) + '"')
        : start('customer-new', 'house', sent ? t('home.checkinNew') : t('home.checkin'), t('home.homeownerSub', { q: questions, p: photos }), !sent)) + '</div></div></section>'
  }
  // The consultant's day (her Home): the visit that comes next, a slide to start it, then the others.
  const visits = shown().filter(record => record.mode !== 'customer')
  const next = visits.find(record => !finished(record))
  const others = shown().filter(record => record !== next).slice(0, 3)
  const today = shown().filter(record => sameDay(record.updated || record.created)).length
  const unknown = record => [Number(record.total) ? t('home.answeredOf', { filled: Number(record.filled) || 0, total: Number(record.total) }) : '', Number(record.review) ? t('home.toCheck', { n: Number(record.review) }) : ''].filter(Boolean)
  const bars = Array.from({ length: 30 }, (_, index) => '<b style="--i:' + index + ';--h:' + Math.round(8 + 24 * Math.abs(Math.sin(index * .62)) * (.5 + .5 * Math.abs(Math.cos(index * .23)))) + '"></b>').join('')
  const slide = (action, id) => '<div class="slide" data-slide-action="' + action + '"' + (id ? ' data-id="' + escape(id) + '"' : '') + '><div class="sw" aria-hidden="true">' + bars + '</div><span class="lbl2">' + t('home.slide') + '</span><button type="button" class="knob" aria-label="' + t('home.slide') + '">' + icon('mic') + '</button></div>'
  const card = next
    ? '<div class="next-visit"><div class="tm"><span class="pill ac">' + t('home.continue') + ' · ' + slotOf(next) + '</span><span class="muted">' + kind(next) + '</span></div><h2>' + escape(next.name) + '</h2><p class="muted">' + escape(addressOf(next) || t('home.noAddress')) + '</p>' +
      (unknown(next).length ? '<div class="unk">' + unknown(next).map(text => '<span class="pill">' + escape(text) + '</span>').join('') + '</div>' : '') + slide('open-record', next.id) + '</div>'
    : '<div class="next-visit"><div class="tm"><span class="pill ac">' + t('home.next') + '</span><span class="muted">' + t('kind.visit') + '</span></div><h2>' + t('home.noVisit') + '</h2><p class="muted">' + t('home.noVisitSub') + '</p>' + slide('new-customer', '') + '</div>'
  const later = others.length ? '<div class="sec">' + t('home.later') + '</div><div class="later-list">' + others.map(record => '<button type="button" class="later-row" data-action="open-record" data-id="' + escape(record.id) + '"><b class="tt">' + slotOf(record) + '</b><span><b>' + escape(record.name) + '</b><small>' +
    escape(addressOf(record) || kind(record)) + ' · ' + (record.mode === 'customer' ? (finished(record) ? t('home.checkinReceived') : t('home.checkinProgress', { filled: Number(record.filled) || 0, total: Number(record.total) || 0 })) : status(record)[1]) + '</small></span>' + icon('chevron-right') + '</button>').join('') + '</div>' : ''
  return '<section class="home day"><div class="home-sheet"><p class="muted day-line">' + new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'short' }) + ' · ' + t('home.visitsToday', { n: today }) + '</p>' + hello +
    '<div class="day-grid"><div>' + card + '</div><div>' + later + '<div class="day-buttons"><button type="button" class="btn outline" data-action="new-customer">' + icon('plus') + t('home.newVisit') + '</button>' +
    '<button type="button" class="btn outline" data-action="copy-checkin-link">' + icon('link') + t('home.sendLink') + '</button></div></div></div></div></section>'
}

/** A sent check-in whose homeowner left points open: "Needs on-site check: N items" and their names, highest cost first. */
function onSite(record) {
  const notice = record.mode === 'customer' && record.state?.customer?.finished ? record.state.customer.notice : null
  if (!notice?.count) return ''
  const lang = getLanguage() === 'de' ? 'de' : 'en'
  const names = notice.items.map(item => item.name?.[lang] || item.name?.en || '').filter(Boolean)
  const escape = text => String(text).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
  // The three costliest by name; the whole list is on the record's overview.
  const more = names.length - 3
  return '<span class="onsite-flag" title="' + escape(names.join(', ')) + '"><b>' + t('customers.onSite', { n: notice.count }) + '</b><small>' + escape(names.slice(0, 3).join(', ')) + (more > 0 ? ' +' + more : '') + '</small></span>'
}

/** The customer's initial in a round tile (her final list: initials and one status word, no percentages). */
function ring(record) {
  const name = String(record.name || '?').trim()
  return '<span class="ring initial" aria-hidden="true">' + (name[0] || '?').toUpperCase().replace(/[&<>"']/g, '') + '</span>'
}

/** The database: one row per customer, newest first. */
export function customersPage(ctx) {
  const { icon, escape } = ctx
  const rows = shown()
  const row = record => { const [tone, label] = status(record); return '<tr data-action="open-record" data-id="' + escape(record.id) + '" tabindex="0">' +
    '<td class="who"><div class="who-row">' + ring(record) + '<div><b>' + escape(record.name) + '</b><small>' + escape(addressOf(record)) + '</small><small class="kind-date">' + kind(record) + (record.created || record.updated ? ' · ' + date(record.created || record.updated) : '') + '</small></div></div></td>' +
    '<td class="wide">' + kind(record) + '</td><td class="wide">' + (record.created || record.updated ? date(record.created || record.updated) : '') + '</td>' +
    '<td><span class="pill ' + tone + '">' + label + '</span><small>' + t('customers.answered', { filled: Number(record.filled) || 0, total: Number(record.total) || 0 }) + (Number(record.review) ? ' · ' + t('customers.toCheck', { n: Number(record.review) }) : '') + '</small>' + onSite(record) + '</td>' +
    '<td class="go">' + icon('chevron-right') + '</td></tr>' }
  // Online saving: the demo server is shared, so the page says to use fictional data and offers to upload older records.
  const cloud = cloudOn(ctx)
  const localOnly = cloud ? cache.filter(record => !remote.some(row => row.id === record.id) && !saves.has(record.id)) : []
  return '<section class="customers"><div class="page-head"><div><h1>' + t('customers.title') + '</h1><p class="muted">' + t('customers.lead') + '</p>' +
    (cloud ? '<p class="muted sync-note">' + t('sync.note') + '</p>' : '') +
    (localOnly.length ? ctx.action('sync-local-customers', t('sync.uploadEarlier', { n: localOnly.length }), 'upload', 'outline') : '') + '</div></div>' +
    (listError ? '<p class="muted" role="status">' + escape(listError) + '</p>' : '') +
    (rows.length ? '<div class="panel table-wrap"><table class="records"><thead><tr><th>' + t('customers.colCustomer') + '</th><th class="wide">' + t('customers.colType') + '</th><th class="wide">' + t('customers.colDate') + '</th><th>' + t('customers.colStatus') + '</th><th></th></tr></thead><tbody>' + rows.map(row).join('') + '</tbody></table></div>'
      : '<div class="panel empty-state">' + icon('users') + '<b>' + t('customers.empty') + '</b><p class="muted">' + t('customers.emptyText') + '</p><a class="btn outline" href="#home">' + icon('house') + '<span>' + t('customers.goHome') + '</span></a></div>') +
    '<h2 class="list-head">' + t('customers.try') + '</h2><button type="button" class="panel sample-row" data-action="demo"><span class="initial" aria-hidden="true">' + icon('play') + '</span><span><b>' + t('customers.samples') + '</b><small>' + t('customers.samplesSub') + '</small></span>' + icon('chevron-right') + '</button></section>'
}

// The record's sections, in the app's language. The tab bar is the only way between them.
const TABS = [['visit', 'layout-dashboard'], ['conversation', 'message-circle'], ['checklist', 'list-checks'], ['photos', 'camera'], ['handover', 'clipboard-list']]
/** The language of a record: German when its conversation was German. */
export const recordLanguage = state => state?.language === 'de' || state?.customer?.lang === 'de' ? 'de' : 'en'

/** The frame of one record: the way back, whose record it is, and its sections. */
export function recordBar(ctx) {
  const { icon, escape } = ctx
  const state = ctx.state()
  if (ctx.embedded) return ''
  const view = ctx.view()
  const demo = isDemo(state)
  const kindText = state.mode === 'customer' ? t('kind.checkin') : t('kind.visit')
  const where = [addressOf(state), demo ? '' : kindText].filter(Boolean).join(' · ')
  return (demo ? '<div class="demo-banner" lang="' + getLanguage() + '">' + icon('info') + '<span>' + t('demo.banner') + '</span>' + ctx.action('exit-demo', t('demo.exit'), 'x', 'outline') + '</div>' : '') +
    '<div class="record-bar"><a class="back" href="' + (demo ? '#home' : '#customers') + '">' + icon('chevron-left') + (demo ? t('nav.home') : t('nav.customers')) + '</a>' +
    '<div class="record-who"><b title="' + escape(state.name) + '">' + escape(state.name) + '</b>' + (where ? '<small title="' + escape(where) + '">' + escape(where) + '</small>' : '') + '</div></div>' +
    '<nav class="record-tabs" aria-label="' + t('record.nav') + '">' + TABS.map(([id, glyph]) => '<a href="#' + id + '" class="' + (view === id ? 'active' : '') + '"' + (view === id ? ' aria-current="page"' : '') + '>' + icon(glyph) + '<span>' + t('tab.' + id) + '</span></a>').join('') + '</nav>'
}

/** On a phone the tabs scroll sideways: keep the open one in view, without moving the page. */
export function showActiveTab(root) {
  const bar = root.querySelector('.record-tabs')
  const active = bar?.querySelector('.active')
  if (!bar || !active || bar.scrollWidth <= bar.clientWidth) return
  bar.scrollLeft = Math.max(0, active.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2)
}

// With online saving on, the start forms say the demo server is shared (Martin): fictional data only. Never on a demo.
let fictionalNote = false
const form = (id, mode, intro, button, demo = false, name = '') => '<form id="' + id + '"><input type="hidden" name="mode" value="' + mode + '">' + (demo ? '<input type="hidden" name="demo" value="1">' : '') + '<p class="muted">' + intro + '</p>' +
  (fictionalNote && !demo ? '<p class="muted sync-note">' + t('sync.fictional') + '</p>' : '') +
  '<label class="field">' + (mode === 'customer' ? t('form.yourName') : t('form.customerName')) + '<input name="name" placeholder="' + t('form.namePh') + '" value="' + name + '" required></label>' +
  '<label class="field">' + t('form.address') + '<input name="place" placeholder="' + t('form.addressPh') + '"></label>' +
  (mode === 'consultant' && !demo ? '<label class="field">' + t('form.when') + '<input name="visitAt" type="datetime-local"></label>' : '') +
  '<div class="dialog-actions"><button class="btn primary">' + button + '</button></div></form>'

/** Handles the buttons of these pages. Returns true when the click was one of ours. */
export async function homeAction(kind, button, ctx) {
  fictionalNote = cloudOn(ctx)
  if (kind === 'copy-checkin-link') {
    try { await navigator.clipboard.writeText(location.origin + '/#checkin') } catch {}
    ctx.notify(t('home.linkCopied'))
    return true
  }
  if (kind === 'retry-customer-save') {
    await Promise.all(retryCustomerSaves(ctx))
    ctx.render()
    return true
  }
  // Records this user kept on this device before online saving: uploaded only after an explicit yes (the server is shared).
  if (kind === 'sync-local-customers') {
    ctx.modal(t('sync.uploadTitle'), '<p>' + t('sync.uploadText') + '</p><div class="dialog-actions">' + ctx.action('confirm-sync-local-customers', t('sync.uploadConfirm'), 'upload', 'primary') + '</div>')
    return true
  }
  if (kind === 'confirm-sync-local-customers') {
    if (!cloudOn(ctx)) { ctx.closeDialog(); return true }
    const pending = cache.filter(record => !remote.some(row => row.id === record.id) && record.state?.named && !isDemo(record.state) && record.id === record.state.id)
    try {
      for (const { syncVersion, ...record } of pending) {
        try {
          const result = await uploadCustomer({ ...record, state: { ...record.state, ownerId: record.ownerId }, sync: { version: 0, pending: crypto.randomUUID() } })
          versions.set(record.id, result.version)
          rememberVersion(ctx, record.id)
        } catch (error) { if (error.status !== 409) throw error }
      }
      ctx.closeDialog()
      ctx.notify(pending.length ? t('sync.uploaded') : t('sync.nothingToUpload'))
      await refreshRecords(ctx)
    } catch (error) { ctx.notify(error.message) }
    return true
  }
  if (kind === 'new-customer') return ctx.modal(t('form.newVisit'), form('customer-new-form', 'consultant', t('form.who'), t('form.continue'))), true
  if (kind === 'customer-start' || kind === 'customer-new') {
    const open = kind === 'customer-start' && unfinishedCheckIn()
    if (open) return ctx.modal(t('form.welcomeBack'), '<p class="muted">' + t('form.alreadyStarted') + '</p><div class="dialog-actions demo-list">' +
      ctx.action('resume-checkin', t('form.continueAs', { name: ctx.escape(open.name) }), 'rotate-ccw', 'primary', 'data-id="' + ctx.escape(open.id) + '"') + ctx.action('customer-new', t('form.startNew'), 'plus', 'outline') + '</div>'), true
    const [questions, photos] = ctx.checkInSize()
    // A homeowner checks in under their own name.
    return ctx.modal(t('form.checkinTitle'), form('customer-new-form', 'customer', t('form.checkinIntro', { q: questions, p: photos }), t('form.start'), false, ctx.escape(ctx.user()?.name || ''))), true
  }
  // The consultant can try the homeowner's check-in from the demo dialog. It is a demo: nothing is saved as a record.
  if (kind === 'demo-checkin') {
    const [questions, photos] = ctx.checkInSize()
    return ctx.modal(t('demo.checkinTitle'), form('customer-new-form', 'customer', t('demo.checkinIntro') + ' ' + t('form.checkinIntro', { q: questions, p: photos }), t('form.start'), true)), true
  }
  if (kind === 'demo') {
    const consultant = ctx.user()?.role === 'consultant'
    return ctx.modal(t('demo.title'), '<p class="muted">' + t('demo.lead') + '</p><div class="dialog-actions demo-list">' +
      // First: one short visit that shows filled, missing, conflict, needs human and both planner flags (asbestos, cabinet).
      ctx.action('reset-demo', t('demo.short'), 'play', 'primary') + '<small class="demo-hint">' + t('demo.shortSub') + '</small>' +
      ['1', '2', '3'].map(number => ctx.action('load-case', t('demo.visit', { n: number, label: t('demo.case' + number) }), 'play', 'outline', 'data-id="' + number + '"')).join('') + (consultant ? ctx.action('demo-checkin', t('demo.checkin'), 'house', 'outline') : '') + '</div>'), true
  }
  // A customer in the list always opens their record. An unfinished visit offers "Continue" there.
  if (kind === 'open-record' || kind === 'resume-checkin') {
    let record = shown().find(item => item.id === (button.dataset.id || button.closest('[data-id]')?.dataset.id))
    if (!record) return true
    // Saved online only, or newer online (another device or tab): download it first, then it is on this device too.
    if (record.remote) {
      try { record = await fetchRecord(ctx, record.id) } catch (error) { ctx.notify(error.message); return true }
    }
    ctx.setState(record.state)
    ctx.save()
    ctx.closeDialog()
    ctx.navigate(kind === 'resume-checkin' ? 'customer' : 'visit')
    return true
  }
  if (kind === 'exit-demo') { ctx.setState(ctx.blank(false)); ctx.save(); ctx.navigate('home'); return true }
  return false
}

/** Creates the visit from either start form. Returns true when the form was one of ours. */
export function homeSubmit(formElement, data, ctx) {
  if (formElement.id !== 'customer-new-form') return false
  // One tap starts one customer (a second tap while saving would start a second one).
  const submit = formElement.querySelector('button')
  if (submit) submit.disabled = true
  const mode = data.get('mode') === 'customer' ? 'customer' : 'consultant'
  const demo = data.get('demo') === '1'
  ctx.setState({ ...ctx.blank(false), name: String(data.get('name')).trim() || t('form.newCustomer'), place: String(data.get('place')).trim(), named: true, mode, created: Date.now(), visitAt: Date.parse(String(data.get('visitAt') || '')) || 0,
    language: getLanguage(), ownerId: demo ? undefined : ctx.user()?.id, ...(demo ? { demoCheckIn: true } : {}) })
  // Saved on this device right away; the online copy follows in the background (no wait before the next screen).
  ctx.save()
  ctx.closeDialog()
  ctx.navigate(mode === 'customer' ? 'customer' : 'guide')
  return true
}

// ---- Launch screen (her mock): the Reonic mark springs in and the wordmark slides out of it, once per session. ----
// The very first launch on a device adds a waveform under it ("Touch and talk"); touching it moves the bars like a
// voice. It never waits for long: a tap, a key or a few seconds go on to the app. ?launch=0 or sessionStorage /
// localStorage "reonic-launch" = "off" turn it off (the browser tests do this); ?launch=1 shows it, ?launch=first the waveform.
export function showLaunch({ icon, skip = false }) {
  if (!globalThis.document) return
  let param = null
  try { param = new URL(location.href).searchParams.get('launch') } catch {}
  const read = store => { try { return store.getItem('reonic-launch') } catch { return null } }
  if (param === '0') { try { sessionStorage.setItem('reonic-launch', 'off') } catch {} return }
  const forced = param === '1' || param === 'first'
  if (!forced && (skip || read(sessionStorage) || read(localStorage) === 'off')) return
  try { sessionStorage.setItem('reonic-launch', 'seen') } catch {}
  let first = param === 'first'
  try { if (!localStorage.getItem('reonic-launched')) first = first || param !== '1'; localStorage.setItem('reonic-launched', '1') } catch {}
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const bars = first ? '<div class="launch-stage"><div class="launch-wave idle" aria-hidden="true">' + Array.from({ length: 26 }, (_, index) => '<b style="--i:' + index + '"></b>').join('') + '</div><p class="launch-hint">' + t('launch.touch') + '</p></div>' : ''
  const node = document.createElement('div')
  node.className = 'launch' + (first ? ' first' : '')
  node.setAttribute('role', 'dialog')
  node.setAttribute('aria-label', 'Reonic Walk Through')
  // Her launch: one centred mark, the app's name under it, "by Reonic" at the bottom; Home then opens like a door.
  node.innerHTML = '<span class="launch-mark brand-mark">' + icon('zap') + '</span><span class="launch-tag">Walk Through</span>' + bars +
    '<span class="launch-by">' + t('launch.by') + '</span>' +
    '<button type="button" class="launch-skip">' + t('launch.skip') + '</button>'
  document.body.append(node)
  let gone = false
  const close = (delay = 0) => { if (gone) return; gone = true; setTimeout(() => { node.classList.add('out'); if (!reduced) document.querySelector('.layout')?.classList.add('walkin'); setTimeout(() => node.remove(), reduced ? 10 : 320) }, delay) }
  node.querySelector('.launch-skip').addEventListener('click', () => close())
  addEventListener('keydown', event => { if (['Escape', 'Enter', ' '].includes(event.key)) close() }, { once: true })
  if (!first) { node.addEventListener('pointerdown', () => close()); setTimeout(() => close(), reduced ? 900 : 2050); return }
  // First launch: the bars follow the finger; letting go shows the app's name, then the app.
  const wave = node.querySelector('.launch-wave')
  const lines = [...wave.children]
  let down = false
  const finish = () => {
    if (gone) return
    wave.classList.add('gone')
    node.querySelector('.launch-hint').style.opacity = 0
    const name = document.createElement('p')
    name.className = 'launch-name'
    name.innerHTML = [...'Walk Through'].map((char, index) => '<i style="--i:' + index + '">' + (char === ' ' ? '&nbsp;' : char) + '</i>').join('')
    setTimeout(() => node.querySelector('.launch-stage').append(name), 300)
    close(1500)
  }
  const move = event => {
    if (gone) return
    wave.classList.remove('idle')
    const box = wave.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width
    lines.forEach((line, index) => { const k = Math.abs(index / (lines.length - 1) - x); line.style.height = Math.max(8, (down ? 100 : 60) * Math.exp(-k * k * 28) * (.75 + Math.random() * .25)) + 'px' })
  }
  wave.addEventListener('pointermove', move)
  wave.addEventListener('pointerdown', event => { down = true; try { wave.setPointerCapture(event.pointerId) } catch {} move(event) })
  wave.addEventListener('pointerup', () => { down = false; finish() })
  wave.addEventListener('pointercancel', () => { down = false; finish() })
  setTimeout(() => { if (!down) finish() }, reduced ? 1200 : 4200)
}
