// The consultant's on-site list after a homeowner check-in: which points are open, why, tiered by cost if missed,
// and the ready message in English and German. No browser needed.
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import AdmZip from 'adm-zip'
import { flattenChecklist, review } from '../public/visit.mjs'
import { agenda } from '../public/customer-agenda.mjs'
import { checkFor, mailtoLink, noticeMessage, onSiteNotice, tiered, TIERS, validEmail } from '../public/onsite-notice.mjs'

const zip = new AdmZip(await readFile(new URL('../2026_12_11_munich_csse_Hackathon/data_reonic_.zip', import.meta.url)))
const checklist = JSON.parse(zip.readAsText(zip.getEntries().find(entry => entry.entryName.endsWith('checklist.example.en.json'))))
const list = agenda(review(flattenChecklist(checklist), {}))
const byTitle = pattern => list.find(item => pattern.test(item.title))

test('every question and photo the homeowner is asked has a tier and a plain check for the consultant', () => {
  for (const item of list) {
    const found = checkFor(item.title)
    assert.ok(found, 'no on-site check for ' + item.title)
    assert.ok(TIERS.includes(found[1]))
    for (const text of found.slice(2)) assert.doesNotMatch(text, /—/)
  }
})

test('open points: why each is open, highest cost first, and a conclusion from four points on', () => {
  const cabinet = byTitle(/^Photos of the meter cabinet/), roof = byTitle(/^Photos of the roof/), meter = byTitle(/^Meter location/), when = byTitle(/^When should the project/), size = byTitle(/^Desired system size/)
  const customer = {
    answered: list.filter(item => ![cabinet, roof, meter, when, size].includes(item)).map(item => item.id),
    skipped: [cabinet.id, roof.id, meter.id, when.id, size.id],
    why: { [meter.id]: 'unclear', [when.id]: 'unknown' }, photoNotes: { [cabinet.id]: 'rejected' },
  }
  const notice = onSiteNotice(list, customer)
  assert.equal(notice.count, 5)
  assert.equal(notice.conclude, true)
  assert.deepEqual(notice.items.map(item => item.tier), ['high', 'high', 'high', 'medium', 'low'])
  const of = item => notice.items.find(entry => entry.id === item.id)
  assert.equal(of(cabinet).reason, 'rejected')
  assert.equal(of(roof).reason, 'missing')
  assert.equal(of(meter).reason, 'unclear')
  assert.equal(of(size).reason, 'unknown')
  assert.equal(of(cabinet).kind, 'photo')
  // Three open points: no conclusion yet. Nothing open: an empty list.
  assert.equal(onSiteNotice(list, { ...customer, answered: [...customer.answered, when.id, size.id] }).conclude, false)
  assert.equal(onSiteNotice(list, { answered: list.map(item => item.id) }).count, 0)
})

test('the ready message in English: plain words, grouped by tier, every open point with the reason and the check', () => {
  const cabinet = byTitle(/^Photos of the meter cabinet/), when = byTitle(/^When should the project/)
  const notice = onSiteNotice(list, { answered: list.filter(item => ![cabinet, when].includes(item)).map(item => item.id), photoNotes: { [cabinet.id]: 'rejected' } })
  const { subject, body } = noticeMessage(notice, { language: 'en', name: 'Huber', answered: list.length - 2, total: list.length })
  assert.equal(subject, 'Check-in Huber: 2 points to check on site')
  assert.match(body, /^Hello,\n\nthe online check-in for Huber is done\. \d+ of \d+ items are answered\. These 2 points are still open/)
  assert.match(body, /Costly if missed:\n- Meter cabinet \(photo not usable\): Check space and condition/)
  assert.match(body, /Good to know:\n- Timeline \(homeowner did not know\): Ask when the work should happen\./)
  assert.ok(body.indexOf('Costly if missed') < body.indexOf('Good to know'))
  assert.doesNotMatch(body, /Affects the plan/)
  assert.doesNotMatch(body + subject, /—/)
})

test('the ready message in German, and the tier titles for the screens', () => {
  const roof = byTitle(/^Photos of the roof/), annual = list.find(item => /consumption/i.test(item.title)) || byTitle(/^Desired system size/)
  const notice = onSiteNotice(list, { answered: list.filter(item => ![roof, annual].includes(item)).map(item => item.id), why: { [annual.id]: 'unclear' } })
  const { subject, body } = noticeMessage(notice, { language: 'de', name: 'Weber', answered: list.length - 2, total: list.length })
  assert.equal(subject, 'Selbstauskunft Weber: 2 Punkte vor Ort prüfen')
  assert.match(body, /^Hallo,\n\ndie Online-Selbstauskunft von Weber ist fertig\./)
  assert.match(body, /Teuer, wenn es fehlt:\n- Dach \(Foto fehlt\): Dachflächen, Zustand und Verschattung prüfen\./)
  assert.match(body, /Wichtig für die Planung:\n- .+ \(Antwort unklar, offen gelassen\)/)
  assert.deepEqual(tiered(notice, 'de').map(group => group.title), ['Teuer, wenn es fehlt', 'Wichtig für die Planung'])
  assert.deepEqual(tiered(notice, 'en').map(group => group.title), ['Costly if missed', 'Affects the plan'])
  assert.equal(noticeMessage(onSiteNotice(list, { answered: list.map(item => item.id) }), { language: 'de', name: 'Weber' }).subject, 'Selbstauskunft Weber: 0 Punkte vor Ort prüfen')
})

test('the email link is prefilled, line breaks survive, and an invalid address is left out', () => {
  const message = { subject: 'Check-in Huber: 1 point', body: 'Hello,\n\nline two & more' }
  const link = mailtoLink('anna@installer.de', message)
  assert.ok(link.startsWith('mailto:anna@installer.de?subject='))
  assert.equal(decodeURIComponent(link.split('&body=')[1]), 'Hello,\r\n\r\nline two & more')
  assert.equal(decodeURIComponent(link.split('?subject=')[1].split('&body=')[0]), 'Check-in Huber: 1 point')
  assert.ok(mailtoLink('not an address', message).startsWith('mailto:?subject='))
  assert.ok(mailtoLink('a@b.de?cc=evil@x.y', message).startsWith('mailto:?subject='))
  assert.equal(validEmail(' anna@installer.de '), true)
  assert.equal(validEmail('anna@installer'), false)
})
