// Start screen. One list of customers, two ways to start (the consultant on site, or the customer
// alone on their phone), and the demo kept apart from real visits.
// Records live in the same browser database as the open visit, under "record:<visit id>".

let cache = []

const isDemo = state => Boolean(state?.sample || state?.caseId)

export async function refreshRecords(ctx) {
  const db = ctx.db()
  if (!db) return
  const before = cache.map(record => record.id + record.updated).join()
  cache = await new Promise(resolve => {
    const read = db.transaction('visit').objectStore('visit').getAll(IDBKeyRange.bound('record:', 'record:￿'))
    read.onsuccess = () => resolve((read.result || []).sort((a, b) => b.updated - a.updated))
    read.onerror = () => resolve(cache)
  })
  if (cache.map(record => record.id + record.updated).join() !== before && ctx.view() === 'home') ctx.render()
}

/** Keep the open visit in the customer list. Demo visits and untouched blanks are not records. */
export function saveRecord(ctx) {
  const state = ctx.state()
  const db = ctx.db()
  if (!db || !state || isDemo(state) || ctx.embedded || !state.named) return
  // Counted from the visit as it is now, not from the page that happens to be on screen.
  const items = ctx.fresh().items.filter(item => item.type !== 'Signature')
  const record = {
    id: state.id, name: state.name, place: state.place, mode: state.mode || 'consultant', done: Boolean(state.done), updated: Date.now(),
    total: items.length, filled: items.filter(item => item.status === 'filled').length,
    review: items.filter(item => item.status === 'conflict' || item.status === 'needs human').length, state,
  }
  db.transaction('visit', 'readwrite').objectStore('visit').put(record, 'record:' + state.id)
  cache = [record, ...cache.filter(other => other.id !== record.id)]
}

const when = time => {
  const minutes = Math.round((Date.now() - time) / 60000)
  return minutes < 1 ? 'just now' : minutes < 60 ? minutes + ' min ago' : minutes < 1440 ? Math.round(minutes / 60) + ' h ago' : new Date(time).toLocaleDateString()
}

export function homePage(ctx) {
  const { icon, escape } = ctx
  const row = record => '<li><button type="button" class="record" data-action="open-record" data-id="' + escape(record.id) + '">' +
    '<span class="record-main"><b>' + escape(record.name) + '</b><small>' + escape(record.place || '') + '</small></span>' +
    '<span class="record-side"><span class="pill ' + (record.mode === 'customer' ? 'blue' : 'neutral') + '">' + (record.mode === 'customer' ? 'Customer self-check' : 'On-site visit') + '</span>' +
    '<small>' + record.filled + ' of ' + record.total + ' answered' + (record.review ? ' · ' + record.review + ' to check' : '') + ' · ' + when(record.updated) + '</small></span>' +
    icon('chevron-right') + '</button></li>'
  return '<section class="home"><h1>Customers</h1><p class="muted">Start a visit yourself, or let the customer prepare it on their own phone.</p>' +
    '<div class="home-actions">' +
    '<button type="button" class="home-start primary" data-action="new-customer">' + icon('user-plus') + '<span><b>New customer visit</b><small>You are on site: talk, take photos, review the checklist.</small></span></button>' +
    '<button type="button" class="home-start" data-action="customer-start">' + icon('smartphone') + '<span><b>Customer does it themselves</b><small>A guided conversation and photos on their phone. You get the checklist.</small></span></button>' +
    '</div>' +
    '<section class="panel records"><div class="card-head"><div><h2>Records</h2><p>Every visit and self-check, newest first.</p></div></div>' +
    (cache.length ? '<ul>' + cache.map(row).join('') + '</ul>' : '<p class="empty">No customers yet. Start with one of the two buttons.</p>') + '</section>' +
    '<div class="home-foot">' + ctx.action('demo', 'See a demo with sample data', 'play', 'outline') +
    '<span class="muted">Team tools: <a href="#evaluation">Evaluation</a> · <a href="/survey">Spatial survey</a></span></div></section>'
}

