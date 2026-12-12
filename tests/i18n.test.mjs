import { test } from 'node:test'
import assert from 'node:assert/strict'
import AdmZip from 'adm-zip'
import { DICTIONARY, FIELD_TITLES_DE, OPTIONS_DE, SECTIONS_DE, fieldTitle, getLanguage, onLanguageChange, optionLabel, sectionLabel, setLanguage, t } from '../public/i18n.mjs'
import { flattenChecklist } from '../public/visit.mjs'

const placeholders = text => [...String(text).matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()

test('every English key has a German twin of the same kind, and no German key is extra', () => {
  const en = Object.keys(DICTIONARY.en).sort()
  const de = Object.keys(DICTIONARY.de).sort()
  assert.deepEqual(en.filter(key => !de.includes(key)), [], 'missing in German')
  assert.deepEqual(de.filter(key => !en.includes(key)), [], 'only in German')
  for (const key of en) {
    assert.equal(typeof DICTIONARY.de[key], typeof DICTIONARY.en[key], key)
    if (typeof DICTIONARY.en[key] === 'string') assert.deepEqual(placeholders(DICTIONARY.de[key]), placeholders(DICTIONARY.en[key]), 'placeholders of ' + key)
    else for (const n of [0, 1, 2, 5]) assert.ok(DICTIONARY.de[key]({ n }).length > 0, key)
  }
})

test('no German entry is left in English, and no text uses an em dash', () => {
  const same = Object.keys(DICTIONARY.en).filter(key => typeof DICTIONARY.en[key] === 'string' && DICTIONARY.en[key] === DICTIONARY.de[key] && /[a-z]{4,}/i.test(DICTIONARY.en[key]))
  // Words that are the same in both languages.
  assert.deepEqual(same.filter(key => !['demo.title', 'account.demo', 'rec.live', 'customers.colStatus'].includes(key)), [])
  for (const lang of ['en', 'de']) for (const [key, value] of Object.entries(DICTIONARY[lang])) {
    const text = typeof value === 'function' ? value({ n: 2 }) : value
    assert.ok(!text.includes('\u2014'), lang + ' ' + key + ' has an em dash')
  }
})

test('t() fills placeholders, handles plurals and falls back to English, then to the key', () => {
  assert.equal(t('customers.answered', { filled: 3, total: 55 }, 'de'), '3 von 55 beantwortet')
  assert.equal(t('g.lines', { n: 1 }, 'en'), '1 line. The checklist is filling in.')
  assert.equal(t('g.lines', { n: 4 }, 'de'), '4 Zeilen. Die Checkliste füllt sich.')
  assert.equal(t('no.such.key'), 'no.such.key')
})

test('one language state: setLanguage switches, notifies and can be followed by other modules', () => {
  const heard = []
  const stop = onLanguageChange(lang => heard.push(lang))
  setLanguage('de')
  assert.equal(getLanguage(), 'de')
  assert.equal(t('nav.customers'), 'Kunden')
  setLanguage('de')
  setLanguage('fr')
  stop()
  setLanguage('de')
  setLanguage('en')
  assert.deepEqual(heard, ['de', 'en'])
  assert.equal(getLanguage(), 'en')
})

test('every field, section and option of the example checklist has a German title; filed values stay English', () => {
  const zip = new AdmZip(new URL('../2026_12_11_munich_csse_Hackathon/data_reonic_.zip', import.meta.url).pathname)
  const checklist = JSON.parse(zip.readAsText(zip.getEntries().find(entry => entry.entryName.endsWith('checklist.example.en.json'))))
  const fields = flattenChecklist(checklist)
  assert.ok(fields.length >= 55)
  const untitled = fields.filter(field => !FIELD_TITLES_DE[field.id])
  assert.deepEqual(untitled.map(field => field.title), [])
  for (const field of fields) {
    assert.notEqual(fieldTitle(field, 'de'), '')
    assert.equal(fieldTitle(field, 'en'), field.title)
    for (const part of field.parts || []) if (part.text) assert.ok(OPTIONS_DE[part.text] || /^\d|kWp| m$/.test(part.text), 'option ' + part.text)
    assert.ok(SECTIONS_DE[field.section], 'section ' + field.section)
    assert.ok(SECTIONS_DE[field.block], 'block ' + field.block)
  }
  assert.equal(optionLabel('Hot water storage tank', 'de'), 'Warmwasserspeicher')
  assert.equal(optionLabel('Hot water storage tank', 'en'), 'Hot water storage tank')
  assert.equal(sectionLabel('Step 1 - Grid operator registration · PV system', 'de'), 'Schritt 1: Anmeldung beim Netzbetreiber · PV-Anlage')
  // The words the product owner checks.
  const all = [FIELD_TITLES_DE, OPTIONS_DE, SECTIONS_DE].flatMap(Object.values).join(' ')
  for (const word of ['Wärmepumpe', 'Zählerschrank', 'Dachziegel', 'Wechselrichter', 'Netzbetreiber', 'Hausanschluss']) assert.ok(all.includes(word), word)
})

test('cross-check notes and evidence labels are shown in German; unknown notes fall back to the original', async () => {
  const { noteText, labelText } = await import('../public/i18n.mjs')
  const note = 'Earlier answer “As soon as possible” (Homeowner · 1:10) is superseded: corrected later in the conversation. Sources disagree: “Hot water storage tank” (Heating system) vs. “Instantaneous water heater” (Speaker 2 (homeowner) · 4:10).'
  const de = noteText(note, 'de')
  assert.match(de, /^Frühere Antwort „So bald wie möglich“ \(Eigentümer · 1:10\) ist überholt: später im Gespräch korrigiert\./)
  assert.match(de, /Die Quellen widersprechen sich: „Warmwasserspeicher“ \(Heizung\) gegen „Durchlauferhitzer“ \(Person 2 \(Eigentümer\) · 4:10\)\./)
  assert.equal(noteText(note, 'en'), note)
  assert.equal(noteText('Something new.', 'de'), 'Something new.')
  assert.equal(labelText('Meter cabinet · rule: screw-in fuses, meters on a wooden board', 'de'), 'Zählerschrank · Regel: Schraubsicherungen, Zähler auf Holzbrett')
  const { factDe } = await import('../public/photo-review.mjs')
  assert.equal(factDe('Hot water storage tank'), 'Warmwasserspeicher')
  assert.equal(factDe('48312.7'), '48.312,7')
})
