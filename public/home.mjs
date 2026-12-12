// Home, the customer list, and the frame around one customer's record.
//
// Home asks one thing: who are you? The consultant starts a guided site visit, the homeowner a self
// check-in. Records never show on Home: everything that belongs to one customer (conversation, photos,
// checklist, handover) lives inside that customer's record, reached from Customers in the navigation.
import { downloadCustomer, listCustomers, uploadCustomer } from './customer-sync.mjs'
import { readPreviousRecords } from './online-workspace.mjs'

let records = []
let listError = ''
let listRequest = 0
const saves = new Map()
const versions = new Map()
export const hasPendingCustomerSave = () => saves.size > 0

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
  if (ctx.embedded) return
  const request = ++listRequest
  try {
    const latest = await listCustomers()
    if (request !== listRequest) return
    records = latest
    listError = ''
  } catch (error) {
    if (request !== listRequest) return
    listError = error.message
  }
  if (ctx.view() === 'customers') ctx.render()
}

/** Serialize saves per customer and keep request IDs stable while retrying. */
export function saveRecord(ctx) {
  const state = ctx.state()
  if (!state || isDemo(state) || ctx.embedded || !state.named) return Promise.resolve(true)
  const review = ctx.fresh()
  const { filled, total } = answered(review)
  const record = {
    id: state.id, name: state.name, place: addressOf(state), mode: state.mode || 'consultant',
    done: Boolean(state.done), created: state.created || Date.now(), updated: Date.now(),
    total, filled, photos: photoCount(state), review: toCheckItems(review).length, state: structuredClone(state),
  }
  let pending = saves.get(record.id)
  if (pending) {
    pending.next = record
    pending.promise ||= flushCustomer(record.id, pending, ctx)
    return pending.promise
  }
  pending = { next: record, flight: null }
  saves.set(record.id, pending)
  pending.promise = flushCustomer(record.id, pending, ctx)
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
    if (ctx.view() === 'customers') refreshRecords(ctx)
    return true
  } catch (error) {
    pending.promise = null
    ctx.notify(error.status === 409
      ? 'This customer changed on another device. Reopen it from Customers to load the latest version.'
      : 'Changes are unsaved. ' + error.message + ' Keep this tab open and retry with Save changes.')
    if (error.status === 409) saves.delete(id)
    if ([400, 413, 422].includes(error.status)) {
      pending.next ||= pending.flight
      pending.flight = null
    }
    ctx.render()
    return false
  }
}

export function retryCustomerSaves(ctx) {
  return [...saves].map(([id, pending]) => {
    pending.promise ||= flushCustomer(id, pending, ctx)
    return pending.promise
  })
}

