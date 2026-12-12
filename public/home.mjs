// Home, the customer list, and the frame around one customer's record.
//
// Home asks one thing: who are you? The consultant starts a guided site visit, the homeowner a self
// check-in. Records never show on Home: everything that belongs to one customer (conversation, photos,
// checklist, handover) lives inside that customer's record, reached from Customers in the navigation.
// Records are kept in the same browser database as the open visit, under "record:<visit id>".

let cache = []

export const isDemo = state => Boolean(state?.sample || state?.caseId)

// ---- One way to count, used on every screen (Guide, Overview, Checklist, Customers). ----
const fillable = result => result.items.filter(item => item.type !== 'Signature')
/** Answers a person has to look at: a conflict or "needs human". A question asked in two blocks counts once. */
export function toCheckItems(result) {
  const seen = new Set()
  return fillable(result).filter(item => (item.status === 'conflict' || item.status === 'needs human') && !seen.has(item.title) && seen.add(item.title))
}
/** Checklist answers: how many are filled, out of how many fields (signatures are left to people). */
export const answered = result => ({ filled: fillable(result).filter(item => item.status === 'filled').length, total: fillable(result).length })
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
    read.onsuccess = () => resolve((read.result || []).sort((a, b) => b.updated - a.updated))
    read.onerror = () => resolve(cache)
  })
  if (cache.map(record => record.id + record.updated).join() !== before && ctx.view() === 'customers') ctx.render()
}

/** Keep the open visit in the customer list. Demo visits and untouched blanks are not records. */
export function saveRecord(ctx) {
  const state = ctx.state()
  const db = ctx.db()
  if (!db || !state || isDemo(state) || ctx.embedded || !state.named) return
  // Counted from the visit as it is now, not from the page that happens to be on screen.
  const fresh = ctx.fresh()
  const { filled, total } = answered(fresh)
  const record = {
    id: state.id, name: state.name, place: addressOf(state), mode: state.mode || 'consultant', done: Boolean(state.done), created: state.created || Date.now(), updated: Date.now(),
    total, filled, photos: photoCount(state), review: toCheckItems(fresh).length, state,
  }
  db.transaction('visit', 'readwrite').objectStore('visit').put(record, 'record:' + state.id)
  cache = [record, ...cache.filter(other => other.id !== record.id)]
}

const date = time => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const kind = record => record.mode === 'customer' ? 'Self check-in' : 'Site visit'
const status = record => record.done ? ['green', 'Done'] : ['amber', 'In progress']
const unfinishedCheckIn = () => cache.find(record => record.mode === 'customer' && !record.state.customer?.finished)

export function homePage(ctx) {
  const { icon } = ctx
  const [questions, photos] = ctx.checkInSize()
  return '<section class="home">' +
    '<div class="home-hero"><span class="home-mark">' + icon('zap') + '</span><h1>The site visit that fills in its own checklist</h1>' +
    '<p>Talk, take a few photos, done. Every answer shows where it comes from.</p></div>' +
    '<p class="home-ask">Who are you?</p><div class="home-actions">' +
    '<button type="button" class="home-start primary" data-action="new-customer">' + icon('briefcase') + '<span><b>I’m the consultant</b><small>Start a site visit with a customer</small></span>' + icon('chevron-right') + '</button>' +
    '<button type="button" class="home-start" data-action="customer-start">' + icon('house') + '<span><b>I’m the homeowner</b><small>Self check-in: ' + questions + ' short questions and ' + photos + ' photos</small></span>' + icon('chevron-right') + '</button></div>' +
    '<div class="home-foot"><button type="button" class="link" data-action="demo">See a demo</button><a href="#evaluation">How we tested it</a></div></section>'
}

/** The database: one row per customer, newest first. */
export function customersPage(ctx) {
  const { icon, escape } = ctx
  const row = record => { const [tone, label] = status(record); return '<tr data-action="open-record" data-id="' + escape(record.id) + '" tabindex="0">' +
    '<td class="who"><b>' + escape(record.name) + '</b><small>' + escape(addressOf(record)) + '</small></td>' +
    '<td class="wide">' + kind(record) + '</td><td class="wide">' + date(record.created || record.updated) + '</td>' +
    '<td><span class="pill ' + tone + '">' + label + '</span><small>' + record.filled + ' of ' + record.total + ' answered' + (record.review ? ' · ' + record.review + ' to check' : '') + '</small></td>' +
    '<td class="go">' + icon('chevron-right') + '</td></tr>' }
  return '<section class="customers"><div class="page-head"><div><h1>Customers</h1><p class="muted">Every site visit and self check-in, newest first.</p></div></div>' +
    (cache.length ? '<div class="panel table-wrap"><table class="records"><thead><tr><th>Customer</th><th class="wide">Type</th><th class="wide">Date</th><th>Status</th><th></th></tr></thead><tbody>' + cache.map(row).join('') + '</tbody></table></div>'
      : '<div class="panel empty-state">' + icon('users') + '<b>No customers yet</b><p class="muted">Start a visit from Home. It appears here.</p><a class="btn outline" href="#home">' + icon('house') + '<span>Go to Home</span></a></div>') + '</section>'
}

