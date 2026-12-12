// Home, the customer list, and the frame around one customer's record.
//
// Home asks one thing: who are you? The consultant starts a guided site visit, the homeowner a self
// check-in. Everything that belongs to one customer (conversation, photos, checklist, handover) lives
// inside that customer's record, reached from the customer list.
// Records are kept in the same browser database as the open visit, under "record:<visit id>".

let cache = []

export const isDemo = state => Boolean(state?.sample || state?.caseId)

export async function refreshRecords(ctx) {
  const db = ctx.db()
  if (!db) return
  const before = cache.map(record => record.id + record.updated).join()
  cache = await new Promise(resolve => {
    const read = db.transaction('visit').objectStore('visit').getAll(IDBKeyRange.bound('record:', 'record:￿'))
    read.onsuccess = () => resolve((read.result || []).sort((a, b) => b.updated - a.updated))
    read.onerror = () => resolve(cache)
  })
  if (cache.map(record => record.id + record.updated).join() !== before && ['home', 'customers'].includes(ctx.view())) ctx.render()
}

/** Keep the open visit in the customer list. Demo visits and untouched blanks are not records. */
export function saveRecord(ctx) {
  const state = ctx.state()
  const db = ctx.db()
  if (!db || !state || isDemo(state) || ctx.embedded || !state.named) return
  // Counted from the visit as it is now, not from the page that happens to be on screen.
  const items = ctx.fresh().items.filter(item => item.type !== 'Signature')
  const record = {
    id: state.id, name: state.name, place: state.place, mode: state.mode || 'consultant', done: Boolean(state.done), created: state.created || Date.now(), updated: Date.now(),
    total: items.length, filled: items.filter(item => item.status === 'filled').length, photos: state.photos.length,
    review: items.filter(item => item.status === 'conflict' || item.status === 'needs human').length, state,
  }
  db.transaction('visit', 'readwrite').objectStore('visit').put(record, 'record:' + state.id)
  cache = [record, ...cache.filter(other => other.id !== record.id)]
}

const date = time => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const kind = record => record.mode === 'customer' ? 'Self check-in' : 'Site visit'
const status = record => record.done ? ['green', 'Done'] : ['amber', 'In progress']
const unfinishedCheckIn = () => cache.find(record => record.mode === 'customer' && !record.state.customer?.finished)

export function homePage(ctx) {
  const { icon, escape } = ctx
  const resume = cache.find(record => !record.done)
  return '<section class="home">' +
    '<div class="home-hero"><span class="home-mark">' + icon('zap') + '</span><h1>The site visit that fills in its own checklist</h1>' +
    '<p>Talk, take a few photos, done. Every answer shows where it comes from.</p></div>' +
    '<p class="home-ask">Who are you?</p><div class="home-actions">' +
    '<button type="button" class="home-start primary" data-action="new-customer">' + icon('briefcase') + '<span><b>I’m the consultant</b><small>Start a site visit with a customer</small></span>' + icon('chevron-right') + '</button>' +
    '<button type="button" class="home-start" data-action="customer-start">' + icon('house') + '<span><b>I’m the homeowner</b><small>Self check-in: prepare your visit in ten minutes</small></span>' + icon('chevron-right') + '</button></div>' +
    (resume ? '<button type="button" class="home-resume" data-action="open-record" data-id="' + escape(resume.id) + '">' + icon('rotate-ccw') + '<span><b>Continue with ' + escape(resume.name) + '</b><small>' + kind(resume) + ' · ' + resume.filled + ' of ' + resume.total + ' answered</small></span>' + icon('chevron-right') + '</button>' : '') +
    '<button type="button" class="home-resume home-customers" data-action="go-customers">' + icon('users') + '<span><b>Customers</b><small>' + (cache.length ? cache.length + ' record' + (cache.length === 1 ? '' : 's') + ': conversation, photos, checklist, handover' : 'Every visit and self check-in is kept here') + '</small></span>' + icon('chevron-right') + '</button>' +
    '<div class="home-foot"><button type="button" class="link" data-action="demo">See a demo</button><a href="#evaluation">How we tested it</a></div></section>'
}

