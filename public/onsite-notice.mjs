// What the consultant has to check on site after a homeowner's self check-in, and the ready message that tells them.
// Pure functions in English and German, shared by the homeowner's sent screen (customer.mjs), the consultant's
// Customers list (home.mjs) and the record overview. Tested in tests/onsite-notice.test.mjs.
//
// Each open item gets a tier by what it costs when it is missed at the visit. The tiers are a planning rule of thumb
// for solar and heat pump visits, not a price: "high" means a second trip, a wrong part or a permit problem,
// "medium" changes the plan or the size, "low" is good to know.

export const TIERS = ['high', 'medium', 'low']
const WORDS = {
  en: {
    tier: { high: 'Costly if missed', medium: 'Affects the plan', low: 'Good to know' },
    reason: { unknown: 'homeowner did not know', unclear: 'answer unclear, left open', missing: 'photo missing', rejected: 'photo not usable', unsure: 'photo needs your check' },
    subject: (name, n) => 'Check-in ' + name + ': ' + n + (n === 1 ? ' point' : ' points') + ' to check on site',
    hello: 'Hello,',
    intro: (name, answered, total, n) => 'the online check-in for ' + name + ' is done. ' + answered + ' of ' + total + ' items are answered. ' +
      (n === 1 ? 'This point is still open and needs a check on site:' : 'These ' + n + ' points are still open and need a check on site:'),
    none: (name, answered, total) => 'the online check-in for ' + name + ' is done. ' + answered + ' of ' + total + ' items are answered. Nothing is open.',
    foot: 'Prepared by the check-in app. The answers and photos are in the app.',
  },
  de: {
    tier: { high: 'Teuer, wenn es fehlt', medium: 'Wichtig für die Planung', low: 'Gut zu wissen' },
    reason: { unknown: 'Eigentümer wusste es nicht', unclear: 'Antwort unklar, offen gelassen', missing: 'Foto fehlt', rejected: 'Foto nicht verwendbar', unsure: 'Foto bitte prüfen' },
    subject: (name, n) => 'Selbstauskunft ' + name + ': ' + n + (n === 1 ? ' Punkt' : ' Punkte') + ' vor Ort prüfen',
    hello: 'Hallo,',
    intro: (name, answered, total, n) => 'die Online-Selbstauskunft von ' + name + ' ist fertig. ' + answered + ' von ' + total + ' Punkten sind beantwortet. ' +
      (n === 1 ? 'Dieser Punkt ist noch offen und muss vor Ort geprüft werden:' : 'Diese ' + n + ' Punkte sind noch offen und müssen vor Ort geprüft werden:'),
    none: (name, answered, total) => 'die Online-Selbstauskunft von ' + name + ' ist fertig. ' + answered + ' von ' + total + ' Punkten sind beantwortet. Nichts ist offen.',
    foot: 'Erstellt von der Selbstauskunfts-App. Antworten und Fotos sind in der App.',
  },
}
const lang = value => value === 'de' ? 'de' : 'en'

// [checklist title, tier, name EN, name DE, what to check EN, what to check DE]
const CHECKS = [
  [/^Photos of the meter cabinet/i, 'high', 'Meter cabinet', 'Zählerschrank', 'Check space and condition, and whether it has to be replaced.', 'Platz und Zustand prüfen, und ob er erneuert werden muss.'],
  [/^Photo of meter 1\.8\.0/i, 'high', 'Electricity meter', 'Stromzähler', 'Read the meter number and the reading on site.', 'Zählernummer und Zählerstand vor Ort ablesen.'],
  [/^Meter location/i, 'high', 'Where the meter is', 'Ort des Stromzählers', 'Find the meter and plan the cable route.', 'Zähler finden und den Kabelweg planen.'],
  [/^Photos of the roof surfaces/i, 'high', 'Roof', 'Dach', 'Check the roof surfaces, their condition and shading.', 'Dachflächen, Zustand und Verschattung prüfen.'],
  [/^Is the building listed/i, 'high', 'Listed building', 'Denkmalschutz', 'Clarify heritage protection, a permit may be needed.', 'Denkmalschutz klären, eventuell ist eine Genehmigung nötig.'],
  [/^Ownership/i, 'high', 'Ownership', 'Eigentum', 'Confirm who owns the house and who signs.', 'Klären, wem das Haus gehört und wer unterschreibt.'],
  [/^How far is the heat pump/i, 'high', 'Heat pump to neighbour', 'Wärmepumpe bis Nachbar', 'Measure the distance to the neighbour (noise rules).', 'Abstand zum Nachbarn messen (Lärmschutz).'],
  [/^Heat pump location outdoors/i, 'high', 'Heat pump spot outside', 'Platz für die Wärmepumpe', 'Choose and photograph the outdoor spot.', 'Außenplatz festlegen und fotografieren.'],
  [/^Existing PV/i, 'medium', 'Existing solar system', 'Vorhandene Solaranlage', 'Check for existing panels or a balcony kit.', 'Vorhandene Module oder Balkonkraftwerk prüfen.'],
  [/^Property type|^What type of property/i, 'medium', 'Type of building', 'Gebäudeart', 'Note the type of building.', 'Gebäudeart notieren.'],
  [/^Annual (electricity )?consumption/i, 'medium', 'Yearly electricity use', 'Jahresstromverbrauch', 'Read it from the last electricity bill.', 'Von der letzten Stromrechnung ablesen.'],
  [/^Desired system size/i, 'medium', 'System size', 'Anlagengröße', 'Agree the system size together.', 'Anlagengröße gemeinsam festlegen.'],
  [/^How is hot water supplied/i, 'medium', 'Hot water', 'Warmwasser', 'See how hot water is made today.', 'Ansehen, wie heute Warmwasser bereitet wird.'],
  [/^Photos of the current heating system/i, 'medium', 'Heating system', 'Heizung', 'Photograph the boiler and its type plate.', 'Heizkessel und Typenschild fotografieren.'],
  [/^Is there a solar thermal/i, 'medium', 'Solar thermal', 'Solarthermie', 'Check the roof for solar thermal panels.', 'Dach auf Solarthermie prüfen.'],
  [/^Tile type/i, 'medium', 'Roof tiles', 'Dachziegel', 'Identify the tile type for the mounting system.', 'Ziegelart für das Montagesystem bestimmen.'],
  [/^Year of construction|^Build(ing)? year/i, 'low', 'Year built', 'Baujahr', 'Ask for the rough year the house was built.', 'Ungefähres Baujahr erfragen.'],
  [/smart energy management/i, 'low', 'Smart energy management', 'Energiemanagement', 'Ask whether they want it.', 'Fragen, ob es gewünscht ist.'],
  [/^When should the project/i, 'low', 'Timeline', 'Zeitplan', 'Ask when the work should happen.', 'Fragen, wann gebaut werden soll.'],
  [/^Competing offer/i, 'low', 'Other offers', 'Andere Angebote', 'Ask whether they have another offer.', 'Fragen, ob ein anderes Angebot vorliegt.'],
  [/^Other customer wishes/i, 'low', 'Other wishes', 'Weitere Wünsche', 'Ask about a battery, a wallbox or other wishes.', 'Nach Speicher, Wallbox oder anderen Wünschen fragen.'],
]
export const checkFor = title => CHECKS.find(([pattern]) => pattern.test(String(title || '')))