/** The frame of one record: the way back, whose record it is, and its sections. */
// The record's sections, in English and German. The tab bar is the only way between them.
const TABS = {
  en: [['visit', 'Overview', 'layout-dashboard'], ['conversation', 'Talk', 'message-circle'], ['checklist', 'Checklist', 'list-checks'], ['photos', 'Photos', 'camera'], ['handover', 'Handover', 'clipboard-list']],
  de: [['visit', 'Übersicht', 'layout-dashboard'], ['conversation', 'Gespräch', 'message-circle'], ['checklist', 'Checkliste', 'list-checks'], ['photos', 'Fotos', 'camera'], ['handover', 'Übergabe', 'clipboard-list']],
}
/** The language of a record: German when its conversation was German. */
export const recordLanguage = state => state?.language === 'de' || state?.customer?.lang === 'de' ? 'de' : 'en'

/** The frame of one record: the way back, whose record it is, and its sections. */
export function recordBar(ctx) {
  const { icon, escape } = ctx
  const state = ctx.state()
  if (ctx.embedded) return ''
  const view = ctx.view()
  const demo = isDemo(state)
  const de = recordLanguage(state) === 'de'
  const kindText = state.mode === 'customer' ? (de ? 'Selbstauskunft' : 'Self check-in') : (de ? 'Vor-Ort-Termin' : 'Site visit')
  const where = [addressOf(state), demo ? '' : kindText].filter(Boolean).join(' · ')
  return (demo ? '<div class="demo-banner" lang="' + (de ? 'de' : 'en') + '">' + icon('info') + '<span>' + (de ? '<b>Demo.</b> Beispieldaten, nicht bei Ihren Kunden gespeichert.' : '<b>Demo.</b> Sample data, not saved to your customers.') + '</span>' + ctx.action('exit-demo', de ? 'Demo beenden' : 'Exit demo', 'x', 'outline') + '</div>' : '') +
    '<div class="record-bar"><a class="back" href="' + (demo ? '#home' : '#customers') + '">' + icon('chevron-left') + (demo ? (de ? 'Start' : 'Home') : (de ? 'Kunden' : 'Customers')) + '</a>' +
    '<div class="record-who"><b title="' + escape(state.name) + '">' + escape(state.name) + '</b>' + (where ? '<small title="' + escape(where) + '">' + escape(where) + '</small>' : '') + '</div></div>' +
    '<nav class="record-tabs" aria-label="Record">' + TABS[de ? 'de' : 'en'].map(([id, label, glyph]) => '<a href="#' + id + '" class="' + (view === id ? 'active' : '') + '"' + (view === id ? ' aria-current="page"' : '') + '>' + icon(glyph) + '<span>' + label + '</span></a>').join('') + '</nav>'
}

/** On a phone the tabs scroll sideways: keep the open one in view, without moving the page. */
export function showActiveTab(root) {
  const bar = root.querySelector('.record-tabs')
  const active = bar?.querySelector('.active')
  if (!bar || !active || bar.scrollWidth <= bar.clientWidth) return
  bar.scrollLeft = Math.max(0, active.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2)
}

const form = (id, mode, intro, button) => '<form id="' + id + '"><input type="hidden" name="mode" value="' + mode + '"><p class="muted">' + intro + '</p>' +
  '<label class="field">' + (mode === 'customer' ? 'Your name' : 'Customer name') + '<input name="name" placeholder="e.g. Weber" required></label>' +
  '<label class="field">Address<input name="place" placeholder="Street, number, town"></label>' +
  '<div class="dialog-actions"><button class="btn primary">' + button + '</button></div></form>'

/** Handles the buttons of these pages. Returns true when the click was one of ours. */
export async function homeAction(kind, button, ctx) {
  if (kind === 'new-customer') return ctx.modal('New site visit', form('customer-new-form', 'consultant', 'Who are you visiting?', 'Continue')), true
  if (kind === 'customer-start' || kind === 'customer-new') {
    const open = kind === 'customer-start' && unfinishedCheckIn()
    if (open) return ctx.modal('Welcome back', '<p class="muted">You already started a self check-in on this device.</p><div class="dialog-actions demo-list">' +
      ctx.action('resume-checkin', 'Continue as ' + ctx.escape(open.name), 'rotate-ccw', 'primary', 'data-id="' + ctx.escape(open.id) + '"') + ctx.action('customer-new', 'Start a new one', 'plus', 'outline') + '</div>'), true
    const [questions, photos] = ctx.checkInSize()
    return ctx.modal('Self check-in', form('customer-new-form', 'customer', questions + ' short questions and ' + photos + ' photos, so your installer comes prepared. You can pause any time.', 'Start')), true
  }
  if (kind === 'demo') {
    return ctx.modal('Demo', '<p class="muted">Real Reonic conversations with our photo picks, run through the whole pipeline. Nothing here is saved to your customers.</p><div class="dialog-actions demo-list">' +
      [['1', 'Heat pump and PV'], ['2', 'PV, battery and heat pump'], ['3', 'Oil heating to heat pump']].map(([number, label]) => ctx.action('load-case', 'Visit ' + number + ' · ' + label, 'play', 'outline', 'data-id="' + number + '"')).join('') +
      ctx.action('reset-demo', 'Short sample visit', 'play', 'outline') + '</div>'), true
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
  ctx.setState({ ...ctx.blank(false), name: String(data.get('name')).trim() || 'New customer', place: String(data.get('place')).trim(), named: true, mode, created: Date.now() })
  ctx.save()
  ctx.closeDialog()
  ctx.navigate(mode === 'customer' ? 'customer' : 'guide')
  return true
}
