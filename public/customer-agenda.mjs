// The homeowner's agenda: which checklist items a homeowner is asked, in which order, and in which words
// (English and German). Pure data and functions, shared by the browser (customer.mjs) and the server, which
// builds the live call's agenda itself from item ids so a client cannot put its own text into the model's rules.

const EXPERT = /photo quality|14a|control box|merg|apply for|cabinet|meter change|scaffold|passage|fuse|date of birth|meter number|both meter|module|details of|pitch|more information|anything else noticeable/i
// The photos a homeowner can take safely, in a sensible order, each in words they understand.
const PHOTO_PLAN = [
  [/^Photos of the roof surfaces/i, 'your roof, taken from the garden or the street so the whole roof side is visible',
    'ein Foto von Ihrem Dach, vom Garten oder von der Straße aus, so dass die ganze Dachseite zu sehen ist'],
  [/^Photos of the meter cabinet/i, 'your meter cabinet. Open the door if it opens by hand, and please do not touch anything inside',
    'ein Foto von Ihrem Zählerschrank. Öffnen Sie die Tür, wenn sie sich von Hand öffnen lässt, und fassen Sie bitte nichts darin an'],
  [/^Photo of meter 1\.8\.0/i, 'your electricity meter, close up, so the numbers on the display and the meter number are readable',
    'ein Foto von Ihrem Stromzähler, aus der Nähe, so dass die Zahlen im Display und die Zählernummer lesbar sind'],
  [/^Photos of the current heating system/i, 'your heating system, the boiler, from the front', 'ein Foto von Ihrer Heizung (dem Heizkessel), von vorne'],
  [/^Heat pump location outdoors/i, 'the place outside where a heat pump could stand, with some of the surroundings',
    'ein Foto von dem Platz draußen, an dem eine Wärmepumpe stehen könnte, mit etwas Umgebung'],
]
const options = item => (item.parts || []).map(part => part.text ?? part.title ?? '').filter(Boolean)
export const language = value => value === 'de' ? 'de' : 'en'