/** The database: one row per customer, newest first. */
export function customersPage(ctx) {
  const { icon, escape } = ctx
  const row = record => { const [tone, label] = status(record); return '<tr data-action="open-record" data-id="' + escape(record.id) + '" tabindex="0">' +
    '<td><b>' + escape(record.name) + '</b><small>' + escape(record.place || '') + '</small></td>' +
    '<td class="wide">' + kind(record) + '</td><td class="wide">' + date(record.created || record.updated) + '</td>' +
    '<td><span class="pill ' + tone + '">' + label + '</span><small>' + record.filled + ' of ' + record.total + ' answered' + (record.review ? ' · ' + record.review + ' to check' : '') + '</small></td>' +
    '<td class="go">' + icon('chevron-right') + '</td></tr>' }
  return '<section class="customers"><a class="back" href="#home">' + icon('chevron-left') + 'Home</a>' +
    '<div class="page-head"><div><h1>Customers</h1><p class="muted">One record per customer: conversation, photos, checklist and handover.</p></div>' + ctx.action('new-customer', 'New site visit', 'plus', 'primary') + '</div>' +
    (cache.length ? '<div class="panel table-wrap"><table class="records"><thead><tr><th>Customer</th><th class="wide">Type</th><th class="wide">Date</th><th>Status</th><th></th></tr></thead><tbody>' + cache.map(row).join('') + '</tbody></table></div>'
      : '<div class="panel empty-state">' + icon('users') + '<b>No customers yet</b><p class="muted">Start a site visit, or let a homeowner do a self check-in. It appears here.</p></div>') + '</section>'
}

/** The frame of one record: the way back, whose record it is, and its sections. */
export function recordBar(ctx, tabs) {
  const { icon, escape } = ctx
  const state = ctx.state()
  if (ctx.embedded) return ''
  const view = ctx.view()
  const demo = isDemo(state)
  return (demo ? '<div class="demo-banner">' + icon('info') + '<span><b>Demo.</b> Sample data, not saved to your customers.</span>' + ctx.action('exit-demo', 'Exit demo', 'x', 'outline') + '</div>' : '') +
    '<div class="record-bar"><a class="back" href="' + (demo ? '#home' : '#customers') + '">' + icon('chevron-left') + (demo ? 'Home' : 'Customers') + '</a>' +
    '<div class="record-who"><b>' + escape(state.name) + '</b><small>' + escape(state.place || '') + (demo ? '' : ' · ' + (state.mode === 'customer' ? 'Self check-in' : 'Site visit')) + '</small></div></div>' +
    '<nav class="record-tabs" aria-label="Record">' + tabs.map(([id, label]) => '<a href="#' + id + '" class="' + (view === id ? 'active' : '') + '"' + (view === id ? ' aria-current="page"' : '') + '>' + label + '</a>').join('') +
    '<button type="button" data-action="transcript">Conversation</button></nav>'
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
      ctx.action('open-record', 'Continue as ' + ctx.escape(open.name), 'rotate-ccw', 'primary', 'data-id="' + ctx.escape(open.id) + '"') + ctx.action('customer-new', 'Start a new one', 'plus', 'outline') + '</div>'), true
    return ctx.modal('Self check-in', form('customer-new-form', 'customer', 'A few questions and five photos, so your installer comes prepared. You can pause any time.', 'Start')), true
  }
  if (kind === 'demo') {
    return ctx.modal('Demo', '<p class="muted">Real Reonic conversations with our photo picks, run through the whole pipeline. Nothing here is saved to your customers.</p><div class="dialog-actions demo-list">' +
      [['1', 'Heat pump and PV'], ['2', 'PV, battery and heat pump'], ['3', 'Oil heating to heat pump']].map(([number, label]) => ctx.action('load-case', 'Visit ' + number + ' · ' + label, 'play', 'outline', 'data-id="' + number + '"')).join('') +
      ctx.action('reset-demo', 'Short sample visit', 'play', 'outline') + '</div>'), true
  }
  if (kind === 'open-record') {
    const record = cache.find(item => item.id === (button.dataset.id || button.closest('[data-id]')?.dataset.id))
    if (!record) return true
    ctx.setState(record.state)
    ctx.save()
    ctx.closeDialog()
    const state = record.state
    ctx.navigate(record.mode === 'customer' && !state.customer?.finished ? 'customer' : !record.done && !state.segments.length && !state.photos.length ? 'guide' : 'visit')
    return true
  }
  if (kind === 'go-customers') { ctx.navigate('customers'); return true }
  if (kind === 'exit-demo') { ctx.setState(ctx.blank(false)); ctx.save(); ctx.navigate('home'); return true }
  return false
}

/** Creates the visit from either start form. Returns true when the form was one of ours. */
export function homeSubmit(formElement, data, ctx) {
  if (formElement.id !== 'customer-new-form') return false
  const mode = data.get('mode') === 'customer' ? 'customer' : 'consultant'
  ctx.setState({ ...ctx.blank(false), name: String(data.get('name')).trim() || 'New customer', place: String(data.get('place')).trim() || 'Address pending', named: true, mode, created: Date.now() })
  ctx.save()
  ctx.closeDialog()
  ctx.navigate(mode === 'customer' ? 'customer' : 'guide')
  return true
}