/** A thin guide under the visit header: what is done, what is next, and the way out. */
export function stepsStrip(ctx) {
  const state = ctx.state()
  const result = ctx.result()
  const { icon } = ctx
  const items = result.items.filter(item => item.type !== 'Signature')
  const slots = result.items.filter(item => item.type === 'Image')
  const talked = state.segments.length > 0
  const review = items.filter(item => item.status === 'conflict' || item.status === 'needs human').length
  const step = (number, done, title, detail, href) => '<a class="step ' + (done ? 'done' : '') + '" href="' + href + '"><i>' + (done ? icon('check') : number) + '</i><span><b>' + title + '</b><small>' + detail + '</small></span></a>'
  const banner = isDemo(state) ? '<div class="demo-banner">' + icon('info') + '<span><b>Demo visit.</b> Sample data, nothing is saved to your customers.</span>' + ctx.action('exit-demo', 'Exit demo', 'x', 'outline') + '</div>' : ''
  return banner + '<nav class="steps" aria-label="Visit steps">' +
    step(1, talked, 'Conversation', talked ? state.segments.length + ' lines captured' : 'Record it, or upload a recording', '#visit') +
    step(2, state.photos.length > 0, 'Photos', state.photos.length ? slots.filter(item => item.values.length).length + ' of ' + slots.length + ' photo slots filled' : 'Take the photos the planner needs', '#photos') +
    step(3, talked && !review, 'Review', talked || state.photos.length ? items.filter(item => item.status === 'filled').length + ' answered' + (review ? ' · ' + review + ' need you' : '') : 'Check what the copilot filled in', '#checklist') +
    (isDemo(state) || ctx.embedded ? '' : ctx.action('finish-visit', state.done ? 'Saved' : 'Finish and save', 'check', 'primary steps-finish')) + '</nav>'
}

const form = (id, mode, intro, button) => '<form id="' + id + '"><input type="hidden" name="mode" value="' + mode + '"><p class="muted">' + intro + '</p>' +
  '<label class="field">Customer name<input name="name" placeholder="e.g. Weber" required></label>' +
  '<label class="field">Address<input name="place" placeholder="Street, number, town"></label>' +
  '<div class="dialog-actions"><button class="btn primary">' + button + '</button></div></form>'

/** Handles the start-screen buttons. Returns true when the click was one of ours. */
export async function homeAction(kind, button, ctx) {
  if (kind === 'new-customer') return ctx.modal('New customer visit', form('customer-new-form', 'consultant', 'You talk to the customer and take the photos. The checklist fills itself.', 'Start visit')), true
  if (kind === 'customer-start') return ctx.modal('Customer self-check', form('customer-new-form', 'customer', 'Hand over this phone, or open this page on the customer’s phone. The assistant asks the questions and guides the photos.', 'Start')), true
  if (kind === 'demo') {
    return ctx.modal('Demo', '<p class="muted">Real Reonic conversations with our photo picks, run through the whole pipeline. Nothing here is saved to your customers.</p><div class="dialog-actions demo-list">' +
      [['1', 'Heat pump and PV'], ['2', 'PV, battery and heat pump'], ['3', 'Oil heating to heat pump']].map(([number, label]) => ctx.action('load-case', 'Visit ' + number + ' · ' + label, 'play', 'outline', 'data-id="' + number + '"')).join('') +
      ctx.action('reset-demo', 'Short sample visit', 'play', 'outline') + '</div>'), true
  }
  if (kind === 'open-record') {
    const record = cache.find(item => item.id === button.dataset.id)
    if (!record) return true
    ctx.setState(record.state)
    ctx.save()
    ctx.navigate(record.mode === 'customer' && !record.state.customer?.finished ? 'customer' : 'visit')
    return true
  }
  if (kind === 'exit-demo') { ctx.setState(ctx.blank(false)); ctx.save(); ctx.navigate('home'); return true }
  if (kind === 'finish-visit') {
    const state = ctx.state()
    state.done = true
    ctx.save()
    ctx.notify('Saved to Customers.')
    ctx.navigate('home')
    return true
  }
  return false
}

/** Creates the visit from either start form. Returns true when the form was one of ours. */
export function homeSubmit(formElement, data, ctx) {
  if (formElement.id !== 'customer-new-form') return false
  const mode = data.get('mode') === 'customer' ? 'customer' : 'consultant'
  ctx.setState({ ...ctx.blank(false), name: String(data.get('name')).trim() || 'New customer', place: String(data.get('place')).trim() || 'Address pending', named: true, mode })
  ctx.save()
  ctx.closeDialog()
  ctx.navigate(mode === 'customer' ? 'customer' : 'visit')
  return true
}