// A consultant's checklist wording, turned towards the person answering: [pattern, English, German, help EN, help DE].
// The help line is what the assistant says when someone does not understand: simple words and an everyday example.
const PLAIN = [
  [/^Desired system size/i, 'Roughly how big should the solar system be', 'Wie groß soll die Solaranlage ungefähr werden',
    'This is the size of the solar system, in kilowatt peak (kWp). A typical family home has somewhere between 5 and 10.',
    'Das ist die Größe der Solaranlage, in Kilowatt-Peak (kWp). Ein typisches Einfamilienhaus hat etwa 5 bis 10 kWp.'],
  [/^Competing offer/i, 'Have you already received an offer from another company', 'Haben Sie schon ein Angebot von einer anderen Firma bekommen',
    'I mean whether another company has already sent you a price offer for this.', 'Ich meine, ob Ihnen schon eine andere Firma ein Preisangebot dafür geschickt hat.'],
  [/^Other customer wishes/i, 'Is there anything else you would like us to plan for, for example a battery or a wallbox',
    'Gibt es noch etwas, das wir einplanen sollen, zum Beispiel einen Batteriespeicher oder eine Wallbox',
    'For example a battery to store solar power, a wallbox to charge an electric car, or anything else you have in mind.',
    'Zum Beispiel ein Batteriespeicher für den Solarstrom, eine Wallbox zum Laden eines E-Autos oder etwas anderes, das Sie sich wünschen.'],
  [/^Ownership/i, 'Do you own the house, and do you live in it yourself', 'Gehört Ihnen das Haus, und wohnen Sie selbst darin',
    'I mean whether the house belongs to you, and whether you live there yourself or rent it out.',
    'Ich meine, ob das Haus Ihnen gehört, und ob Sie selbst darin wohnen oder es vermieten.'],
  [/^Property type|^What type of property/i, 'What kind of building is it', 'Was für ein Gebäude ist es',
    'For example a detached family house, a semi-detached house or an apartment.', 'Zum Beispiel ein Einfamilienhaus, eine Doppelhaushälfte oder eine Wohnung.'],
  [/^Annual (electricity )?consumption/i, 'Roughly how much electricity do you use per year, in kWh', 'Wie viel Strom verbrauchen Sie ungefähr im Jahr, in kWh',
    'It is on your yearly electricity bill, in kilowatt hours. A family of four often uses about 4000.', 'Das steht auf Ihrer Jahresabrechnung, in Kilowattstunden. Eine vierköpfige Familie braucht oft etwa 4000.'],
  [/^Tile type/i, 'Do you know what kind of roof tiles you have', 'Wissen Sie, welche Dachziegel Sie haben',
    'The type of roof tiles, for example flat tiles or curved pantiles. If you are not sure, the roof photo later is enough.',
    'Die Art der Dachziegel, zum Beispiel flache Ziegel oder gewellte Pfannen. Wenn Sie es nicht wissen, reicht später das Foto vom Dach.'],
  [/^How is hot water supplied/i, 'How do you get your hot water today', 'Wie bekommen Sie heute Ihr warmes Wasser',
    'For example a hot water tank, often in the basement, or a small device that heats the water only when you turn on the tap.',
    'Zum Beispiel ein Warmwasserspeicher (oft im Keller) oder ein Durchlauferhitzer, der das Wasser erst beim Aufdrehen erwärmt.'],
  [/^Year of construction|^Build(ing)? year/i, 'Do you know roughly when the house was built', 'Wissen Sie ungefähr, wann das Haus gebaut wurde',
    'Just the rough year or decade the house was built, for example the 1980s.', 'Nur ungefähr das Baujahr oder Jahrzehnt, zum Beispiel die 1980er.'],
  [/^Is there a solar thermal/i, 'Do you have solar thermal panels on the roof, the kind that heat water', 'Haben Sie Solarthermie auf dem Dach, also Kollektoren, die Wasser erwärmen',
    'These are panels on the roof that heat water, not panels that make electricity.', 'Das sind Kollektoren auf dem Dach, die Wasser erwärmen, keine Module, die Strom erzeugen.'],
  [/^How far is the heat pump/i, 'Roughly how far is it from where a heat pump could stand outside to the nearest neighbouring building',
    'Wie weit ist es ungefähr von dem Platz draußen, an dem eine Wärmepumpe stehen könnte, bis zum nächsten Nachbargebäude',
    'A heat pump stands outside, a bit like an air conditioner. Roughly how many metres is it from there to the next neighbour\'s house?',
    'Eine Wärmepumpe steht draußen, ähnlich wie ein Klimagerät. Wie viele Meter sind es ungefähr von dort bis zum nächsten Nachbarhaus?'],
  [/^Existing PV/i, 'Do you already have solar panels, including a small balcony kit', 'Haben Sie schon eine Solaranlage, auch ein kleines Balkonkraftwerk',
    'Any solar panels that make electricity, including a small plug-in kit on the balcony.', 'Jede Solaranlage, die Strom erzeugt, auch ein kleines Balkonkraftwerk zum Einstecken.'],
  [/^Meter location/i, 'Where in the house is your electricity meter', 'Wo im Haus ist Ihr Stromzähler',
    'The meter is the device that counts your electricity, often in the basement, the hallway or a cabinet. For example: in the basement next to the stairs.',
    'Der Zähler ist das Gerät, das Ihren Strom zählt, oft im Keller, im Flur oder in einem Schrank. Zum Beispiel: im Keller neben der Treppe.'],
  [/smart energy management/i, 'Would you like the system to manage your energy automatically, for example charge a car when the sun shines',
    'Möchten Sie, dass die Anlage Ihren Strom automatisch steuert, zum Beispiel das Auto lädt, wenn die Sonne scheint',
    'This means the system decides by itself when to use the solar power, for example to charge a car or run the heat pump while the sun shines.',
    'Das heißt, die Anlage entscheidet selbst, wann der Solarstrom genutzt wird, zum Beispiel zum Laden des Autos oder für die Wärmepumpe, wenn die Sonne scheint.'],
  [/^Is the building listed/i, 'Is your house a listed building, under heritage protection', 'Steht Ihr Haus unter Denkmalschutz',
    'Some old houses are protected as monuments, so changes to them need a permit.', 'Manche alten Häuser stehen unter Denkmalschutz, dann brauchen Änderungen eine Genehmigung.'],
  [/^When should the project/i, 'When would you like the work to be done', 'Wann soll die Anlage ungefähr installiert werden',
    'Just roughly when you would like the installation to happen.', 'Nur ungefähr, wann die Installation stattfinden soll.'],
]
// German wording of the checklist's options. The filed value is always the English option text.
export const OPTION_DE = {
  'Yes': 'Ja', 'No': 'Nein', '< 5 kWp': 'unter 5 kWp', 'As much as possible': 'So viel wie möglich', 'As soon as possible': 'So bald wie möglich',
  'In 2-3 months': 'In 2-3 Monaten', 'In 4-6 months': 'In 4-6 Monaten', 'In 6-12 months': 'In 6-12 Monaten',
  'Owner and primary residence': 'Eigentümer und selbst bewohnt', 'Owner only': 'Eigentümer, aber nicht selbst bewohnt', 'Not the owner': 'Nicht Eigentümer',
  'Beaver tail': 'Biberschwanz', 'Flat tile': 'Flachziegel', 'Pantile': 'Hohlpfanne', 'Frankfurt pan tile': 'Frankfurter Pfanne', 'Other': 'Etwas anderes',
  'Hot water storage tank': 'Warmwasserspeicher', 'Instantaneous water heater': 'Durchlauferhitzer',
  'Detached (> 50 m)': 'Frei stehend (über 50 m)', '< 5 m': 'unter 5 m',
  'Single-family house': 'Einfamilienhaus', 'Multi-family house': 'Mehrfamilienhaus', 'Semi-detached house': 'Doppelhaushälfte', 'Apartment': 'Wohnung', 'Barn': 'Scheune',
}
const plain = title => PLAIN.find(([pattern]) => pattern.test(title))
export const toYou = (title, lang = 'en') => plain(title)?.[lang === 'de' ? 2 : 1] || title.replace(/^Does the customer want/i, 'Would you like').replace(/the customer's|customer's/gi, 'your').replace(/the customer/gi, 'you').replace(/^Is the building/i, 'Is your building')

