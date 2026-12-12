// Home, the customer list, and the frame around one customer's record.
//
// Home asks one thing: who are you? The consultant starts a guided site visit, the homeowner a self
// check-in. Records never show on Home: everything that belongs to one customer (conversation, photos,
// checklist, handover) lives inside that customer's record, reached from Customers in the navigation.
// Records are kept in the same browser database as the open visit, under "record:<visit id>".
// Every record belongs to the signed-in user who made it (ownerId); the list shows only that user's records.
import { getLanguage, locale, t } from './i18n.mjs'

let cache = []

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
  if (!db) return
  const before = cache.map(record => record.id + record.updated).join()
  cache = await new Promise(resolve => {
    const read = db.transaction('visit').objectStore('visit').getAll(IDBKeyRange.bound('record:', 'record:￿'))
    const owner = ctx.user()?.id
    // Only the signed-in user's records. Records from before sign-in existed have no owner and stay hidden.
    read.onsuccess = () => resolve((read.result || []).filter(record => owner && record.ownerId === owner).sort((a, b) => b.updated - a.updated))
    read.onerror = () => resolve(cache)
  })
  if (cache.map(record => record.id + record.updated).join() !== before && ctx.view() === 'customers') ctx.render()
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
    total, filled, photos: photoCount(state), review: toCheckItems(fresh).length, state,
  }
  db.transaction('visit', 'readwrite').objectStore('visit').put(record, 'record:' + state.id)
  cache = [record, ...cache.filter(other => other.id !== record.id)]
}

const date = time => new Date(time).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })
const kind = record => record.mode === 'customer' ? t('kind.checkin') : t('kind.visit')
const status = record => record.done ? ['green', t('status.done')] : ['amber', t('status.progress')]
const unfinishedCheckIn = () => cache.find(record => record.mode === 'customer' && !record.state.customer?.finished)
export const ownCheckIn = () => cache.find(record => record.mode === 'customer')
export const recordCount = () => cache.length

