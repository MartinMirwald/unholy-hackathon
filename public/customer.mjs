// Customer mode: the homeowner prepares the visit alone, on their own phone, in English or German.
// A short intro explains the three steps (talk, photos, send). Then an assistant walks through the checklist
// as a conversation: one question at a time, it explains when asked, accepts "I don't know" without inventing
// an answer, and then guides the photos.
// The conversation is stored as a transcript and every answer as a fact tied to the homeowner's own
// words, so the consultant gets the same checklist with status, evidence and confidence as on site.
//
// The agenda (what is still open, what comes next) is plain code. The model is only asked to understand
// one reply and to word the next sentence, through POST /api/customer-turn. Without a model key the
// local fallback below does both with simple rules. Whatever the model says, an answer is only filed when
// the homeowner's own words contain it (answer-check.mjs): "okay", "hm" or a counter-question are not answers.

import { realtimeVoice } from './realtime.mjs'
import { canonical, checkAnswer, classify, isYesNo, normalize, recentWords, repeatNote, replyCanAnswer } from './answer-check.mjs'

const EXPERT = /photo quality|14a|control box|merg|apply for|cabinet|meter change|scaffold|passage|fuse|date of birth|meter number|both meter|module|details of|pitch|more information|anything else noticeable/i
// The photos a homeowner can take safely, in a sensible order, each in words they understand.
const PHOTO_PLAN = [
  [/^Photos of the roof surfaces/i, 'your roof, taken from the garden or the street so the whole roof side is visible',
    'Ihr Dach, vom Garten oder von der Straße aus, so dass die ganze Dachseite zu sehen ist'],
  [/^Photos of the meter cabinet/i, 'your meter cabinet. Open the door if it opens by hand, and please do not touch anything inside',
    'Ihr Zählerschrank. Öffnen Sie die Tür, wenn sie sich von Hand öffnen lässt, und fassen Sie bitte nichts darin an'],
  [/^Photo of meter 1\.8\.0/i, 'your electricity meter, close up, so the numbers on the display and the meter number are readable',
    'Ihr Stromzähler, aus der Nähe, so dass die Zahlen im Display und die Zählernummer lesbar sind'],
  [/^Photos of the current heating system/i, 'your heating system, the boiler, from the front', 'Ihre Heizung, also den Heizkessel, von vorne'],
  [/^Heat pump location outdoors/i, 'the place outside where a heat pump could stand, with some of the surroundings',
    'den Platz draußen, an dem eine Wärmepumpe stehen könnte, mit etwas Umgebung'],
]
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase()
const options = item => (item.parts || []).map(part => part.text ?? part.title ?? '').filter(Boolean)
const language = value => value === 'de' ? 'de' : 'en'

// A consultant's checklist wording, turned towards the person answering: [pattern, English, German, help EN, help DE].
// The help line is what the assistant says when someone does not understand: simple words and an everyday example.
const PLAIN = [
  [/^Desired system size/i, 'Roughly how big should the solar system be', 'Wie groß soll die Solaranlage ungefähr werden',
    'This is the size of the solar system, in kilowatt peak (kWp). A typical family home has somewhere between 5 and 10.',
    'Das ist die Größe der Solaranlage, in Kilowatt-Peak (kWp). Ein typisches Einfamilienhaus hat etwa 5 bis 10.'],
  [/^Competing offer/i, 'Have you already received an offer from another company', 'Haben Sie schon ein Angebot von einer anderen Firma bekommen',
    'I mean whether another company has already sent you a price offer for this.', 'Ich meine, ob Ihnen schon eine andere Firma ein Preisangebot dafür geschickt hat.'],
  [/^Other customer wishes/i, 'Is there anything else you would like us to plan for, for example a battery or a wallbox',
    'Gibt es noch etwas, das wir einplanen sollen, zum Beispiel einen Batteriespeicher oder eine Wallbox',
    'For example a battery to store solar power, a wallbox to charge an electric car, or anything else you have in mind.',
    'Zum Beispiel ein Batteriespeicher für den Solarstrom, eine Wallbox zum Laden eines E-Autos, oder etwas anderes, das Sie sich wünschen.'],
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
    'Zum Beispiel ein Warmwasserspeicher, oft im Keller, oder ein Durchlauferhitzer, der das Wasser erst beim Aufdrehen erwärmt.'],
  [/^Year of construction|^Build(ing)? year/i, 'Do you know roughly when the house was built', 'Wissen Sie ungefähr, wann das Haus gebaut wurde',
    'Just the rough year or decade the house was built, for example the 1980s.', 'Nur ungefähr das Baujahr oder Jahrzehnt, zum Beispiel die 1980er.'],
  [/^Is there a solar thermal/i, 'Do you have solar thermal panels on the roof, the kind that heat water', 'Haben Sie Solarthermie auf dem Dach, also Kollektoren, die Wasser erwärmen',
    'These are panels on the roof that heat water, not panels that make electricity.', 'Das sind Kollektoren auf dem Dach, die Wasser erwärmen, keine Module, die Strom machen.'],
  [/^How far is the heat pump/i, 'Roughly how far is it from where a heat pump could stand outside to the nearest neighbouring building',
    'Wie weit ist es ungefähr von dem Platz draußen, an dem eine Wärmepumpe stehen könnte, bis zum nächsten Nachbargebäude',
    'A heat pump stands outside, a bit like an air conditioner. Roughly how many metres is it from there to the next neighbour\'s house?',
    'Eine Wärmepumpe steht draußen, ähnlich wie ein Klimagerät. Wie viele Meter sind es ungefähr von dort bis zum nächsten Nachbarhaus?'],
  [/^Existing PV/i, 'Do you already have solar panels, including a small balcony kit', 'Haben Sie schon eine Solaranlage, auch ein kleines Balkonkraftwerk',
    'Any solar panels that make electricity, including a small plug-in kit on the balcony.', 'Jede Solaranlage, die Strom macht, auch ein kleines Balkonkraftwerk zum Einstecken.'],
  [/^Meter location/i, 'Where in the house is your electricity meter', 'Wo im Haus ist Ihr Stromzähler',
    'The meter is the device that counts your electricity, often in the basement, the hallway or a cabinet. For example: in the basement next to the stairs.',
    'Der Zähler ist das Gerät, das Ihren Strom zählt, oft im Keller, im Flur oder in einem Schrank. Zum Beispiel: im Keller neben der Treppe.'],
  [/smart energy management/i, 'Would you like the system to manage your energy automatically, for example charge a car when the sun shines',
    'Möchten Sie, dass die Anlage Ihren Strom automatisch steuert, zum Beispiel das Auto lädt, wenn die Sonne scheint',
    'This means the system decides by itself when to use the solar power, for example to charge a car or run the heat pump while the sun shines.',
    'Das heißt, die Anlage entscheidet selbst, wann der Solarstrom genutzt wird, zum Beispiel zum Laden des Autos oder für die Wärmepumpe, wenn die Sonne scheint.'],
  [/^Is the building listed/i, 'Is your house a listed building, under heritage protection', 'Steht Ihr Haus unter Denkmalschutz',
    'Some old houses are protected as monuments, so changes to them need a permit.', 'Manche alten Häuser stehen unter Denkmalschutz, dann brauchen Änderungen eine Genehmigung.'],
  [/^When should the project/i, 'When would you like the work to be done', 'Wann soll die Arbeit ungefähr gemacht werden',
    'Just roughly when you would like the installation to happen.', 'Nur ungefähr, wann die Installation stattfinden soll.'],
]
// German wording of the checklist's options. The filed value is always the English option text.
const OPTION_DE = {
  'Yes': 'Ja', 'No': 'Nein', '< 5 kWp': 'unter 5 kWp', 'As much as possible': 'So viel wie möglich', 'As soon as possible': 'So bald wie möglich',
  'In 2-3 months': 'In 2-3 Monaten', 'In 4-6 months': 'In 4-6 Monaten', 'In 6-12 months': 'In 6-12 Monaten',
  'Owner and primary residence': 'Eigentümer und selbst bewohnt', 'Owner only': 'Eigentümer, aber nicht selbst bewohnt', 'Not the owner': 'Nicht Eigentümer',
  'Beaver tail': 'Biberschwanz', 'Flat tile': 'Flachziegel', 'Pantile': 'Hohlpfanne', 'Frankfurt pan tile': 'Frankfurter Pfanne', 'Other': 'Andere',
  'Hot water storage tank': 'Warmwasserspeicher', 'Instantaneous water heater': 'Durchlauferhitzer',
  'Detached (> 50 m)': 'Frei stehend (über 50 m)', '< 5 m': 'unter 5 m',
  'Single-family house': 'Einfamilienhaus', 'Multi-family house': 'Mehrfamilienhaus', 'Semi-detached house': 'Doppelhaushälfte', 'Apartment': 'Wohnung', 'Barn': 'Scheune',
}
// Everyday words that point at one option. A hint is never filed directly: it is read back first.
const SYNONYMS = {
  'As soon as possible': ['asap', 'as soon as', 'right away', 'immediately', 'sofort', 'so schnell', 'so bald', 'möglichst bald', 'schnellstmöglich'],
  'As much as possible': ['as much as', 'as big as', 'as large as', 'maximum', 'so viel wie', 'so groß wie', 'möglichst groß', 'möglichst viel', 'maximal'],
  'Hot water storage tank': ['tank', 'storage', 'speicher'],
  'Instantaneous water heater': ['instant', 'tankless', 'on demand', 'durchlauf'],
  'Single-family house': ['detached house', 'einfamilien', 'freistehend'],
  'Semi-detached house': ['semi', 'doppelhaus'],
  'Multi-family house': ['apartment building', 'mehrfamilien'],
  'Apartment': ['flat', 'eigentumswohnung'],
  'Detached (> 50 m)': ['no neighbours', 'no neighbors', 'keine nachbarn', 'alleinstehend', 'allein stehend'],
}
const plain = title => PLAIN.find(([pattern]) => pattern.test(title))
const toYou = (title, lang = 'en') => plain(title)?.[lang === 'de' ? 2 : 1] || title.replace(/^Does the customer want/i, 'Would you like').replace(/the customer's|customer's/gi, 'your').replace(/the customer/gi, 'you').replace(/^Is the building/i, 'Is your building')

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