const date = time => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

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
  const row = record => '<tr data-action="open-record" data-id="' + escape(record.id) + '" tabindex="0">' +
    '<td class="who"><b>' + escape(record.name) + '</b><small>' + escape(addressOf(record)) + '</small></td>' +
    '<td class="wide">' + (record.mode === 'customer' ? 'Self check-in' : 'Site visit') + '</td>' +
    '<td class="wide">' + (record.created || record.updated_at ? date(record.created || record.updated_at) : '—') + '</td>' +
    '<td><span class="pill ' + (record.done ? 'green">Done' : 'amber">In progress') + '</span><small>' +
    (Number(record.filled) || 0) + ' of ' + (Number(record.total) || 0) + ' answered' +
    (Number(record.review) ? ' · ' + Number(record.review) + ' to check' : '') + '</small></td>' +
    '<td class="go">' + icon('chevron-right') + '</td></tr>'
  return '<section class="customers"><div class="page-head"><div><h1>Customers</h1><p class="muted">Public demo. Use fictional customer data only.</p>' +
    ctx.action('sync-local-customers', 'Upload earlier test records', 'upload', 'outline') + '</div></div>' +
    (listError ? '<p role="alert">' + escape(listError) + '</p>' : '') +
    (records.length ? '<div class="panel table-wrap"><table class="records"><thead><tr><th>Customer</th><th class="wide">Type</th><th class="wide">Date</th><th>Status</th><th></th></tr></thead><tbody>' + records.map(row).join('') + '</tbody></table></div>'
      : !listError ? '<div class="panel empty-state">' + icon('users') + '<b>No customers yet</b><p class="muted">Start a visit from Home. It appears here.</p><a class="btn outline" href="#home">' + icon('house') + '<span>Go to Home</span></a></div>' : '') + '</section>'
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
  if (kind === 'retry-customer-save') {
    await Promise.all(retryCustomerSaves(ctx))
    ctx.render()
    return true
  }
  if (kind === 'sync-local-customers') {
    ctx.modal('Upload existing test records?', '<p>These records, including their photos and recordings, will be visible in the public demo. Continue only if they contain fictional data.</p>' +
      ctx.action('confirm-sync-local-customers', 'Upload fictional records', 'upload', 'primary'))
    return true
  }
  if (kind === 'confirm-sync-local-customers') {
    try {
      const old = await readPreviousRecords('reonic-site-visit', 'visit')
      const previous = old.filter(record => record.state?.named && !isDemo(record.state) && record.id === record.state.id)
      for (const { sync, ...record } of previous) {
        if (records.some(remote => remote.id === record.id)) continue
        try {
          await uploadCustomer({ ...record, sync: { version: 0, pending: crypto.randomUUID() } })
        } catch (error) {
          if (error.status !== 409) throw error
        }
      }
      ctx.closeDialog()
      ctx.notify(previous.length ? 'Earlier records checked for upload.' : 'No earlier customer records were found.')
      await refreshRecords(ctx)
    } catch (error) { ctx.notify(error.message) }
    return true
  }
  if (kind === 'new-customer') return ctx.modal('New site visit', form('customer-new-form', 'consultant', 'Use fictional customer details. Records in this demo are public.', 'Continue')), true
  if (kind === 'resume-checkin') { ctx.closeDialog(); ctx.navigate('customer'); return true }
  if (kind === 'customer-start' || kind === 'customer-new') {
    const current = ctx.state()
    if (kind === 'customer-start' && current.named && current.mode === 'customer' && !current.customer?.finished) {
      ctx.modal('Welcome back', '<div class="dialog-actions demo-list">' +
        ctx.action('resume-checkin', 'Continue as ' + ctx.escape(current.name), 'rotate-ccw', 'primary') +
        ctx.action('customer-new', 'Start a new one', 'plus', 'outline') + '</div>')
      return true
    }
    const [questions, photos] = ctx.checkInSize()
    return ctx.modal('Self check-in', form('customer-new-form', 'customer', questions + ' short questions and ' + photos + ' photos, so your installer comes prepared. Use fictional data in this public demo.', 'Start')), true
  }
  if (kind === 'demo') {
    return ctx.modal('Demo', '<p class="muted">Real Reonic conversations with our photo picks, run through the whole pipeline. Nothing here is saved to your customers.</p><div class="dialog-actions demo-list">' +
      [['1', 'Heat pump and PV'], ['2', 'PV, battery and heat pump'], ['3', 'Oil heating to heat pump']].map(([number, label]) => ctx.action('load-case', 'Visit ' + number + ' · ' + label, 'play', 'outline', 'data-id="' + number + '"')).join('') +
      ctx.action('reset-demo', 'Short sample visit', 'play', 'outline') + '</div>'), true
  }
  // A customer in the list always opens their record. An unfinished visit offers "Continue" there.
  if (kind === 'open-record') {
    const id = button.dataset.id || button.closest('[data-id]')?.dataset.id
    if (!id) return true
    if (saves.size) { ctx.notify('Finish saving your changes before opening another customer.'); return true }
    try {
      const record = await downloadCustomer(id)
      versions.set(id, record.sync.version)
      ctx.setState(record.state)
      ctx.closeDialog()
      ctx.navigate('visit')
    } catch (error) { ctx.notify(error.message) }
    return true
  }
  if (kind === 'exit-demo') { ctx.setState(ctx.blank(false)); ctx.save(); ctx.navigate('home'); return true }
  return false
}

/** Creates the visit from either start form. Returns true when the form was one of ours. */
export async function homeSubmit(formElement, data, ctx) {
  if (formElement.id !== 'customer-new-form') return false
  if (saves.size) { ctx.notify('Finish saving your changes before starting another customer.'); return true }
  const submit = formElement.querySelector('button')
  submit.disabled = true
  const mode = data.get('mode') === 'customer' ? 'customer' : 'consultant'
  ctx.setState({ ...ctx.blank(false), name: String(data.get('name')).trim() || 'New customer', place: String(data.get('place')).trim(), named: true, mode, created: Date.now() })
  await ctx.save()
  ctx.closeDialog()
  ctx.navigate(mode === 'customer' ? 'customer' : 'guide')
  return true
}