/** Home: who are you (signed out), or the one thing each role starts here (signed in). */
export function homePage(ctx) {
  const { icon, escape } = ctx
  const user = ctx.user()
  const [questions, photos] = ctx.checkInSize()
  const start = (action, glyph, title, text, primary = false, attrs = '') => '<button type="button" class="home-start' + (primary ? ' primary' : '') + '" data-action="' + action + '" ' + attrs + '>' + icon(glyph) + '<span><b>' + title + '</b><small>' + text + '</small></span>' + icon('chevron-right') + '</button>'
  const hero = '<div class="home-hero"><span class="home-mark">' + icon('zap') + '</span><h1>' + t('home.title') + '</h1><p>' + t('home.lead') + '</p></div>'
  // "See a demo" is a real secondary button under the main choices (no sign-in needed), not a footer link.
  const foot = (demo = true) => (demo ? '<button type="button" class="btn outline big home-demo" data-action="demo">' + icon('play') + '<span>' + t('home.demo') + '</span></button><p class="home-demo-note">' + t('home.demoSub') + '</p>' : '') +
    '<div class="home-foot"><a href="#evaluation">' + t('home.tested') + '</a></div>'
  if (!user) return '<section class="home">' + hero + '<p class="home-ask">' + t('home.ask') + '</p><div class="home-actions">' +
    start('signin-role', 'briefcase', t('home.consultant'), t('home.consultantSub'), true, 'data-role="consultant"') +
    start('signin-role', 'house', t('home.homeowner'), t('home.homeownerSub', { q: questions, p: photos }), false, 'data-role="homeowner"') + '</div>' + foot() + '</section>'
  const hello = '<p class="home-ask">' + t('home.hello', { name: escape(user.name) }) + '</p>'
  if (user.role === 'homeowner') {
    const own = ownCheckIn()
    const sent = own?.state.customer?.finished
    return '<section class="home">' + hero + hello + (sent ? '<p class="home-note">' + icon('circle-check') + '<span>' + t('home.checkinSent') + '</span></p>' : '') + '<div class="home-actions">' +
      (own && !sent ? start('resume-checkin', 'message-circle', t('home.checkinContinue'), t('home.checkinContinueSub'), true, 'data-id="' + escape(own.id) + '"')
        : start('customer-new', 'house', sent ? t('home.checkinNew') : t('home.checkin'), t('home.homeownerSub', { q: questions, p: photos }), !sent)) + '</div>' + foot(false) + '</section>'
  }
  return '<section class="home">' + hero + hello + '<div class="home-actions">' +
    start('new-customer', 'briefcase', t('home.startVisit'), t('home.startVisitSub'), true) +
    '<a class="home-start" href="#customers">' + icon('users') + '<span><b>' + t('home.customers') + '</b><small>' + t('home.customersSub', { n: cache.length }) + '</small></span>' + icon('chevron-right') + '</a></div>' + foot() + '</section>'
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

/** The database: one row per customer, newest first. */
export function customersPage(ctx) {
  const { icon, escape } = ctx
  const row = record => { const [tone, label] = status(record); return '<tr data-action="open-record" data-id="' + escape(record.id) + '" tabindex="0">' +
    '<td class="who"><b>' + escape(record.name) + '</b><small>' + escape(addressOf(record)) + '</small></td>' +
    '<td class="wide">' + kind(record) + '</td><td class="wide">' + date(record.created || record.updated) + '</td>' +
    '<td><span class="pill ' + tone + '">' + label + '</span><small>' + t('customers.answered', { filled: record.filled, total: record.total }) + (record.review ? ' · ' + t('customers.toCheck', { n: record.review }) : '') + '</small>' + onSite(record) + '</td>' +
    '<td class="go">' + icon('chevron-right') + '</td></tr>' }
  return '<section class="customers"><div class="page-head"><div><h1>' + t('customers.title') + '</h1><p class="muted">' + t('customers.lead') + '</p></div></div>' +
    (cache.length ? '<div class="panel table-wrap"><table class="records"><thead><tr><th>' + t('customers.colCustomer') + '</th><th class="wide">' + t('customers.colType') + '</th><th class="wide">' + t('customers.colDate') + '</th><th>' + t('customers.colStatus') + '</th><th></th></tr></thead><tbody>' + cache.map(row).join('') + '</tbody></table></div>'
      : '<div class="panel empty-state">' + icon('users') + '<b>' + t('customers.empty') + '</b><p class="muted">' + t('customers.emptyText') + '</p><a class="btn outline" href="#home">' + icon('house') + '<span>' + t('customers.goHome') + '</span></a></div>') + '</section>'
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

const form = (id, mode, intro, button, demo = false, name = '') => '<form id="' + id + '"><input type="hidden" name="mode" value="' + mode + '">' + (demo ? '<input type="hidden" name="demo" value="1">' : '') + '<p class="muted">' + intro + '</p>' +
  '<label class="field">' + (mode === 'customer' ? t('form.yourName') : t('form.customerName')) + '<input name="name" placeholder="' + t('form.namePh') + '" value="' + name + '" required></label>' +
  '<label class="field">' + t('form.address') + '<input name="place" placeholder="' + t('form.addressPh') + '"></label>' +
  '<div class="dialog-actions"><button class="btn primary">' + button + '</button></div></form>'

/** Handles the buttons of these pages. Returns true when the click was one of ours. */
export async function homeAction(kind, button, ctx) {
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
    const record = cache.find(item => item.id === (button.dataset.id || button.closest('[data-id]')?.dataset.id))
    if (!record) return true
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
  const mode = data.get('mode') === 'customer' ? 'customer' : 'consultant'
  const demo = data.get('demo') === '1'
  ctx.setState({ ...ctx.blank(false), name: String(data.get('name')).trim() || t('form.newCustomer'), place: String(data.get('place')).trim(), named: true, mode, created: Date.now(),
    language: getLanguage(), ownerId: demo ? undefined : ctx.user()?.id, ...(demo ? { demoCheckIn: true } : {}) })
  ctx.save()
  ctx.closeDialog()
  ctx.navigate(mode === 'customer' ? 'customer' : 'guide')
  return true
}