// ---- Words of the homeowner screens, in English and German. ----
const quote = (lang, text) => lang === 'de' ? '„' + text + '“' : '“' + text + '”'
const UI = {
  en: {
    introTitle: 'Here is how it works', introLead: (q, p) => q + ' short questions and ' + p + ' photos, about ten minutes.',
    steps: [['message-circle', 'Talk with the assistant', 'A natural conversation. Ask it anything about the questions, by voice or by typing.'],
      ['camera', 'Share photos right here', 'The assistant checks each photo and tells you if one should be taken again.'],
      ['send', 'Review and send to your installer', 'You see your answers, then one tap sends everything.']],
    savedNote: 'Everything is saved as you go. You can pause any time.', begin: 'Let’s get started', languageLabel: 'Language',
    stepNames: ['Talk', 'Photos', 'Send'], progress: 'Progress', saved: 'Saved automatically', count: (d, n) => d + ' of ' + n + ' done',
    talk: 'Talk instead', endCall: 'End call', voiceOn: 'Voice on', voiceOff: 'Voice off', onCall: 'On a call. Just talk, I am listening.', connecting: 'Connecting the call…',
    heard: 'I heard', notRight: 'Not right? Just say it again.', dropped: 'The call dropped. Your answers are saved.', reconnect: 'Reconnect',
    takePhoto: 'Take photo', skip: 'Skip', placeholder: 'Type your answer', answerLabel: 'Your answer', speak: 'Speak your answer', send: 'Send',
    dontKnow: 'I don’t know', confirmYes: 'Yes, that’s right', confirmNo: 'No', sendInstaller: 'Send to my installer', review: 'Your answers', open: 'open, checked on site', photoAdded: 'photo added',
    sentTitle: 'Sent. Thank you!', sentText: open => 'Your installer has your answers and photos. ' + (open ? open + ' open point' + (open === 1 ? '' : 's') + ' will be checked on site.' : 'Nothing is open.'),
    installerView: 'Installer view: open the checklist', back: 'Pause and go back', paused: 'Paused. Your answers are saved, continue any time.', sentNote: 'Your answers are with your installer.',
    photoTaken: 'Photo taken', yourPhoto: 'Your photo', needMic: 'The call needs your microphone. Allow it in the browser and try again.', cannotListen: 'This browser cannot listen. Please type your answer.',
    tapScreen: 'Tap the screen once so the assistant can be heard.', droppedTyping: 'The call dropped. Your answers are saved. Tap Reconnect, or continue by typing.',
    // What the assistant says.
    hello: (name, q, p) => 'Hello' + (name ? ' ' + name : '') + '! I will help you prepare your installer’s visit. ' + q + ' short questions and ' + p + ' photos, about ten minutes. If you do not know something, just say so. ',
    allDone: 'That was everything. Thank you! Tap “Send to my installer” and your consultant has it all.',
    photoAsk: words => 'Now a photo, please: ' + words + '. Tap “Take photo” when you are ready.',
    explain: 'No problem. ', asking: 'I am asking: ', choices: list => ' The choices are: ' + list + '. Tap the one that fits best, or “I don’t know”.', ownWords: ' A short answer in your own words is fine.',
    unknown: 'That is fine, your consultant will check it on site. ',
    notCaught: 'I could not catch an answer, could you tell me again? ', tapChoice: ' You can tap one of the choices below.',
    offerSkip: ' If you are not sure, that is completely fine: tap “I don’t know” and your consultant checks it on site.',
    sideQuestion: 'Good question. Your consultant will answer that at the visit. ',
    confirm: label => 'Just to check: ' + label + '. Is that right?', corrected: 'Okay, thank you for correcting me. ',
    thanks: 'Thanks. ', noted: 'Thanks, noted. ', photoHint: 'Tap “Take photo” below, or “Skip” if you cannot take it right now.',
    photoFail: 'That file could not be opened. Please try again with the camera.', photoRetake: problem => 'Thank you. One thing: ' + problem + '. Could you take it once more? If it is not possible, tap “Skip”.',
    photoGood: 'Perfect, thank you. ', skipped: 'No problem, your consultant will take care of it. ',
  },
  de: {
    introTitle: 'So funktioniert es', introLead: (q, p) => q + ' kurze Fragen und ' + p + ' Fotos, etwa zehn Minuten.',
    steps: [['message-circle', 'Mit dem Assistenten sprechen', 'Ein ganz normales Gespräch. Fragen Sie alles zu den Fragen, per Sprache oder per Text.'],
      ['camera', 'Fotos direkt hier teilen', 'Der Assistent prüft jedes Foto und sagt Ihnen, wenn eines noch einmal nötig ist.'],
      ['send', 'Prüfen und an Ihren Installateur senden', 'Sie sehen Ihre Antworten, dann sendet ein Tipp alles ab.']],
    savedNote: 'Alles wird laufend gespeichert. Sie können jederzeit pausieren.', begin: 'Los geht’s', languageLabel: 'Sprache',
    stepNames: ['Gespräch', 'Fotos', 'Senden'], progress: 'Fortschritt', saved: 'Wird automatisch gespeichert', count: (d, n) => d + ' von ' + n + ' erledigt',
    talk: 'Lieber sprechen', endCall: 'Auflegen', voiceOn: 'Ton an', voiceOff: 'Ton aus', onCall: 'Im Gespräch. Sprechen Sie einfach, ich höre zu.', connecting: 'Verbindung wird aufgebaut…',
    heard: 'Ich habe verstanden', notRight: 'Nicht richtig? Sagen Sie es einfach noch einmal.', dropped: 'Die Verbindung ist abgebrochen. Ihre Antworten sind gespeichert.', reconnect: 'Neu verbinden',
    takePhoto: 'Foto aufnehmen', skip: 'Überspringen', placeholder: 'Ihre Antwort eingeben', answerLabel: 'Ihre Antwort', speak: 'Antwort sprechen', send: 'Senden',
    dontKnow: 'Ich weiß es nicht', confirmYes: 'Ja, stimmt', confirmNo: 'Nein', sendInstaller: 'An meinen Installateur senden', review: 'Ihre Antworten', open: 'offen, wird vor Ort geprüft', photoAdded: 'Foto hinzugefügt',
    sentTitle: 'Gesendet. Vielen Dank!', sentText: open => 'Ihr Installateur hat Ihre Antworten und Fotos. ' + (open ? (open === 1 ? 'Ein offener Punkt wird' : open + ' offene Punkte werden') + ' vor Ort geprüft.' : 'Nichts ist offen.'),
    installerView: 'Ansicht für den Installateur: Checkliste öffnen', back: 'Pausieren und zurück', paused: 'Pausiert. Ihre Antworten sind gespeichert, Sie können jederzeit weitermachen.', sentNote: 'Ihre Antworten sind bei Ihrem Installateur.',
    photoTaken: 'Foto aufgenommen', yourPhoto: 'Ihr Foto', needMic: 'Für das Gespräch braucht die App Ihr Mikrofon. Erlauben Sie es im Browser und versuchen Sie es noch einmal.', cannotListen: 'Dieser Browser kann nicht zuhören. Bitte tippen Sie Ihre Antwort.',
    tapScreen: 'Tippen Sie einmal auf den Bildschirm, damit Sie den Assistenten hören.', droppedTyping: 'Die Verbindung ist abgebrochen. Ihre Antworten sind gespeichert. Tippen Sie auf „Neu verbinden“ oder schreiben Sie weiter.',
    hello: (name, q, p) => 'Hallo' + (name ? ' ' + name : '') + '! Ich helfe Ihnen, den Besuch Ihres Installateurs vorzubereiten. ' + q + ' kurze Fragen und ' + p + ' Fotos, etwa zehn Minuten. Wenn Sie etwas nicht wissen, sagen Sie es einfach. ',
    allDone: 'Das war alles. Vielen Dank! Tippen Sie auf „An meinen Installateur senden“, dann hat Ihr Berater alles.',
    photoAsk: words => 'Jetzt bitte ein Foto: ' + words + '. Tippen Sie auf „Foto aufnehmen“, wenn Sie so weit sind.',
    explain: 'Kein Problem. ', asking: 'Ich frage: ', choices: list => ' Zur Auswahl stehen: ' + list + '. Tippen Sie auf das, was am besten passt, oder auf „Ich weiß es nicht“.', ownWords: ' Eine kurze Antwort in Ihren eigenen Worten reicht.',
    unknown: 'Kein Problem, Ihr Berater prüft das vor Ort. ',
    notCaught: 'Ich habe keine Antwort verstanden, können Sie es mir noch einmal sagen? ', tapChoice: ' Sie können auch unten eine Auswahl antippen.',
    offerSkip: ' Wenn Sie unsicher sind, ist das völlig in Ordnung: Tippen Sie auf „Ich weiß es nicht“, dann prüft Ihr Berater das vor Ort.',
    sideQuestion: 'Gute Frage. Das beantwortet Ihnen Ihr Berater beim Termin. ',
    confirm: label => 'Nur zur Sicherheit: ' + label + '. Stimmt das?', corrected: 'Gut, danke für die Korrektur. ',
    thanks: 'Danke. ', noted: 'Danke, notiert. ', photoHint: 'Tippen Sie unten auf „Foto aufnehmen“, oder auf „Überspringen“, wenn es gerade nicht geht.',
    photoFail: 'Die Datei ließ sich nicht öffnen. Bitte versuchen Sie es noch einmal mit der Kamera.', photoRetake: problem => 'Danke. Eine Sache: ' + problem + '. Können Sie es noch einmal aufnehmen? Wenn das nicht geht, tippen Sie auf „Überspringen“.',
    photoGood: 'Super, danke. ', skipped: 'Kein Problem, darum kümmert sich Ihr Berater. ',
  },
}
const words = lang => UI[language(lang)]