/**
 * The open points of a finished check-in: { count, conclude, items: [{ id, kind, tier, reason, name: {en, de}, check: {en, de} }] },
 * highest cost first. items: the check-in agenda (kind, id, title, and ask / words for a fallback name).
 * customer: { answered, skipped, why: { [id]: 'unknown' | 'unclear' }, photoNotes: { [id]: 'rejected' | 'unsure' } }.
 * conclude: four or more points are open, so the homeowner is told the consultant checks them on site.
 */
export function onSiteNotice(items = [], customer = {}) {
  const answered = new Set(customer.answered || [])
  const why = customer.why || {}, photoNotes = customer.photoNotes || {}
  const list = items.filter(item => item && item.id && !answered.has(item.id)).map(item => {
    const found = checkFor(item.title)
    const fallback = String(item.ask || item.title || item.id).replace(/\?$/, '')
    const reason = item.kind === 'photo' ? (['rejected', 'unsure'].includes(photoNotes[item.id]) ? photoNotes[item.id] : 'missing') : why[item.id] === 'unclear' ? 'unclear' : 'unknown'
    return { id: item.id, kind: item.kind === 'photo' ? 'photo' : 'question', tier: found?.[1] || 'medium', reason,
      name: { en: found?.[2] || fallback, de: found?.[3] || fallback },
      check: { en: found?.[4] || 'Ask on site.', de: found?.[5] || 'Vor Ort erfragen.' } }
  }).sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier))
  return { count: list.length, conclude: list.length >= 4, items: list }
}

/** The open points grouped by tier, in one language: [{ tier, title, items: [{ name, reason, check }] }], empty tiers left out. */
export function tiered(notice, language = 'en') {
  const L = WORDS[lang(language)], code = lang(language)
  return TIERS.map(tier => ({ tier, title: L.tier[tier], items: (notice?.items || []).filter(item => item.tier === tier)
    .map(item => ({ name: item.name?.[code] || item.name?.en || '', reason: L.reason[item.reason] || '', check: item.check?.[code] || item.check?.en || '' })) }))
    .filter(group => group.items.length)
}

/** The ready message for the consultant, in plain words: { subject, body }. */
export function noticeMessage(notice, { language = 'en', name = '', answered = 0, total = 0 } = {}) {
  const L = WORDS[lang(language)]
  const who = String(name || '').trim() || (lang(language) === 'de' ? 'den Kunden' : 'the customer')
  const count = notice?.count || 0
  const lines = [L.hello, '', count ? L.intro(who, answered, total, count) : L.none(who, answered, total)]
  for (const group of tiered(notice, language)) {
    lines.push('', group.title + ':')
    for (const item of group.items) lines.push('- ' + item.name + ' (' + item.reason + '): ' + item.check)
  }
  lines.push('', L.foot)
  return { subject: L.subject(who, count), body: lines.join('\n') }
}

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/
export const validEmail = value => EMAIL.test(String(value || '').trim())

/** A mailto: link with the message filled in. Nothing is sent: the homeowner's own mail app opens with it. */
export function mailtoLink(address, { subject = '', body = '' } = {}) {
  const to = validEmail(address) ? encodeURIComponent(String(address).trim()).replace(/%40/g, '@') : ''
  return 'mailto:' + to + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(String(body).replace(/\r?\n/g, '\r\n'))
}