/** What the homeowner is asked, in order: questions first, then a handful of photos. Twin questions once. */
export function agenda(result, lang = 'en') {
  lang = language(lang)
  const seen = new Set()
  const once = item => !seen.has(item.title) && seen.add(item.title)
  const questions = result.items.filter(item => ['Radio', 'Checkbox', 'Freetext'].includes(item.type) && !EXPERT.test(item.title) && once(item))
  const photos = PHOTO_PLAN.map(([pattern, en, de]) => { const item = result.items.find(entry => entry.type === 'Image' && pattern.test(entry.title)); return item && { ...item, words: lang === 'de' ? de : en } }).filter(Boolean)
  return [...questions.map(item => {
    const list = options(item)
    const ask = toYou(item.title, lang)
    return { kind: 'question', id: item.id, title: item.title, type: item.type, options: list, labels: list.map(option => lang === 'de' ? OPTION_DE[option] || option : option),
      ask: /\?$/.test(ask) ? ask : ask + '?', help: plain(item.title)?.[lang === 'de' ? 4 : 3] || '' }
  }), ...photos.map(item => ({ kind: 'photo', id: item.id, title: item.title, words: item.words, options: [], labels: [] }))]
}

/**
 * The split between the homeowner's check-in and the consultant, from the real agenda and checklist:
 * { questions, photos } the homeowner is asked, and { consultant, total } checklist fields (signatures excluded)
 * the check-in does not cover, so the consultant covers them.
 */
export function checkInShare(result) {
  const list = agenda(result)
  const titles = new Set(list.map(item => item.title))
  const fields = result.items.filter(item => item.type !== 'Signature')
  const covered = fields.filter(item => titles.has(item.title)).length
  return { questions: list.filter(item => item.kind === 'question').length, photos: list.filter(item => item.kind === 'photo').length, consultant: fields.length - covered, total: fields.length }
}