const fresh = (lang = 'en') => ({ messages: [], focus: null, answered: [], skipped: [], finished: false, voice: false, pendingPhoto: null, lang, started: false, repeats: {}, confirm: null })
const open = (state, list) => list.filter(item => !state.customer.answered.includes(item.id) && !state.customer.skipped.includes(item.id))

const ask = (item, lang = 'en') => {
  const L = words(lang)
  if (!item) return L.allDone
  if (item.kind === 'photo') return L.photoAsk(item.words || item.title)
  return item.ask || (toYou(item.title, lang).replace(/\?$/, '') + '?')
}
const labelsOf = item => item.labels?.length === item.options.length ? item.labels : item.options
const labelFor = (item, value) => labelsOf(item)[item.options.indexOf(value)] ?? value

// ---- Reading one typed (or browser-recognised) reply without a model. ----
const UNIT = { kwp: /\bkwp?\b|kilowatt/, month: /\bmonths?\b|\bmonat/, m: /\b\d+\s*m\b|\bmeters?\b|\bmetres?\b|\bmeter\b/ }
function range(option) {
  const unit = /kwp/i.test(option) ? 'kwp' : /month/i.test(option) ? 'month' : /\bm\b|\d\s*m\)?$/i.test(option) ? 'm' : null
  if (!unit) return null
  let match
  if ((match = option.match(/<\s*(\d+)/))) return { unit, min: -Infinity, max: +match[1], open: true }
  if ((match = option.match(/>\s*(\d+)/))) return { unit, min: +match[1], max: Infinity, open: true }
  if ((match = option.match(/(\d+)\s*-\s*(\d+)/))) return { unit, min: +match[1], max: +match[2] }
  return null
}
const inRange = (r, n) => r.open ? (r.max === Infinity ? n > r.min : n < r.max) : n >= r.min && n <= r.max
const has = (text, phrase) => (' ' + text + ' ').includes(' ' + phrase + ' ')
// Common words that say nothing about which option is meant.
const STOP = new Set(['über', 'unter', 'aber', 'nicht', 'oder', 'sehr', 'etwa', 'ungefähr', 'with', 'than', 'more', 'less', 'only', 'about', 'house', 'haus'])
const hintWords = text => normalize(text).split(' ').flatMap(word => /\d/.test(word) ? (/\d-\d/.test(word) ? [word] : []) : word.split('-')).filter(word => (word.length > 3 && !STOP.has(word)) || /\d-\d/.test(word))

/** Which options a reply names: { values, sure } where sure means named in full, otherwise read back first. */
export function matchOptions(focus, message) {
  const text = normalize(message)
  const labels = labelsOf(focus)
  const forms = focus.options.map((option, index) => [option, normalize(option), normalize(labels[index])])
  // An exact option (a tapped chip) wins, then an option named in full.
  const exact = forms.filter(([, en, local]) => text === en || text === local).map(([option]) => option)
  if (exact.length) return { values: exact, sure: true }
  const named = forms.filter(([, en, local]) => [en, local].some(form => form.length >= 6 && has(text, form))).map(([option]) => option)
  if (named.length) return { values: named, sure: true }
  // A distinctive word or everyday synonym of exactly one option, or a number with its unit inside one option's range.
  const hint = option => [...hintWords(option), ...hintWords(labelFor(focus, option)), ...(SYNONYMS[option] || []).map(normalize)]
  const all = focus.options.map(hint)
  const hinted = focus.options.filter((option, index) => all[index].some(word => (word.includes(' ') ? has(text, word) : (' ' + text).includes(' ' + word)) && all.filter(other => other.includes(word)).length === 1))
  const numbers = (text.match(/(?:^|\s)(\d+(?:\.\d+)?)(?=\s|$|[a-z])/g) || []).map(Number)
  const ranged = numbers.length === 1 ? focus.options.filter(option => { const r = range(option); return r && UNIT[r.unit].test(text) && inRange(r, numbers[0]) }) : []
  const values = [...new Set([...hinted, ...ranged])]
  return { values, sure: false }
}

/** Local stand-in for the model: understand one reply, then word the next sentence. Strict: unclear means ask again. */
export function localTurn({ focus, next, message, lang = 'en', confirm = null, repeats = 0 }) {
  lang = language(lang)
  const L = words(lang)
  const kind = classify(message)
  const again = () => repeats >= 1 ? L.offerSkip : ''
  const notCaught = () => ({ intent: 'clarify', values: [], say: L.notCaught + ask(focus, lang) + (focus.options.length ? (repeats === 0 ? L.choices(labelsOf(focus).join(', ')) : L.tapChoice) : '') + again() })
  const answer = values => ({ intent: 'answer', values, say: (focus.options.length ? L.thanks : L.noted) + ask(next, lang) })
  // A read-back is waiting: yes files it, no asks again, anything else is read as a new answer.
  if (confirm?.values?.length) {
    if (kind === 'affirm') return answer(confirm.values)
    if (kind === 'negate') return { intent: 'clarify', values: [], say: L.corrected + ask(focus, lang) }
  }
  if (kind === 'explain') return { intent: 'clarify', values: [], say: L.explain + (focus.help ? focus.help + ' ' : '') + L.asking + ask(focus, lang) + (focus.options.length ? L.choices(labelsOf(focus).join(', ')) : L.ownWords) }
  if (kind === 'unknown') return { intent: 'unknown', values: [], say: L.unknown + ask(next, lang) }
  if (kind === 'question') return { intent: 'smalltalk', values: [], say: L.sideQuestion + ask(focus, lang) }
  if (focus.options.length) {
    if (isYesNo(focus)) {
      const text = normalize(message)
      const yes = kind === 'affirm' || (kind === 'content' && /^(yes|yeah|yep|sure|of course|ja|jawohl|klar|genau|natürlich|gerne)\b/.test(text))
      const no = kind === 'negate' || (kind === 'content' && /^(no|nope|nah|nein|nee|nö|not really|nicht wirklich)\b/.test(text))
      const exact = matchOptions(focus, message)
      if (exact.sure && exact.values.length === 1) return answer(exact.values)
      if (yes !== no) return answer([yes ? 'Yes' : 'No'])
      return notCaught()
    }
    if (kind !== 'content') return notCaught()
    const { values, sure } = matchOptions(focus, message)
    if (!values.length || (focus.type === 'Radio' && values.length > 1)) return notCaught()
    if (sure) return answer(values)
    return { intent: 'confirm', values, say: L.confirm(values.map(value => quote(lang, labelFor(focus, value))).join(', ')) }
  }
  // A free answer: real words, or a plain "no" / "nothing" (that is informative here). "Okay" or "yes" alone is not.
  if (kind === 'content' || kind === 'negate') return answer([String(message).trim()])
  return notCaught()
}

function speak(ctx, text) {
  const state = ctx.state()
  if (!state.customer.voice || !('speechSynthesis' in window)) return
  const voice = new SpeechSynthesisUtterance(text.replace(/[“”„]/g, ''))
  voice.lang = state.customer.lang === 'de' ? 'de-DE' : 'en-US'
  // After the question is spoken the assistant listens, so it works like a call.
  voice.onend = () => { if (state.customer.voice && !state.customer.pendingPhoto && !state.customer.finished) listen(ctx) }
  speechSynthesis.cancel(); speechSynthesis.speak(voice)
}

function say(ctx, text, extra = {}) {
  const state = ctx.state()
  state.customer.messages.push({ from: 'copilot', text, ...extra })
  state.segments = [...state.segments, { timeSeconds: null, speaker: 'Copilot', text }]
  speak(ctx, text)
}

function advance(ctx) {
  const state = ctx.state()
  const next = open(state, agenda(ctx.result(), state.customer.lang))[0] || null
  state.customer.focus = next?.id || null
  state.customer.pendingPhoto = next?.kind === 'photo' ? next.id : null
  state.customer.confirm = null
  return next
}

function begin(ctx) {
  const state = ctx.state()
  if (!state.customer) state.customer = fresh()
  const customer = state.customer
  // Check-ins saved before the intro existed are already under way.
  if (customer.started === undefined) customer.started = customer.messages.length > 0
  customer.lang = language(customer.lang)
  customer.repeats = customer.repeats || {}
  state.mode = 'customer'
  state.extracted = state.extracted || { facts: [], speakers: [{ speaker: 'Homeowner', role: 'homeowner' }, { speaker: 'Copilot', role: 'consultant' }], promises: [], personCheck: -1, photoMentions: [] }
}

function start(ctx) {
  const state = ctx.state()
  const customer = state.customer
  customer.started = true
  if (customer.messages.length) return
  const list = agenda(ctx.result(), customer.lang)
  const first = advance(ctx)
  say(ctx, words(customer.lang).hello(state.name && state.name !== 'New customer' ? state.name : '', list.filter(item => item.kind === 'question').length, list.filter(item => item.kind === 'photo').length) + ask(first, customer.lang))
}

function file(state, item, values, segment, confidence = .85) {
  const customer = state.customer
  state.extracted = { ...state.extracted, facts: [...state.extracted.facts.filter(fact => fact.id !== item.id), { id: item.id, values, segment, confidence, basis: 'stated' }] }
  customer.skipped = customer.skipped.filter(id => id !== item.id)
  if (!customer.answered.includes(item.id)) customer.answered.push(item.id)
  delete customer.repeats[item.id]
  customer.confirm = null
}

async function reply(ctx, message) {
  const state = ctx.state()
  const customer = state.customer
  const lang = customer.lang
  const list = agenda(ctx.result(), lang)
  const focus = list.find(item => item.id === customer.focus)
  customer.messages.push({ from: 'you', text: message })
  state.segments = [...state.segments, { timeSeconds: null, speaker: 'Homeowner', text: message, reference: 'Customer self-check' }]
  const segment = state.segments.length - 1
  customer.messages.at(-1).segment = segment
  if (!focus || focus.kind === 'photo') { say(ctx, focus ? words(lang).photoHint : ask(null, lang)); ctx.save(); return ctx.render() }
  const next = open(state, list).filter(item => item.id !== focus.id)[0] || null
  const confirm = customer.confirm?.id === focus.id ? customer.confirm : null
  const repeats = customer.repeats[focus.id] || 0
  const local = localTurn({ focus, next, message, lang, confirm, repeats })
  let turn
  // A yes or no to a read-back is settled here; everything else may go to the model.
  if (confirm && ['affirm', 'negate'].includes(classify(message))) turn = local
  else {
    customer.thinking = true; ctx.render()
    try {
      turn = await ctx.request('/api/customer-turn', { focus, next, message, lang, repeats, history: customer.messages.slice(-7, -1).map(({ from, text }) => ({ from, text })), customer: state.name })
    } catch { turn = local }
    customer.thinking = false
  }
  const clean = list => focus.options.length ? canonical(focus, list || []) : (list || []).map(String).map(text => text.trim()).filter(Boolean)
  let values = clean(Array.isArray(turn.values) ? turn.values : [])
  // The safety net: whatever the model decided, an answer needs words of the homeowner that hold it.
  if (turn !== local && ['answer', 'confirm'].includes(turn.intent) && (!values.length || (focus.type === 'Radio' && values.length > 1) || !replyCanAnswer(focus, message, values))) turn = local
  if (turn === local) values = clean(local.values)
  if (turn.intent === 'answer' && values.length) {
    // The answer is filed as a fact that points at the homeowner's own sentence: that is the evidence.
    file(state, focus, values, confirm && classify(message) === 'affirm' ? confirm.segment : segment)
    advance(ctx)
  } else if (turn.intent === 'confirm' && values.length) {
    customer.confirm = { id: focus.id, values, segment }
  } else if (turn.intent === 'unknown') {
    customer.skipped.push(focus.id); delete customer.repeats[focus.id]; advance(ctx)
  } else {
    customer.confirm = null
    customer.repeats[focus.id] = repeats + 1
    if (turn !== local && repeats >= 1 && !/consultant|berater/i.test(String(turn.say))) turn = { ...turn, say: String(turn.say || '') + words(lang).offerSkip }
  }
  say(ctx, String(turn.say || ask(list.find(item => item.id === customer.focus), lang)))
  ctx.save(); ctx.render()
}

async function photo(ctx, file) {
  const state = ctx.state()
  const customer = state.customer
  const L = words(customer.lang)
  const slot = customer.pendingPhoto
  if (!slot || !file) return
  customer.thinking = true; ctx.render()
  const before = state.photos.length
  await ctx.addPhoto(file, '', slot, true)
  customer.thinking = false
  const image = ctx.state().photos.length > before ? ctx.state().photos[0] : null
  const reason = image?.review?.status === 'retake' ? ctx.photoReason(image) : null
  const problem = image && (image.review?.status === 'retake' ? ((customer.lang === 'de' && reason?.de) || reason?.en || (customer.lang === 'de' ? 'es ist schwer zu erkennen' : 'it is hard to read')) : null)
  customer.messages.push({ from: 'you', text: L.photoTaken, photo: image?.url })
  const live = call && customer.calling === 'live'
  if (!image) live ? tellCall('The photo file could not be opened. Ask them to try again with the camera.') : say(ctx, L.photoFail)
  else if (problem && !customer.retried) {
    customer.retried = true
    live ? tellCall('The photo arrived but has a problem: ' + (reason?.en || problem) + ' Ask them kindly to take it once more, or to say so if that is not possible.') : say(ctx, L.photoRetake(problem.replace(/\.$/, '')))
  } else {
    customer.retried = false; customer.answered.push(slot)
    const next = advance(ctx)
    live ? tellCall('The photo arrived and is fine. ' + (next ? 'Continue with the next item: ' + JSON.stringify(brief(next)) : 'Nothing is open any more: thank them, tell them to tap the send button on the screen, and call finish.')) : say(ctx, L.photoGood + ask(next, customer.lang))
  }
  ctx.save(); ctx.render()
}

// ---- The voice call: OpenAI's live voice model leads the conversation and files answers through tools. ----
// Every record_answer is checked against what the speech recognition actually heard from the homeowner.
let call
const brief = item => item && ({ item_id: item.id, kind: item.kind, title: item.title, ...(item.ask ? { question: item.ask } : {}), ...(item.options?.length ? { options: item.options } : {}),
  ...(item.labels?.length && item.labels.some((label, index) => label !== item.options[index]) ? { labels: item.labels } : {}), ...(item.words ? { how_to_ask: item.words } : {}) })
// A note from the app to the assistant, followed by its spoken reaction.
function tellCall(text) {
  call?.voice.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '[App, not the homeowner] ' + text }] } })
  call?.voice.send({ type: 'response.create' })
}

// Ended on purpose (hang up, pause, send, finish). Any other close is a dropped call that can be reconnected.
function endCall() {
  if (!call) return
  call.ended = true
  call.voice.close()
}

async function startCall(ctx) {
  const state = ctx.state()
  const customer = state.customer
  const L = words(customer.lang)
  if (call) return
  let stream
  // Echo cancellation matters most: the assistant speaks through the phone's loudspeaker.
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }) }
  catch { return ctx.notify(L.needMic) }
  window.speechSynthesis?.cancel(); customer.voice = false
  customer.calling = 'connecting'; customer.dropped = false; customer.heardLine = ''; ctx.render()
  const list = open(state, agenda(ctx.result(), customer.lang))
  const resumed = customer.answered.length + customer.skipped.length > 0 || Boolean(customer.calls)
  customer.calls = (customer.calls || 0) + 1
  // Only what the homeowner says during this call counts as evidence for this call's answers.
  call = { stream, since: state.segments.length, used: {}, waiting: [], partial: '', ended: false }
  call.voice = realtimeVoice({
    stream, language: customer.lang, visitId: state.id, speaks: true,
    extra: { mode: 'customer', customer: state.name, resumed, agenda: list.map(item => ({ id: item.id, kind: item.kind, title: item.title, type: item.type, options: item.options, labels: item.labels, question: item.ask, help: item.help, words: item.words })) },
    onEvent: event => callEvent(ctx, event),
    onClose: () => {
      const ended = call?.ended
      for (const waiter of call?.waiting || []) clearTimeout(waiter.timer)
      for (const track of stream.getTracks()) track.stop()
      call = null
      const current = ctx.state().customer
      if (current) {
        current.calling = null; current.heardLine = ''
        // A call that ends without the homeowner hanging up can be picked up again; nothing is lost.
        if (!ended && !current.finished && !current.callDone) { current.dropped = true; ctx.notify(words(current.lang).droppedTyping) }
      }
      ctx.save(); ctx.render()
    },
    onSpeakerBlocked: () => ctx.notify(L.tapScreen),
  })
  await call.voice.connect()
}

function heard(ctx, text) {
  const state = ctx.state()
  state.segments = [...state.segments, { timeSeconds: null, speaker: 'Homeowner', text, reference: 'Customer self-check' }]
  state.customer.messages.push({ from: 'you', text, segment: state.segments.length - 1, voice: true })
}

// The live "I heard" line: updated in place while the homeowner speaks, so a misheard word is visible at once.
function showHeard(ctx, text, final) {
  const customer = ctx.state().customer
  customer.heardLine = text
  const line = document.querySelector('.customer-heard')
  if (!line) return
  line.hidden = !text
  line.classList.toggle('interim', !final)
  const words = line.querySelector('.customer-heard-text')
  if (words) words.textContent = text
}

function callEvent(ctx, event) {
  const state = ctx.state()
  const customer = state.customer
  if (!customer || !call) return
  if (event.type === 'session.created') { customer.calling = 'live'; call.voice.send({ type: 'response.create' }); ctx.render() }
  else if (event.type === 'input_audio_buffer.speech_started') { call.partial = ''; showHeard(ctx, '…', false) }
  else if (event.type === 'conversation.item.input_audio_transcription.delta') { call.partial += String(event.delta || ''); showHeard(ctx, call.partial, false) }
  else if (event.type === 'conversation.item.input_audio_transcription.completed') {
    // Only final transcripts are kept and count as evidence.
    const text = String(event.transcript || '').trim()
    call.partial = ''
    if (text) { heard(ctx, text); customer.heardLine = text }
    else customer.heardLine = ''
    settleWaiting(ctx)
    ctx.save(); ctx.render()
  } else if (event.type === 'conversation.item.input_audio_transcription.failed') { call.partial = ''; customer.heardLine = ''; settleWaiting(ctx); ctx.render() }
  else if (event.type === 'response.output_audio_transcript.done') {
    const text = String(event.transcript || '').trim()
    if (text) { customer.messages.push({ from: 'copilot', text }); state.segments = [...state.segments, { timeSeconds: null, speaker: 'Copilot', text }]; ctx.save(); ctx.render() }
  } else if (event.type === 'response.function_call_arguments.done') tool(ctx, event)
  else if (event.type === 'error') console.warn('Live voice:', event.error?.message || event.error?.code || 'error')
}

function respond(ctx, event, output) {
  call?.voice.send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: event.call_id, output: JSON.stringify(output) } })
  call?.voice.send({ type: 'response.create' })
  ctx.save(); ctx.render()
}

// A record_answer can arrive before the transcript of the sentence it rests on. It then waits a moment for it.
const WAIT_MS = 4000
function settleWaiting(ctx) {
  if (!call) return
  const waiting = call.waiting
  call.waiting = []
  for (const waiter of waiting) { clearTimeout(waiter.timer); record(ctx, waiter.event, waiter.input, true) }
}

function record(ctx, event, input, waited = false) {
  const state = ctx.state()
  const customer = state.customer
  const list = agenda(ctx.result(), customer.lang)
  const item = list.find(entry => entry.id === input.item_id)
  if (!call || !item) return
  const pool = recentWords(customer.messages, { since: call.since, used: call.used, itemId: item.id })
  const pending = customer.confirm?.id === item.id ? { item_id: item.id, values: customer.confirm.values } : null
  const check = checkAnswer({ item, values: input.values ?? input.value, quote: input.quote, confidence: input.confidence, transcripts: pool.map(entry => entry.text), pending })
  if (!check.ok && ['not_heard', 'no_words'].includes(check.code) && !waited) {
    const waiter = { event, input }
    waiter.timer = setTimeout(() => { if (!call) return; call.waiting = call.waiting.filter(entry => entry !== waiter); record(ctx, event, input, true) }, WAIT_MS)
    call.waiting.push(waiter)
    return
  }
  if (check.ok) {
    const segment = pending && classify(input.quote) === 'affirm' ? customer.confirm.segment : pool[check.index].segment
    call.used[pool[check.index].segment] = item.id
    file(state, item, check.values, segment, String(input.confidence).toLowerCase() === 'high' || pending ? .9 : .8)
    return respond(ctx, event, { ok: true, filed: { item_id: item.id, values: check.values }, next: brief(advance(ctx)), open: open(state, list).length })
  }
  if (check.code === 'confirm') {
    customer.confirm = { id: item.id, values: check.values, segment: pool[check.index].segment }
    return respond(ctx, event, { ok: false, filed: false, item_id: item.id, error: check.error })
  }
  customer.repeats[item.id] = (customer.repeats[item.id] || 0) + 1
  respond(ctx, event, { ok: false, filed: false, item_id: item.id, error: check.error + repeatNote(customer.repeats[item.id]), ...(item.options.length ? { options: item.options } : {}) })
}

function tool(ctx, event) {
  const state = ctx.state()
  const customer = state.customer
  const list = agenda(ctx.result(), customer.lang)
  let input = {}
  try { input = JSON.parse(event.arguments || '{}') } catch {}
  const item = list.find(entry => entry.id === input.item_id)
  if (event.name === 'finish') { customer.callDone = true; setTimeout(() => endCall(), 9000); return respond(ctx, event, { ok: true }) }
  if (!item) return respond(ctx, event, { ok: false, error: 'Unknown item_id. Use an item_id from the agenda.', next: brief(open(state, list)[0] || null) })
  if (event.name === 'record_answer') {
    if (item.kind !== 'question') return respond(ctx, event, { ok: false, error: 'This item is a photo. Ask for the photo and call request_photo.' })
    return record(ctx, event, input)
  }
  if (event.name === 'request_photo') {
    customer.focus = item.id; customer.pendingPhoto = item.kind === 'photo' ? item.id : null
    return respond(ctx, event, item.kind === 'photo' ? { ok: true, note: 'The camera button is on the screen. Wait until the app tells you about the photo.' } : { ok: false, error: 'This item is a question, not a photo.' })
  }
  if (event.name === 'skip_item') {
    if (!customer.skipped.includes(item.id) && !customer.answered.includes(item.id)) customer.skipped.push(item.id)
    delete customer.repeats[item.id]
    return respond(ctx, event, { ok: true, next: brief(advance(ctx)), open: open(state, list).length })
  }
  respond(ctx, event, { ok: false, error: 'Unknown tool.' })
}

let recognition
function listen(ctx) {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
  const lang = ctx.state().customer.lang
  if (!Speech) return ctx.notify(words(lang).cannotListen)
  try { recognition?.abort() } catch {}
  recognition = new Speech()
  recognition.lang = lang === 'de' ? 'de-DE' : 'en-US'; recognition.interimResults = false; recognition.maxAlternatives = 1
  recognition.onresult = event => { const text = event.results[0]?.[0]?.transcript?.trim(); if (text) reply(ctx, text) }
  recognition.onerror = () => {}
  recognition.onend = () => { ctx.state().customer && (ctx.state().customer.listening = false); document.querySelector('.customer-mic')?.classList.remove('on') }
  ctx.state().customer.listening = true
  document.querySelector('.customer-mic')?.classList.add('on')
  recognition.start()
}

function introPage(ctx, L, list) {
  const { icon, escape } = ctx
  const state = ctx.state()
  const lang = state.customer.lang
  const choice = (code, label) => '<button type="button" class="btn ' + (lang === code ? 'primary' : 'outline') + '" data-action="customer-lang" data-lang="' + code + '" aria-pressed="' + (lang === code) + '" lang="' + code + '">' + label + '</button>'
  return '<section class="customer customer-intro" lang="' + lang + '"><header class="customer-head"><button type="button" class="btn outline customer-back" data-action="customer-back" aria-label="' + L.back + '">' + icon('chevron-left') + '</button>' +
    '<div><b>' + escape(state.name) + '</b><small>' + L.saved + '</small></div>' +
    '<div class="customer-lang" role="group" aria-label="' + L.languageLabel + '">' + choice('en', 'English') + choice('de', 'Deutsch') + '</div></header>' +
    '<div class="customer-intro-body"><h1>' + L.introTitle + '</h1><p class="muted">' + L.introLead(list.filter(item => item.kind === 'question').length, list.filter(item => item.kind === 'photo').length) + '</p>' +
    '<ol class="customer-howto">' + L.steps.map(([name, title, text], index) => '<li style="--i:' + index + '"><span class="customer-howto-mark">' + icon(name) + '</span><div><b>' + (index + 1) + '. ' + title + '</b><small>' + text + '</small></div></li>').join('') + '</ol>' +
    '<p class="customer-savednote" style="--i:3">' + icon('cloud-check') + '<span>' + L.savedNote + '</span></p></div>' +
    '<div class="customer-controls"><button type="button" class="btn primary customer-begin" data-action="customer-begin">' + L.begin + icon('arrow-right') + '</button></div></section>'
}

export function customerPage(ctx) {
  begin(ctx)
  const { icon, escape } = ctx
  const state = ctx.state()
  const customer = state.customer
  const lang = customer.lang
  const L = words(lang)
  const list = agenda(ctx.result(), lang)
  if (!customer.started) return introPage(ctx, L, list)
  const done = customer.answered.length + customer.skipped.length
  const bubble = message => '<div class="bubble ' + (message.from === 'you' ? 'you' : 'them') + '">' + (message.photo ? '<img src="' + escape(message.photo) + '" alt="' + L.yourPhoto + '">' : '') + '<p>' + escape(message.text) + '</p></div>'
  const focus = list.find(item => item.id === customer.focus)
  const chip = (value, label = value) => '<button type="button" class="btn outline" data-action="customer-chip" data-value="' + escape(value) + '">' + escape(label) + '</button>'
  const confirming = focus && customer.confirm?.id === focus.id
  const chips = focus?.kind === 'question' && (confirming || focus.options.length)
    ? '<div class="customer-chips">' + (confirming ? chip(L.confirmYes) + chip(L.confirmNo) : labelsOf(focus).map(label => chip(label)).join('')) + chip(L.dontKnow) + '</div>' : ''
  const phase = customer.finished || !focus ? 2 : focus.kind === 'photo' ? 1 : 0
  const stepper = '<ol class="customer-steps" aria-label="' + L.progress + '">' + L.stepNames.map((name, index) => '<li class="' + (index < phase ? 'done' : index === phase ? 'now' : '') + '"' + (index === phase ? ' aria-current="step"' : '') + '><i></i>' + name + '</li>').join('') + '</ol>'
  const shown = value => value.map(text => escape(text)).join(', ')
  const reviewList = '<details class="customer-review"><summary>' + L.review + '</summary><ul>' + list.map(item => {
    const fact = state.extracted.facts.find(entry => entry.id === item.id)
    const value = item.kind === 'photo' ? (customer.answered.includes(item.id) ? L.photoAdded : L.open) : fact ? shown(item.options.length ? fact.values.map(value => labelFor(item, value)) : fact.values) : L.open
    return '<li><span>' + escape(item.kind === 'photo' ? item.words.split(/[,.]/)[0] : item.ask) + '</span><b>' + value + '</b></li>'
  }).join('') + '</ul></details>'
  const dropped = customer.dropped && !customer.calling && ctx.realtime() ? '<div class="customer-dropped" role="status">' + icon('wifi-off') + '<span>' + L.dropped + '</span><button type="button" class="btn primary" data-action="customer-call">' + icon('phone') + L.reconnect + '</button></div>' : ''
  const heardLine = customer.calling === 'live' ? '<p class="customer-heard" aria-live="polite"' + (customer.heardLine ? '' : ' hidden') + '><span>' + L.heard + ': </span><q class="customer-heard-text">' + escape(customer.heardLine || '') + '</q><small>' + L.notRight + '</small></p>' : ''
  const controls = customer.finished
    ? '<div class="customer-done">' + icon('circle-check') + '<div><b>' + L.sentTitle + '</b><p>' + L.sentText(customer.skipped.length) + '</p></div></div>' + ctx.action('customer-open', L.installerView, 'list-checks', 'outline')
    : !focus ? reviewList + ctx.action('customer-finish', L.sendInstaller, 'send', 'primary customer-send')
      : customer.calling && !customer.pendingPhoto ? heardLine + '<div class="customer-live">' + icon('audio-lines') + '<span>' + (customer.calling === 'live' ? L.onCall : L.connecting) + '</span></div>'
      : focus.kind === 'photo'
        ? heardLine + '<div class="customer-photo"><label class="btn primary">' + icon('camera') + L.takePhoto + '<input type="file" accept="image/*" capture="environment" id="customer-photo-input" hidden></label>' + ctx.action('customer-skip', L.skip, 'skip-forward', 'outline') + '</div>'
        : dropped + chips + '<form id="customer-form" class="customer-input"><input name="message" autocomplete="off" placeholder="' + L.placeholder + '" aria-label="' + L.answerLabel + '">' +
          '<button type="button" class="btn outline customer-mic ' + (customer.listening ? 'on' : '') + '" data-action="customer-mic" aria-label="' + L.speak + '">' + icon('mic') + '</button><button class="btn primary" aria-label="' + L.send + '">' + icon('send') + '</button></form>'
  return '<section class="customer" lang="' + lang + '"><header class="customer-head"><button type="button" class="btn outline customer-back" data-action="customer-back" aria-label="' + L.back + '">' + icon('chevron-left') + '</button>' +
    '<div><b>' + escape(state.name) + '</b><small>' + L.saved + '</small></div>' +
    (customer.finished ? '' : customer.calling ? '<button type="button" class="btn outline customer-hangup" data-action="customer-hangup">' + icon('phone-off') + L.endCall + '</button>'
      : ctx.realtime() ? '<button type="button" class="btn primary customer-call" data-action="customer-call">' + icon('phone') + L.talk + '</button>'
        : '<button type="button" class="btn outline customer-voice ' + (customer.voice ? 'on' : '') + '" data-action="customer-voice">' + icon(customer.voice ? 'volume-2' : 'volume-x') + (customer.voice ? L.voiceOn : L.voiceOff) + '</button>') + '</header>' +
    stepper +
    '<div class="customer-progress" role="progressbar" aria-valuemin="0" aria-valuemax="' + list.length + '" aria-valuenow="' + done + '"><i style="width:' + Math.round(100 * done / Math.max(1, list.length)) + '%"></i></div><small class="customer-count">' + L.count(done, list.length) + '</small>' +
    '<div class="customer-chat" id="customer-chat">' + customer.messages.map(bubble).join('') + (customer.thinking ? '<div class="bubble them typing"><p>…</p></div>' : '') + '</div>' +
    '<div class="customer-controls">' + controls + '</div></section>'
}

/** Keeps the newest message in view after each render. */
export function customerShown() {
  const chat = document.querySelector('#customer-chat')
  if (chat) chat.scrollTop = chat.scrollHeight
  document.querySelector('#customer-form input')?.focus({ preventScroll: true })
}

export async function customerAction(kind, button, ctx) {
  const state = ctx.state()
  if (!kind.startsWith('customer-') || !state.customer) return false
  const customer = state.customer
  const L = words(customer.lang)
  if (kind === 'customer-lang') { customer.lang = language(button.dataset.lang); ctx.save(); ctx.render() }
  if (kind === 'customer-begin') { start(ctx); ctx.save(); ctx.render() }
  if (kind === 'customer-chip') await reply(ctx, button.dataset.value)
  if (kind === 'customer-mic') listen(ctx)
  if (kind === 'customer-call') await startCall(ctx)
  if (kind === 'customer-hangup') endCall()
  if (kind === 'customer-voice') {
    customer.voice = !customer.voice
    if (!customer.voice) { window.speechSynthesis?.cancel(); try { recognition?.abort() } catch {} }
    else { const last = [...customer.messages].reverse().find(message => message.from === 'copilot'); if (last) speak(ctx, last.text) }
    ctx.save(); ctx.render()
  }
  if (kind === 'customer-skip') {
    if (customer.focus && !customer.skipped.includes(customer.focus)) customer.skipped.push(customer.focus)
    customer.retried = false
    const next = advance(ctx)
    if (call && customer.calling === 'live') tellCall('The homeowner skipped this photo. ' + (next ? 'Continue with: ' + JSON.stringify(brief(next)) : 'Nothing is open any more: thank them, tell them to tap the send button on the screen, and call finish.'))
    else say(ctx, L.skipped + ask(next, customer.lang))
    ctx.save(); ctx.render()
  }
  if (kind === 'customer-finish') { customer.finished = true; state.done = true; window.speechSynthesis?.cancel(); endCall(); ctx.save(); ctx.render() }
  if (kind === 'customer-open') ctx.navigate('checklist')
  if (kind === 'customer-resume') { ctx.navigate('customer'); return true }
  if (kind === 'customer-back') { window.speechSynthesis?.cancel(); endCall(); ctx.save(); ctx.notify(customer.finished ? L.sentNote : L.paused); ctx.navigate('home') }
  return true
}

export function customerSubmit(form, data, ctx) {
  if (form.id !== 'customer-form') return false
  const message = String(data.get('message') || '').trim()
  if (message) reply(ctx, message)
  return true
}

document.addEventListener('change', event => {
  if (event.target.id === 'customer-photo-input' && customerContext) photo(customerContext, event.target.files[0])
})
let customerContext
export const bindCustomer = ctx => { customerContext = ctx }
