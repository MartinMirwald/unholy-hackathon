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
import { agenda, checkInShare, language, toYou } from './customer-agenda.mjs'
import { cameraSupported, neededList, openCamera, SUBJECT_EXAMPLES, subjectOfSlot } from './camera.mjs'
import { getLanguage, t } from './i18n.mjs'

export { agenda }
import { checkAnswer, classify, exactVoiceAnswer, judgeReply, phantomReason, readReply, recentWords, repeatNote, VOICE_TURN } from './answer-check.mjs'
import { mailtoLink, noticeMessage, onSiteNotice, tiered, validEmail } from './onsite-notice.mjs'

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
    confirm: label => 'Just to check: ' + label + '. Is that right?', which: list => 'Just to check, is that ' + list + '? Tap the one that fits.', corrected: 'Okay, thank you for correcting me. ',
    thanks: 'Thanks. ', noted: 'Thanks, noted. ', photoHint: 'Tap “Take photo” below, or “Skip” if you cannot take it right now.',
    photoFail: 'That file could not be opened. Please try again with the camera.', photoRetake: problem => 'Thank you. One thing: ' + problem.charAt(0).toLowerCase() + problem.slice(1) + '. Could you take it once more? If it is not possible, tap “Skip”.',
    photoGood: 'Perfect, thank you. ', skipped: 'No problem, your consultant will take care of it. ',
    leaveOpen: 'Let’s leave that one open, your consultant will check it on site. ',
  },
  de: {
    introTitle: 'So funktioniert es', introLead: (q, p) => q + ' kurze Fragen und ' + p + ' Fotos, etwa zehn Minuten.',
    steps: [['message-circle', 'Mit dem Assistenten sprechen', 'Ein ganz normales Gespräch, per Sprache oder per Text. Fragen Sie ruhig nach, wenn etwas unklar ist.'],
      ['camera', 'Fotos direkt hier teilen', 'Der Assistent prüft jedes Foto und sagt Ihnen, wenn eines noch einmal nötig ist.'],
      ['send', 'Prüfen und an Ihren Installateur senden', 'Sie sehen Ihre Antworten, und mit einem Tippen senden Sie alles ab.']],
    savedNote: 'Alles wird laufend gespeichert. Sie können jederzeit pausieren.', begin: 'Los geht’s', languageLabel: 'Sprache',
    stepNames: ['Gespräch', 'Fotos', 'Senden'], progress: 'Fortschritt', saved: 'Wird automatisch gespeichert', count: (d, n) => d + ' von ' + n + ' erledigt',
    talk: 'Lieber sprechen', endCall: 'Auflegen', voiceOn: 'Ton an', voiceOff: 'Ton aus', onCall: 'Im Gespräch. Sprechen Sie einfach, ich höre zu.', connecting: 'Verbindung wird aufgebaut…',
    heard: 'Ich habe gehört', notRight: 'Nicht richtig? Sagen Sie es einfach noch einmal.', dropped: 'Die Verbindung ist abgebrochen. Ihre Antworten sind gespeichert.', reconnect: 'Neu verbinden',
    takePhoto: 'Foto aufnehmen', skip: 'Überspringen', placeholder: 'Ihre Antwort eingeben', answerLabel: 'Ihre Antwort', speak: 'Antwort sprechen', send: 'Senden',
    dontKnow: 'Ich weiß es nicht', confirmYes: 'Ja, stimmt', confirmNo: 'Nein', sendInstaller: 'An meinen Installateur senden', review: 'Ihre Antworten', open: 'offen, wird vor Ort geprüft', photoAdded: 'Foto hinzugefügt',
    sentTitle: 'Gesendet. Vielen Dank!', sentText: open => 'Ihr Installateur hat Ihre Antworten und Fotos. ' + (open ? (open === 1 ? 'Ein offener Punkt wird' : open + ' offene Punkte werden') + ' vor Ort geprüft.' : 'Nichts ist offen.'),
    installerView: 'Ansicht für den Installateur: Checkliste öffnen', back: 'Pausieren und zurück', paused: 'Pausiert. Ihre Antworten sind gespeichert, Sie können jederzeit weitermachen.', sentNote: 'Ihre Antworten sind bei Ihrem Installateur.',
    photoTaken: 'Foto aufgenommen', yourPhoto: 'Ihr Foto', needMic: 'Für das Gespräch braucht die App Ihr Mikrofon. Erlauben Sie es im Browser und versuchen Sie es noch einmal.', cannotListen: 'Dieser Browser kann nicht zuhören. Bitte tippen Sie Ihre Antwort.',
    tapScreen: 'Tippen Sie einmal auf den Bildschirm, damit Sie den Assistenten hören.', droppedTyping: 'Die Verbindung ist abgebrochen. Ihre Antworten sind gespeichert. Tippen Sie auf „Neu verbinden“ oder schreiben Sie weiter.',
    hello: (name, q, p) => 'Hallo' + (name ? ' ' + name : '') + '! Ich helfe Ihnen, den Besuch Ihres Installateurs vorzubereiten. ' + q + ' kurze Fragen und ' + p + ' Fotos, etwa zehn Minuten. Wenn Sie etwas nicht wissen, sagen Sie es einfach. ',
    allDone: 'Das war alles. Vielen Dank! Tippen Sie auf „An meinen Installateur senden“, dann hat Ihr Berater alles.',
    photoAsk: words => 'Jetzt bitte ' + words + '. Tippen Sie auf „Foto aufnehmen“, wenn Sie so weit sind.',
    explain: 'Kein Problem. ', asking: 'Ich frage: ', choices: list => ' Zur Auswahl stehen: ' + list + '. Tippen Sie auf das Passende oder auf „Ich weiß es nicht“.', ownWords: ' Eine kurze Antwort in Ihren eigenen Worten reicht.',
    unknown: 'Kein Problem, Ihr Berater prüft das vor Ort. ',
    notCaught: 'Das habe ich leider nicht verstanden. Können Sie es bitte noch einmal sagen? ', tapChoice: ' Sie können auch unten eine Auswahl antippen.',
    offerSkip: ' Wenn Sie unsicher sind, ist das völlig in Ordnung: Tippen Sie auf „Ich weiß es nicht“, dann prüft Ihr Berater das vor Ort.',
    sideQuestion: 'Gute Frage. Das beantwortet Ihnen Ihr Berater beim Termin. ',
    confirm: label => 'Nur zur Sicherheit: ' + label + '. Stimmt das?', which: list => 'Nur zur Sicherheit: Meinen Sie ' + list + '? Tippen Sie auf das Passende.', corrected: 'Gut, danke für die Korrektur. ',
    thanks: 'Danke. ', noted: 'Danke, notiert. ', photoHint: 'Tippen Sie unten auf „Foto aufnehmen“ oder auf „Überspringen“, wenn es gerade nicht geht.',
    photoFail: 'Die Datei ließ sich nicht öffnen. Bitte versuchen Sie es noch einmal mit der Kamera.', photoRetake: problem => 'Danke. Eine Sache: ' + problem.charAt(0).toLowerCase() + problem.slice(1) + '. Können Sie es noch einmal aufnehmen? Wenn das nicht geht, tippen Sie auf „Überspringen“.',
    photoGood: 'Super, danke. ', skipped: 'Kein Problem, darum kümmert sich Ihr Berater. ',
    leaveOpen: 'Das lassen wir offen, Ihr Berater prüft es vor Ort. ',
  },
}
const words = lang => UI[language(lang)]
UI.en.interrupted = 'Interrupted'; UI.de.interrupted = 'Unterbrochen'
UI.en.viewSent = 'View what you sent'; UI.de.viewSent = 'Ansehen, was Sie gesendet haben'
UI.en.langLocked = 'End the call to change the language'; UI.de.langLocked = 'Legen Sie auf, um die Sprache zu wechseln'
// The safer voice call: read-back buttons, mute, tap to talk, the microphone level, and a way out to tapping.
Object.assign(UI.en, {
  youSaid: label => 'You said ' + label + '. Is that right?', mute: 'Mute', unmute: 'Unmute', muted: 'Muted. The assistant cannot hear you.',
  ptt: 'Tap to talk', pttHint: 'Tap “Speak”, say your answer, then tap “Done”.', talkStart: 'Speak', talkDone: 'Done', micLevel: 'Microphone level',
  hardToHear: 'It is hard to hear you right now. Use “Tap to talk”, or answer by tapping instead.', useTapping: 'Answer by tapping',
  notifyTitle: 'Notify your consultant', notifyLead: 'A ready message about what is still open. Send it by email or copy it.',
  conclusion: n => 'Your consultant will check ' + n + ' things on site. That is completely normal, there is nothing more for you to do.',
  emailLabel: 'Your consultant’s email (optional)', emailPh: 'name@installer.com', sendEmail: 'Send by email', copy: 'Copy message', copied: 'Message copied.',
  copyFailed: 'Could not copy. Select the text below and copy it.', messageLabel: 'Show the message', emailNote: 'Opens your email app with the message. Nothing is sent without you.',
  inApp: 'Your consultant also sees this list in the app.', tapped: 'Tapped: ', unclearHeard: 'Not clear. Please say it again.',
})
Object.assign(UI.de, {
  youSaid: label => 'Sie haben ' + label + ' gesagt. Stimmt das?', mute: 'Stumm', unmute: 'Mikro an', muted: 'Stumm. Der Assistent hört Sie nicht.',
  ptt: 'Tippen zum Sprechen', pttHint: 'Tippen Sie auf „Sprechen“, sagen Sie Ihre Antwort und tippen Sie dann auf „Fertig“.', talkStart: 'Sprechen', talkDone: 'Fertig', micLevel: 'Mikrofonpegel',
  hardToHear: 'Ich verstehe Sie gerade schlecht. Nutzen Sie „Tippen zum Sprechen“ oder antworten Sie per Antippen.', useTapping: 'Per Antippen antworten',
  notifyTitle: 'Ihren Berater informieren', notifyLead: 'Eine fertige Nachricht dazu, was noch offen ist. Per E-Mail senden oder kopieren.',
  conclusion: n => 'Ihr Berater prüft ' + n + ' Dinge vor Ort. Das ist ganz normal, Sie müssen nichts weiter tun.',
  emailLabel: 'E-Mail Ihres Beraters (optional)', emailPh: 'name@installateur.de', sendEmail: 'Per E-Mail senden', copy: 'Nachricht kopieren', copied: 'Nachricht kopiert.',
  copyFailed: 'Kopieren ging nicht. Markieren Sie den Text unten und kopieren Sie ihn.', messageLabel: 'Nachricht anzeigen', emailNote: 'Öffnet Ihr E-Mail-Programm mit der Nachricht. Ohne Sie wird nichts gesendet.',
  inApp: 'Ihr Berater sieht diese Liste auch in der App.', tapped: 'Angetippt: ', unclearHeard: 'Nicht deutlich. Bitte sagen Sie es noch einmal.',
})

// ---- Word by word: the assistant's bubble grows one word at a time, at about the pace it is spoken. ----
// Pure and clock-injectable, so tests/customer-reveal.test.mjs can drive it without a browser.
const tokens = text => String(text ?? '').match(/\S+\s*/g) || []
/** Speech pace of the live voice (about 2.8 words a second) with short breaths at commas and sentence ends. */
export const SPEECH = { msPerWord: 330, pauseMs: 260 }
/** The browser voice: without a word boundary for this long, the bubble stops waiting for the voice and catches up. */
export const BOUNDARY_WATCHDOG_MS = 1500
/** Typewriter pace for typed text: about 34 ms a word, faster for long text (at most ~1.4 s in all), instant with reduced motion. */
export const typePace = (text, reduced = false) => reduced ? { instant: true } : { msPerWord: Math.max(12, Math.min(34, Math.round(1400 / Math.max(1, tokens(text).length)))), pauseMs: 0 }

/**
 * A queue of words revealed at a pace. push() appends streamed text, end(final) says nothing more comes (and gives
 * the final text), hurry() catches up fast, reach(n) shows at least n words (a speech boundary), pace(ms) changes the
 * pace, stop() freezes what is shown (an interruption), flush() shows everything. tick() returns { text, done, words }
 * for the clock's current time. Only whole words are shown while text is still streaming in.
 */
export function wordQueue({ now = () => Date.now(), msPerWord = SPEECH.msPerWord, pauseMs = 0, catchUpMs = 28, instant = false, delayMs = 0 } = {}) {
  let source = '', ended = false, fast = false, stopped = false, shown = 0, budget = 0, last = null, starved = false
  const startAt = now() + delayMs
  const list = () => tokens(source)
  const ready = () => { const all = list(); return ended ? all.length : all.filter(token => /\s$/.test(token)).length }
  const cost = token => fast ? catchUpMs : msPerWord + (/[.!?:…]["”“]?\s*$/.test(token) ? pauseMs : /[,;]\s*$/.test(token) ? pauseMs / 2 : 0)
  const text = () => {
    const all = list()
    return ended && shown >= all.length ? source.trim() : all.slice(0, shown).join('').trimEnd()
  }
  const queue = {
    push(delta) { if (!ended && !stopped) source += String(delta ?? ''); return queue },
    end(final) { if (stopped) return queue; if (typeof final === 'string' && final.trim()) source = final; ended = true; shown = Math.min(shown, list().length); return queue },
    hurry() { fast = true; return queue },
    pace(ms) { msPerWord = ms; return queue },
    reach(count) { if (!stopped) shown = Math.max(shown, Math.min(count, ready())); budget = 0; return queue },
    stop() { stopped = true; return queue },
    flush() { if (!stopped) { ended = true; shown = list().length } return queue },
    get ended() { return ended },
    get stopped() { return stopped },
    tick() {
      const time = now()
      if (!stopped && time >= startAt) {
        const available = ready(), all = list()
        if (instant) shown = available
        else {
          budget += last === null ? 0 : time - Math.max(last, startAt)
          // Waiting for more words does not save up time, or the next words would burst out at once.
          if (starved) budget = Math.min(budget, cost(all[shown - 1] || ''))
          // The first word appears at once; then each word costs its time.
          if (shown === 0 && available > 0) { shown = 1; budget = 0 }
          while (shown < available && budget >= cost(all[shown - 1] || '')) { budget -= cost(all[shown - 1] || ''); shown++ }
          starved = shown >= available
        }
        last = time
      }
      const done = stopped || (ended && shown >= list().length)
      return { text: text(), done, words: shown }
    },
  }
  return queue
}

// The running reveals, by message. A message that is not here is shown whole.
const reveals = new Map()
const keys = new WeakMap()
let lastKey = 0
const keyOf = message => { if (!keys.has(message)) keys.set(message, ++lastKey); return keys.get(message) }
const reducedMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
const shownText = message => reveals.get(message)?.text ?? message.text
// A typed reply is laid out whole from the start, with the words still to come kept invisible: the bubble has its final
// size at once, so nothing below it jumps while it types. A live answer is not known ahead, so its bubble grows.
const bubbleText = message => {
  const reveal = reveals.get(message), text = shownText(message)
  if (!reveal) return escapeHtml(text)
  const rest = !reveal.live && message.text.startsWith(text) ? message.text.slice(text.length) : ''
  if (!text && !rest) return dots
  return '<span class="shown">' + escapeHtml(text) + '</span>' + (rest ? '<span class="rest" aria-hidden="true">' + escapeHtml(rest) + '</span>' : '')
}
let pumpTimer = null
let pumpCtx = null

/** Moves every running reveal forward and paints it in place, without re-rendering the page. */
function pump() {
  clearTimeout(pumpTimer); pumpTimer = null
  for (const [message, reveal] of reveals) {
    const step = reveal.queue.tick()
    if (step.text !== reveal.text) { reveal.text = step.text; if (reveal.live) message.text = step.text; paint(message) }
    if (step.done) reveal.onDone?.(step)
  }
  if (reveals.size) pumpTimer = setTimeout(pump, 30)
}

function paint(message) {
  const bubble = typeof document.querySelector === 'function' && document.querySelector('.bubble[data-key="' + keyOf(message) + '"]')
  if (!bubble) return
  const chat = bubble.closest('.customer-chat')
  // Stay pinned to the newest words unless the homeowner scrolled up to read.
  const pinned = !chat || chat.scrollHeight - chat.scrollTop - chat.clientHeight < 90
  const reveal = reveals.get(message)
  const text = shownText(message)
  const line = bubble.querySelector('p')
  if (line) line.innerHTML = bubbleText(message)
  bubble.classList.toggle('speaking', Boolean(reveal))
  bubble.classList.toggle('waiting', Boolean(reveal) && !text)
  bubble.classList.toggle('interrupted', Boolean(message.interrupted))
  if (reveal) bubble.setAttribute('aria-busy', 'true'); else bubble.removeAttribute('aria-busy')
  if (message.interrupted && !bubble.querySelector('.bubble-note') && pumpCtx) bubble.insertAdjacentHTML('beforeend', '<small class="bubble-note">' + words(pumpCtx.state().customer?.lang).interrupted + '</small>')
  if (chat && pinned) chat.scrollTo({ top: chat.scrollHeight, behavior: reducedMotion() ? 'auto' : 'smooth' })
}
const escapeHtml = text => String(text).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const dots = '<span class="customer-dots" aria-hidden="true"><i></i><i></i><i></i></span>'

/**
 * The live region lives outside #main, on <body>, so a render that replaces the page cannot swap it for an empty
 * copy between clearing it and writing the message (with reduced motion or a fast tap that happens every time).
 */
function announcer() {
  if (typeof document.querySelector !== 'function' || typeof document.createElement !== 'function' || !document.body) return null
  let region = document.querySelector('#customer-announce')
  if (region && region.parentElement !== document.body) { region.remove(); region = null }
  if (!region) {
    region = document.createElement('p')
    region.id = 'customer-announce'; region.className = 'sr-only'
    region.setAttribute('role', 'status'); region.setAttribute('aria-live', 'polite')
    document.body.append(region)
  }
  return region
}

/** Screen readers hear each assistant message once, whole, when it is finished, never word by word. */
function announce(text) {
  if (!text || !announcer()) return
  announcer().textContent = ''
  // Looked up again when the timer fires: the node is the same persistent one, never a replaced copy.
  setTimeout(() => { const region = announcer(); if (region) region.textContent = text }, 60)
}

function finishReveal(message) {
  const reveal = reveals.get(message)
  if (!reveal) return
  reveals.delete(message)
  if (!reveal.live) paint(message)
  reveal.onFinish?.()
}

/** Typed mode and the browser voice: reveal one assistant message like a typewriter (or in step with the browser's speech). */
function typeOut(message, speaking) {
  for (const [other, reveal] of reveals) if (!reveal.live) { reveal.queue.flush(); finishReveal(other) }
  const reduced = reducedMotion()
  const queue = wordQueue({ ...(speaking ? { ...SPEECH } : typePace(message.text, reduced)) }).push(message.text).end(message.text)
  const reveal = { queue, text: '', onDone: () => { finishReveal(message); announce(message.text) } }
  reveals.set(message, reveal)
  reveal.text = queue.tick().text
  pump()
  return reveal
}

/** The homeowner acts (taps a chip, sends text, leaves): a running typed reveal finishes at once. */
function finishTyping() {
  for (const [message, reveal] of reveals) if (!reveal.live) { reveal.queue.flush(); finishReveal(message); announce(message.text) }
}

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

// ---- Reading one typed (or browser-recognised) reply without a model: answer-check.mjs decides, this words it. ----
const labelList = (item, values, lang) => values.map(value => quote(lang, labelFor(item, value))).join(lang === 'de' ? ' oder ' : ' or ')

/** Local stand-in for the model: understand one reply, then word the next sentence. Strict: unclear means ask again. */
export function localTurn({ focus, next, message, lang = 'en', confirm = null, repeats = 0 }) {
  lang = language(lang)
  const L = words(lang)
  const again = () => repeats >= 1 ? L.offerSkip : ''
  const notCaught = () => ({ intent: 'clarify', values: [], say: L.notCaught + ask(focus, lang) + (focus.options.length ? (repeats === 0 ? L.choices(labelsOf(focus).join(', ')) : L.tapChoice) : '') + again() })
  const answer = values => ({ intent: 'answer', values, say: (focus.options.length ? L.thanks : L.noted) + ask(next, lang) })
  // A read-back is waiting: a clear yes files it, a no asks again, anything else is read as a new answer.
  if (confirm?.values?.length) {
    const kind = classify(message)
    if (kind === 'affirm') return answer(confirm.values)
    if (kind === 'negate' || kind === 'mixed') return { intent: 'clarify', values: [], say: L.corrected + ask(focus, lang) }
  }
  const read = readReply(focus, message)
  if (read.intent === 'explain') return { intent: 'clarify', values: [], say: L.explain + (focus.help ? focus.help + ' ' : '') + L.asking + ask(focus, lang) + (focus.options.length ? L.choices(labelsOf(focus).join(', ')) : L.ownWords) }
  if (read.intent === 'unknown') return { intent: 'unknown', values: [], say: L.unknown + ask(next, lang) }
  if (read.intent === 'question') return { intent: 'smalltalk', values: [], say: L.sideQuestion + ask(focus, lang) }
  if (read.intent === 'answer') return answer(read.values)
  if (read.intent === 'confirm') return { intent: 'confirm', values: read.values, say: L.confirm(labelList(focus, read.values, lang)) }
  // A number on the border of two options: name both and let them choose.
  if (read.reason === 'ambiguous' && read.choices?.length) return { intent: 'clarify', values: [], choices: read.choices, say: L.which(labelList(focus, read.choices, lang)) }
  return notCaught()
}

function speak(ctx, text, message = null) {
  const state = ctx.state()
  if (!state.customer.voice || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance !== 'function') return false
  const spoken = text.replace(/[“”„]/g, '')
  const voice = new SpeechSynthesisUtterance(spoken)
  voice.lang = state.customer.lang === 'de' ? 'de-DE' : 'en-US'
  // Once the bubble follows the voice's word boundaries it waits for them; if they stop coming (the speech stalled
  // or died without 'end'), it catches up on its own after BOUNDARY_WATCHDOG_MS.
  let watchdog = null, over = false
  const catchUp = () => { clearTimeout(watchdog); watchdog = null; const reveal = message && reveals.get(message); if (reveal) { reveal.queue.hurry(); pump() } }
  // The bubble follows the browser's voice word by word when the voice reports its word boundaries.
  voice.onboundary = event => {
    const reveal = message && reveals.get(message)
    if (over || !reveal || (event.name && event.name !== 'word')) return
    reveal.queue.pace(1e9).reach(tokens(spoken.slice(0, event.charIndex)).length + 1); pump()
    clearTimeout(watchdog); watchdog = setTimeout(catchUp, BOUNDARY_WATCHDOG_MS)
  }
  // After the question is spoken the assistant listens, so it works like a call. An error ends the speech too:
  // the bubble is shown whole either way. Cancelled speech (a newer message, voice off) does not start listening.
  voice.onend = voice.onerror = event => {
    if (over) return
    over = true
    catchUp()
    if (event?.type === 'error' && ['interrupted', 'canceled'].includes(event.error)) return
    if (state.customer.voice && !state.customer.pendingPhoto && !state.customer.finished) listen(ctx)
  }
  speechSynthesis.cancel(); speechSynthesis.speak(voice)
  return true
}

function say(ctx, text, extra = {}) {
  const state = ctx.state()
  const message = { from: 'copilot', text, ...extra }
  state.customer.messages.push(message)
  state.segments = [...state.segments, { timeSeconds: null, speaker: 'Copilot', text }]
  const speaking = Boolean(state.customer.voice && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function')
  typeOut(message, speaking)
  speak(ctx, text, message)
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
  if (customer.why) delete customer.why[item.id]
  customer.confirm = null
  clearUnclear(customer)
}

/** Why an item was left open, for the consultant's on-site list: 'unknown' (they did not know) or 'unclear' (no clear answer). */
const leaveOpenAs = (customer, id, why) => { customer.why = { ...(customer.why || {}), [id]: why } }

async function reply(ctx, message, { voice = false } = {}) {
  const state = ctx.state()
  const customer = state.customer
  const lang = customer.lang
  const list = agenda(ctx.result(), lang)
  const focus = list.find(item => item.id === customer.focus)
  finishTyping()
  customer.messages.push({ from: 'you', text: message })
  state.segments = [...state.segments, { timeSeconds: null, speaker: 'Homeowner', text: message, reference: 'Customer self-check' }]
  const segment = state.segments.length - 1
  customer.messages.at(-1).segment = segment
  if (!focus || focus.kind === 'photo') { say(ctx, focus ? words(lang).photoHint : ask(null, lang)); ctx.save(); return ctx.render() }
  const next = open(state, list).filter(item => item.id !== focus.id)[0] || null
  const confirm = customer.confirm?.id === focus.id ? customer.confirm : null
  const repeats = customer.repeats[focus.id] || 0
  const local = localTurn({ focus, next, message, lang, confirm, repeats })
  const L = words(lang)
  let turn = local
  // A yes or no to a read-back is settled here; everything else may go to the model for wording.
  // Without a model key (or after the assistant answered "unavailable" once) the local rules do it all, without calling.
  if (!(confirm && ['affirm', 'negate', 'mixed'].includes(classify(message))) && ctx.connected() && !assistantOffline) {
    customer.thinking = true; ctx.render()
    let model = null
    try { model = await ctx.request('/api/customer-turn', { focus, next, message, lang, repeats, history: customer.messages.slice(-7, -1).map(({ from, text }) => ({ from, text })), customer: state.name }) } catch { assistantOffline = true }
    customer.thinking = false
    if (model && typeof model === 'object') {
      const modelSay = typeof model.say === 'string' ? model.say.trim().slice(0, 600) : ''
      // The safety net: the model may word the reply, but only the homeowner's own words decide what is filed.
      const judged = judgeReply(focus, message, Array.isArray(model.values) ? model.values : [])
      if (judged.intent === 'answer') turn = { intent: 'answer', values: judged.values, say: model.intent === 'answer' && modelSay ? modelSay : (focus.options.length ? L.thanks : L.noted) + ask(next, lang) }
      else if (judged.intent === 'confirm') turn = { intent: 'confirm', values: judged.values, say: L.confirm(labelList(focus, judged.values, lang)) }
      else if (judged.intent === 'unknown') turn = { intent: 'unknown', values: [], say: model.intent === 'unknown' && modelSay ? modelSay : local.say }
      else if (local.intent === 'answer' || local.intent === 'confirm') turn = { intent: 'confirm', values: local.values, say: L.confirm(labelList(focus, local.values, lang)) }
      else if (['clarify', 'smalltalk'].includes(model.intent) && modelSay && !local.choices) turn = { intent: 'clarify', values: [], say: modelSay }
    }
  }
  const values = (turn.values || []).map(String).filter(Boolean)
  // Spoken through the browser's own speech recognition: like the live call, only an exact answer is filed at once,
  // anything interpreted is read back first. A yes to a read-back is already the confirmation.
  if (voice && turn.intent === 'answer' && values.length && !(confirm && classify(message) === 'affirm') && !exactVoiceAnswer(focus, message, values)) {
    turn = { intent: 'confirm', values, say: L.youSaid(labelList(focus, values, lang)) }
  }
  if (turn.intent === 'answer' && values.length) {
    // The answer is filed as a fact that points at the homeowner's own sentence: that is the evidence.
    file(state, focus, values, confirm && classify(message) === 'affirm' ? confirm.segment : segment)
    advance(ctx)
  } else if (turn.intent === 'confirm' && values.length) {
    customer.confirm = { id: focus.id, values, segment }
  } else if (turn.intent === 'unknown') {
    customer.skipped.push(focus.id); delete customer.repeats[focus.id]; leaveOpenAs(customer, focus.id, 'unknown'); advance(ctx)
  } else if (confirm || ['explain', 'question'].includes(readIntent(focus, message)) || turn.intent === 'smalltalk') {
    // A correction of a read-back, or a question back: not an unclear answer.
    customer.confirm = null
  } else if (repeats >= 2) {
    // The third unclear reply in a row: leave the question open for the consultant. Never a made-up answer.
    customer.confirm = null
    customer.skipped.push(focus.id); delete customer.repeats[focus.id]; leaveOpenAs(customer, focus.id, 'unclear')
    turn = { intent: 'unknown', values: [], say: L.leaveOpen + ask(advance(ctx), lang) }
  } else {
    customer.confirm = null
    customer.repeats[focus.id] = repeats + 1
    // From the second unclear reply on, offer to leave it open (the local wording already does).
    if (turn !== local && repeats >= 1 && !/consultant|berater/i.test(String(turn.say))) turn = { ...turn, say: String(turn.say || '') + L.offerSkip }
  }
  say(ctx, String(turn.say || ask(list.find(item => item.id === customer.focus), lang)))
  ctx.save(); ctx.render()
}

async function photo(ctx, file) {
  const state = ctx.state()
  const customer = state.customer
  const L = words(customer.lang)
  const slot = customer.pendingPhoto
  if (!slot || !file) return null
  finishTyping()
  customer.thinking = true; ctx.render()
  const verdict = await ctx.addPhoto(file, '', slot, true)
  customer.thinking = false
  const image = verdict ? ctx.state().photos.find(item => item.id === verdict.photoId) || ctx.state().photos[0] : null
  const de = customer.lang === 'de'
  // Homeowner wording: no confidence figure and no internal slot name, only what is wrong with the picture.
  const pick = value => (value && ((de && value.de) || value.en)) || ''
  const issues = verdict ? (verdict.quality || []).map(pick).filter(Boolean).join(de ? ' und ' : ' and ') : ''
  const seen = verdict ? pick(verdict.subjectText) : ''
  const text = !verdict ? '' : verdict.action === 'wrong'
    ? (de ? 'das Foto zeigt ' + (seen || 'etwas anderes') + ', gebraucht wird aber ein anderes Motiv' : 'the photo shows ' + (seen || 'something else') + ', but we need a different view')
    : issues || (de ? 'das Foto ist schwer zu erkennen' : 'the photo is hard to read')
  customer.messages.push({ from: 'you', text: L.photoTaken, photo: image?.url })
  const live = call && customer.calling === 'live'
  const bad = verdict && (verdict.action === 'retake' || verdict.action === 'wrong')
  // What the camera sheet shows (camera.mjs): plain words, no confidence figure.
  const right = verdict?.subjectMatchesSlot === true && verdict.action === 'retake'
  const shown = !verdict ? { advance: false, tone: 'bad', message: t('cam.failed', {}, customer.lang) }
    : bad && !customer.retried ? { advance: false, tone: 'bad', message: verdict.action === 'wrong' ? t('cam.homeWrong', { seen: seen || t('cam.somethingElse', {}, customer.lang) }, customer.lang)
      : right ? t('cam.homeRight', { problem: issues || text }, customer.lang) : t('cam.homeRetake', { problem: text.charAt(0).toUpperCase() + text.slice(1) }, customer.lang) }
      : { advance: true, tone: bad || verdict.action === 'confirm' ? 'warn' : 'good', message: t(bad || verdict.action === 'confirm' ? 'cam.homeLater' : 'cam.homeGood', {}, customer.lang) }
  if (!verdict) live ? tellCall('The photo file could not be opened. Ask them to try again with the camera.') : say(ctx, L.photoFail)
  else if (bad && !customer.retried) {
    // Not accepted: the photo is kept as rejected for the consultant, the slot stays open and the homeowner is asked once more.
    customer.retried = true
    live ? tellCall('The photo arrived but is not usable: ' + text + '. Ask them kindly to take it once more, or to say so if that is not possible.') : say(ctx, L.photoRetake(text.replace(/\.$/, '')))
  } else {
    const open = bad || verdict.action === 'confirm'
    customer.retried = false
    if (open) customer.skipped.push(slot); else customer.answered.push(slot)
    // For the consultant's on-site list: a photo that was not usable, or one that needs their eyes.
    if (open) customer.photoNotes = { ...(customer.photoNotes || {}), [slot]: bad ? 'rejected' : 'unsure' }
    const next = advance(ctx)
    live ? tellCall((open ? 'The photo is saved for the consultant to check. ' : 'The photo arrived and is fine. ') + (next ? 'Continue with the next item: ' + JSON.stringify(brief(next)) : 'Nothing is open any more: thank them, tell them to tap the send button on the screen, and call finish.')) : say(ctx, (open ? (de ? 'Danke, das Foto prüft später der Berater. ' : 'Thanks, the consultant will check this photo later. ') : L.photoGood) + ask(next, customer.lang))
  }
  ctx.save(); ctx.render()
  return shown
}

// The photos of the check-in under the one capture button: done, left for the consultant, now, or still to come.
// Plain words only; a tap on a row shows the example.
function photoNeeds(ctx, list) {
  const customer = ctx.state().customer
  const lang = customer.lang
  const rows = list.filter(item => item.kind === 'photo').map(item => {
    const role = subjectOfSlot(item.title)
    const state = customer.answered.includes(item.id) ? 'done' : customer.skipped.includes(item.id) ? 'warn' : item.id === customer.pendingPhoto ? 'now' : 'open'
    const title = t('cam.subject.' + role, {}, lang)
    return { title, image: SUBJECT_EXAMPLES[role], state, attrs: 'data-action="customer-example" data-id="' + ctx.escape(item.id) + '"', aria: t('need.show', { title }, lang),
      note: state === 'done' ? t('need.done', {}, lang) : state === 'warn' ? t('need.later', {}, lang) : t('cam.line.' + role, {}, lang) }
  })
  return neededList(rows, { icon: ctx.icon, escape: ctx.escape, label: t('need.label', {}, lang), itemClass: 'customer-need' })
}

// The guided camera for the homeowner: it follows the check-in's own order (the photo asked for now), and each
// photo goes through photo() above, the same verdict and the same chat message as a file from the phone camera.
function openCheckInCamera(ctx) {
  const customer = ctx.state().customer
  const lang = () => customer.lang
  openCamera({
    icon: ctx.icon, lang, start: customer.pendingPhoto, decideLabel: 'cam.leave',
    subjects: () => agenda(ctx.result(), customer.lang).filter(item => item.kind === 'photo').map(item => {
      const role = subjectOfSlot(item.title)
      return { id: item.id, role, title: t('cam.subject.' + role, {}, customer.lang), line: t('cam.line.' + role, {}, customer.lang), done: customer.answered.includes(item.id) || customer.skipped.includes(item.id) }
    }),
    pick: () => customer.pendingPhoto,
    onPhoto: file => photo(ctx, file),
    onFallback: () => document.querySelector('#customer-photo-input')?.click(),
    onClose: () => ctx.render(),
  })
}

// ---- The voice call: OpenAI's live voice model leads the conversation and files answers through tools. ----
// Every record_answer is checked against what the speech recognition actually heard from the homeowner.
let call
// After one failed call to /api/customer-turn the local rules answer for the rest of the session.
let assistantOffline = false
const readIntent = (focus, message) => readReply(focus, message).intent
const brief = item => item && ({ item_id: item.id, kind: item.kind, title: item.title, ...(item.ask ? { question: item.ask } : {}), ...(item.options?.length ? { options: item.options } : {}),
  ...(item.labels?.length && item.labels.some((label, index) => label !== item.options[index]) ? { labels: item.labels } : {}), ...(item.words ? { how_to_ask: item.words } : {}) })
// A note from the app to the assistant, followed by its spoken reaction.
function tellCall(text) {
  call?.voice.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '[App, not the homeowner] ' + text }] } })
  createResponse()
}

// The server does not answer a turn on its own (VOICE_TURN.create_response is false): the app asks for every
// response, so noise or a phantom transcript never gets one. A response asked for while one runs waits for its end.
function createResponse() {
  if (!call) return
  call.voice.send({ type: 'response.create' })
  call.creates = (call.creates || 0) + 1
  call.owed = false
}

/** Real words of the homeowner were heard: the assistant answers them, cutting its own voice off if it was still speaking. */
function answerHomeowner(ctx) {
  if (!call) return
  const turn = call.turn
  if (turn && turn.audio === 'playing' && !turn.done) {
    call.voice.send({ type: 'response.cancel' })
    call.voice.send({ type: 'output_audio_buffer.clear' })
    interruptTurn(ctx, turn)
    call.owed = true
  } else if (call.active) call.owed = true
  else createResponse()
}

const now = () => globalThis.performance?.now?.() ?? Date.now()
// Turns that may hold speech: one per speech start (or tap to talk), matched to its transcript by item id.
function takeSpeech(event) {
  const list = call.speeches
  let at = event.item_id ? list.findIndex(speech => speech.item === event.item_id) : -1
  if (at < 0) at = event.item_id ? list.findIndex(speech => !speech.item) : list.length ? 0 : -1
  return at < 0 ? null : list.splice(at, 1)[0]
}

// Unclear in a row (noise, a cut-off word, a refused answer): after two, tapping or tap to talk is offered.
function noteUnclear(ctx) {
  if (!call) return
  call.unclear = (call.unclear || 0) + 1
  if (call.unclear >= 2 && !ctx.state().customer.offerTapping) { ctx.state().customer.offerTapping = true; ctx.render() }
}
function clearUnclear(customer) {
  if (call) call.unclear = 0
  customer.offerTapping = false
}

// The microphone: muted, or in tap-to-talk mode open only while the homeowner holds the turn.
function applyMic(customer) {
  if (!call) return
  const on = !customer.muted && (!customer.ptt || Boolean(call.talking))
  for (const track of call.stream.getAudioTracks?.() || []) track.enabled = on
}
function setTurnDetection(customer) {
  call?.voice.send({ type: 'session.update', session: { type: 'realtime', audio: { input: { turn_detection: customer.ptt ? null : { ...VOICE_TURN } } } } })
}

/** A live level of the microphone, so the homeowner sees whether it hears them. Painted in place, without a render. */
function startLevel(stream) {
  const Context = window.AudioContext || window.webkitAudioContext
  if (!Context) return null
  try {
    const context = new Context()
    const analyser = context.createAnalyser()
    analyser.fftSize = 512
    context.createMediaStreamSource(stream).connect(analyser)
    const data = new Uint8Array(analyser.fftSize)
    const meter = { context, frame: 0 }
    const tick = () => {
      analyser.getByteTimeDomainData(data)
      let sum = 0
      for (const value of data) { const sample = (value - 128) / 128; sum += sample * sample }
      const level = Math.min(1, Math.sqrt(sum / data.length) * 5)
      const node = document.querySelector('.customer-level')
      if (node) { node.style.setProperty('--level', level.toFixed(2)); node.classList.toggle('hearing', level > .06) }
      meter.frame = requestAnimationFrame(tick)
    }
    meter.frame = requestAnimationFrame(tick)
    return meter
  } catch { return null }
}
function stopLevel(meter) {
  if (!meter) return
  cancelAnimationFrame(meter.frame)
  try { meter.context.close() } catch {}
}

// Ended on purpose (hang up, pause, send, finish). Any other close is a dropped call that can be reconnected.
// quiet: the homeowner is leaving the chat, so nothing is said after the call.
function endCall({ quiet = false } = {}) {
  if (!call) return
  call.ended = true
  call.quiet = quiet
  call.voice.close()
}

/**
 * After a call the chips and the input belong to the open question, which the call may have moved on to without the
 * last bubble asking it. The question is shown (and saved) once, unless the last assistant bubble already asks it.
 */
function askAgainAfterCall(ctx) {
  const state = ctx.state()
  const customer = state.customer
  if (!customer || customer.finished) return
  const item = agenda(ctx.result(), customer.lang).find(entry => entry.id === customer.focus)
  if (!item) return
  const question = ask(item, customer.lang)
  const last = [...customer.messages].reverse().find(message => message.from === 'copilot')
  if (last && String(last.text).trim().endsWith(question.trim())) return
  say(ctx, question)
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
  // A read-back from before the call (or a dropped call) is not carried over: the new call asks again.
  customer.calling = 'connecting'; customer.dropped = false; customer.heardLine = ''; customer.confirm = null; ctx.render()
  const list = open(state, agenda(ctx.result(), customer.lang))
  const resumed = customer.answered.length + customer.skipped.length > 0 || Boolean(customer.calls)
  customer.calls = (customer.calls || 0) + 1
  // Only what the homeowner says during this call counts as evidence for this call's answers.
  call = { stream, since: state.segments.length, used: {}, waiting: [], seen: new Set(), assistant: '', partial: '', ended: false, clock: 0,
    speeches: [], creates: 0, active: null, owed: false, unclear: 0, talking: null, assistantEnd: null }
  customer.muted = false; customer.offerTapping = false
  applyMic(customer)
  call.level = startLevel(stream)
  call.voice = realtimeVoice({
    stream, language: customer.lang, visitId: state.id, speaks: true,
    // The server builds the agenda's wording itself from these ids; the titles are only for reading the request.
    extra: { mode: 'customer', customer: state.name, resumed, agenda: list.map(item => ({ id: item.id, title: item.title })) },
    onEvent: event => callEvent(ctx, event),
    onClose: () => {
      const ended = call?.ended, quiet = call?.quiet
      for (const waiter of call?.waiting || []) clearTimeout(waiter.timer)
      // A sentence whose audio was still playing was not heard to the end: it keeps only the words shown so far,
      // like a barge-in. A sentence whose audio had finished (or never started) is shown whole.
      if (call?.turn) call.turn.audio === 'playing' ? interruptTurn(ctx, call.turn) : settleTurn(ctx, call.turn, true)
      stopLevel(call?.level)
      for (const track of stream.getTracks()) track.stop()
      call = null
      const current = ctx.state().customer
      if (current) {
        current.calling = null; current.heardLine = ''; current.offerTapping = false; current.muted = false
        // A call that ends without the homeowner hanging up can be picked up again; nothing is lost.
        if (!ended && !current.finished && !current.callDone) { current.dropped = true; ctx.notify(words(current.lang).droppedTyping) }
        if (!quiet) askAgainAfterCall(ctx)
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
  const message = { from: 'you', text, segment: state.segments.length - 1, voice: true }
  // The transcript of the homeowner's words often arrives after the assistant has begun its answer to them: it goes above
  // that answer. A turn that was already under way when they started to speak stays above their words.
  const turn = call?.turn
  const answer = turn && call.spokeAt !== undefined && turn.createdAt >= call.spokeAt ? turn.message : null
  const at = answer ? state.customer.messages.lastIndexOf(answer) : -1
  if (at >= 0) state.customer.messages.splice(at, 0, message)
  else state.customer.messages.push(message)
}

// ---- One assistant turn of the live call: exactly one bubble, created at the start, grown word by word, then finished. ----
// The transcript deltas run ahead of the audio, so the words go through a queue at speech pace. They catch up when the
// audio has finished (output_audio_buffer.stopped) or the call ends. An interruption keeps what was shown so far.
function startTurn(ctx, id) {
  const customer = ctx.state().customer
  const old = call.turn
  if (old && old.id === id) return old
  if (id && call.past?.id === id) return call.past
  // An earlier turn that is still revealing finishes at once; an empty one (a tool call without words) goes away.
  if (old) settleTurn(ctx, old, true)
  const message = { from: 'copilot', text: '', live: true }
  customer.messages.push(message)
  const queue = wordQueue({ ...SPEECH })
  const turn = { id, message, queue, audio: null, final: null, segment: -1, done: false, words: false, createdAt: ++call.clock }
  reveals.set(message, { queue, text: '', live: true, onDone: () => settleTurn(ctx, turn) })
  call.turn = turn
  ctx.render()
  return turn
}

// Events of a turn that is already over (the transcript's done after an interruption) land on that turn and change nothing.
const turnFor = (ctx, event) => {
  if (call.turn && (!event.response_id || !call.turn.id || call.turn.id === event.response_id)) return call.turn
  if (call.past && (event.response_id ? call.past.id === event.response_id : call.past.interrupted && /\.done$/.test(event.type))) return call.past
  return startTurn(ctx, event.response_id || null)
}

/** The turn is over: shown whole (or, after an interruption, as far as it was spoken), saved, and read out once. */
function settleTurn(ctx, turn, now = false) {
  if (turn.done) return
  const state = ctx.state()
  const customer = state.customer
  const reveal = reveals.get(turn.message)
  if (now && !turn.interrupted) turn.queue.flush()
  const text = turn.interrupted ? (reveal?.text ?? turn.message.text) : (turn.final ?? turn.queue.tick().text)
  turn.done = true
  if (call?.turn === turn) { call.turn = null; call.past = turn }
  reveals.delete(turn.message)
  delete turn.message.live
  if (!String(text).trim()) {
    // Nothing was said in this turn (only a tool call, or cut off before the first word): no empty bubble stays.
    customer.messages = customer.messages.filter(message => message !== turn.message)
    // Cut off before its first word: the record notes that the sentence was not heard.
    if (turn.segment >= 0) state.segments = state.segments.map((segment, index) => index === turn.segment ? { ...segment, interrupted: true } : segment)
    ctx.render(); return
  }
  // A cut-off sentence does not end on a dangling comma or colon.
  turn.message.text = turn.interrupted ? String(text).trim().replace(/[\s,;:–-]+$/, '') : String(text).trim()
  if (turn.interrupted) turn.message.interrupted = true
  // The record keeps what the homeowner actually heard.
  if (turn.segment >= 0) state.segments = state.segments.map((segment, index) => index === turn.segment ? { ...segment, text: turn.message.text, ...(turn.interrupted ? { interrupted: true } : {}) } : segment)
  else state.segments = [...state.segments, { timeSeconds: null, speaker: 'Copilot', text: turn.message.text }]
  paint(turn.message)
  announce(turn.message.text)
  ctx.save()
}

/** The homeowner spoke over the assistant, or the response was cancelled: keep the words shown so far, file nothing from it. */
function interruptTurn(ctx, turn) {
  if (!turn || turn.done || turn.interrupted) return
  turn.interrupted = true
  turn.queue.stop()
  settleTurn(ctx, turn)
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

/**
 * A transcript that is not real speech of the homeowner (silence, noise, a phantom phrase, the assistant's own voice):
 * not shown in the chat, not evidence, removed from the model's conversation, and never answered. Unclear speech
 * shows a short note on the "I heard" line; after two in a row, tap to talk or tapping is offered.
 */
function ignoreTurn(ctx, event, reason) {
  const customer = ctx.state().customer
  if (event.item_id) call.voice.send({ type: 'conversation.item.delete', item_id: event.item_id })
  const unclear = ['short', 'too_short', 'cooldown', 'failed'].includes(reason)
  customer.heardLine = ''
  customer.unclearNote = unclear
  showHeard(ctx, '', true)
  if (unclear) noteUnclear(ctx)
  ctx.render()
}

function callEvent(ctx, event) {
  const state = ctx.state()
  const customer = state.customer
  if (!customer || !call) return
  if (event.type === 'session.created') {
    customer.calling = 'live'
    // Tap to talk chosen in an earlier call stays on: no server turn detection, the microphone opens on a tap.
    if (customer.ptt) { setTurnDetection(customer); applyMic(customer) }
    createResponse(); ctx.render()
  }
  else if (event.type === 'input_audio_buffer.speech_started') {
    // A turn that may hold speech. It counts only if its transcript is real words (see phantomReason).
    const playing = call.turn?.audio === 'playing'
    call.speeches.push({ item: event.item_id || null, startMs: Number.isFinite(event.audio_start_ms) ? event.audio_start_ms : null, durationMs: null,
      sinceAssistant: !playing && call.assistantEnd !== null ? now() - call.assistantEnd : null })
    if (call.speeches.length > 8) call.speeches.shift()
    call.partial = ''; showHeard(ctx, '…', false)
    call.spokeAt = ++call.clock
    // No barge-in on a speech start: a cough or a door must not cut the assistant off. Real words do, once their
    // transcript is in (answerHomeowner). After the voice has ended the words just catch up.
    const turn = call.turn
    if (turn?.queue.ended && turn.audio !== 'playing') { turn.queue.hurry(); pump() }
  }
  else if (event.type === 'input_audio_buffer.speech_stopped') {
    const speech = call.speeches.find(entry => event.item_id && entry.item === event.item_id) || call.speeches.at(-1)
    if (speech && speech.startMs !== null && Number.isFinite(event.audio_end_ms)) speech.durationMs = event.audio_end_ms - speech.startMs
  }
  else if (event.type === 'conversation.item.input_audio_transcription.delta') { call.partial += String(event.delta || ''); showHeard(ctx, call.partial, false) }
  else if (event.type === 'conversation.item.input_audio_transcription.completed') {
    // Only final transcripts of real speech are kept and count as evidence.
    const text = String(event.transcript || '').trim()
    call.partial = ''
    const speech = takeSpeech(event)
    const reason = phantomReason(text, { speech: Boolean(speech), durationMs: speech?.durationMs ?? null, sinceAssistantMs: speech?.sinceAssistant ?? null, assistant: call.assistant })
    if (reason) return ignoreTurn(ctx, event, reason)
    heard(ctx, text); customer.heardLine = text; customer.unclearNote = false
    // A waiting record_answer that these words settle gets its own response; otherwise the assistant answers the words.
    const before = call.creates
    settleWaiting(ctx)
    if (call && call.creates === before) answerHomeowner(ctx)
    ctx.save(); ctx.render()
  } else if (event.type === 'conversation.item.input_audio_transcription.failed') {
    call.partial = ''
    const speech = takeSpeech(event)
    if (speech) return ignoreTurn(ctx, event, 'failed')
    customer.heardLine = ''; settleWaiting(ctx); ctx.render()
  }
  else if (event.type === 'response.created') { call.active = event.response?.id || true; startTurn(ctx, event.response?.id || null) }
  else if (event.type === 'response.output_audio_transcript.delta' || event.type === 'response.output_text.delta') {
    const turn = turnFor(ctx, event)
    if (!turn.interrupted && !turn.done) { if (event.delta) turn.words = true; turn.queue.push(event.delta); pump() }
  } else if (event.type === 'response.output_audio_transcript.done' || event.type === 'response.output_text.done') {
    const text = String(event.transcript ?? event.text ?? '').trim()
    // The whole sentence guards against an echo of the assistant's own words, also when it was cut off.
    if (text) call.assistant = text
    const turn = turnFor(ctx, event)
    if (turn.interrupted || turn.done) return
    turn.final = text || null
    turn.queue.end(text)
    if (text && turn.segment < 0) { state.segments = [...state.segments, { timeSeconds: null, speaker: 'Copilot', text }]; turn.segment = state.segments.length - 1 }
    if (turn.audio === 'stopped') turn.queue.hurry()
    pump()
  } else if (event.type === 'output_audio_buffer.started') { call.assistantEnd = null; if (call.turn) call.turn.audio = 'playing' }
  else if (event.type === 'output_audio_buffer.stopped') {
    // The audio has been played out: the words catch up. Speech that starts right after is probably its own echo.
    call.assistantEnd = now()
    const turn = call.turn
    if (turn && (!event.response_id || !turn.id || turn.id === event.response_id)) { turn.audio = 'stopped'; if (turn.queue.ended) turn.queue.hurry(); pump() }
  } else if (event.type === 'output_audio_buffer.cleared') interruptTurn(ctx, call.turn)
  else if (event.type === 'response.done') {
    if (call.active === true || !event.response?.id || call.active === event.response.id) call.active = null
    // Words that came while the assistant was still answering get their answer now.
    if (call.owed && !call.active) createResponse()
    const turn = call.turn
    if (!turn || (event.response?.id && turn.id && turn.id !== event.response.id)) return
    const status = event.response?.status
    if (status === 'cancelled') interruptTurn(ctx, turn)
    else if (!turn.words && !turn.final) settleTurn(ctx, turn)
    else { turn.queue.end(turn.final ?? undefined); pump() }
  } else if (event.type === 'response.function_call_arguments.done') tool(ctx, event)
  else if (event.type === 'error') console.warn('Live voice:', event.error?.message || event.error?.code || 'error')
}

function respond(ctx, event, output, speak = true) {
  call?.voice.send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: event.call_id, output: JSON.stringify(output) } })
  if (speak) createResponse()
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
  const check = checkAnswer({ item, values: input.values, quote: input.quote, confidence: input.confidence, transcripts: pool, assistant: call.assistant, pending })
  if (!check.ok && ['not_heard', 'no_words'].includes(check.code) && !waited) {
    // Only one waiting answer per item: an older one is closed quietly, so the assistant does not speak twice.
    for (const old of call.waiting.filter(entry => entry.input.item_id === item.id)) {
      clearTimeout(old.timer)
      respond(ctx, old.event, { ok: false, filed: false, item_id: item.id, error: 'Replaced by a newer record_answer for this item.' }, false)
    }
    call.waiting = call.waiting.filter(entry => entry.input.item_id !== item.id)
    const waiter = { event, input }
    waiter.timer = setTimeout(() => { if (!call) return; call.waiting = call.waiting.filter(entry => entry !== waiter); record(ctx, event, input, true) }, WAIT_MS)
    call.waiting.push(waiter)
    return
  }
  if (check.ok) {
    const evidence = pool[check.index]
    const confirmed = pending && classify(evidence.text) === 'affirm'
    const segment = confirmed ? customer.confirm.segment : evidence.segment
    // These words now belong to this item: they cannot be quoted again for another question.
    call.used[evidence.segment] = [...(call.used[evidence.segment] || []), { item: item.id, positions: check.positions }]
    file(state, item, check.values, segment, confirmed ? .9 : .85)
    return respond(ctx, event, { ok: true, filed: { item_id: item.id, values: check.values }, next: brief(advance(ctx)), open: open(state, list).length })
  }
  if (check.code === 'confirm') {
    customer.confirm = { id: item.id, values: check.values, segment: pool[check.index].segment }
    return respond(ctx, event, { ok: false, filed: false, item_id: item.id, error: check.error })
  }
  customer.repeats[item.id] = (customer.repeats[item.id] || 0) + 1
  if (['not_heard', 'no_words', 'filler', 'mixed', 'no_polarity', 'no_match', 'mismatch', 'echo'].includes(check.code)) noteUnclear(ctx)
  respond(ctx, event, { ok: false, filed: false, item_id: item.id, error: check.error + repeatNote(customer.repeats[item.id]), ...(item.options.length ? { options: item.options } : {}) })
}

function tool(ctx, event) {
  const state = ctx.state()
  const customer = state.customer
  const list = agenda(ctx.result(), customer.lang)
  // Each tool call is answered once, even if its event arrives twice.
  if (!call || call.seen.has(event.call_id)) return
  call.seen.add(event.call_id)
  let input = {}
  try { input = JSON.parse(event.arguments || '{}') } catch {}
  if (!input || typeof input !== 'object') input = {}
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
    if (item.kind === 'question') leaveOpenAs(customer, item.id, (customer.repeats[item.id] || 0) >= 2 ? 'unclear' : 'unknown')
    delete customer.repeats[item.id]
    if (customer.confirm?.id === item.id) customer.confirm = null
    clearUnclear(customer)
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
  // Phantom phrases the recogniser writes for silence are dropped; spoken answers are read back unless exact.
  recognition.onresult = event => { const text = event.results[0]?.[0]?.transcript?.trim(); if (text && !phantomReason(text, { speech: true })) reply(ctx, text, { voice: true }) }
  recognition.onerror = () => {}
  recognition.onend = () => { ctx.state().customer && (ctx.state().customer.listening = false); document.querySelector('.customer-mic')?.classList.remove('on') }
  ctx.state().customer.listening = true
  document.querySelector('.customer-mic')?.classList.add('on')
  recognition.start()
}

/** One plain line: what the homeowner answers and what the consultant covers, counted from the real agenda and checklist. */
export function shareLine(result, key, lang) {
  if (!result?.items?.length) return ''
  const share = checkInShare(result)
  return '<p class="share-line">' + t(key, { q: share.questions, p: share.photos, x: share.consultant, total: share.total }, lang) + '</p>'
}

function introPage(ctx, L, list) {
  const { icon, escape } = ctx
  const state = ctx.state()
  const lang = state.customer.lang
  const choice = (code, label) => '<button type="button" class="btn ' + (lang === code ? 'primary' : 'outline') + '" data-action="customer-lang" data-lang="' + code + '" aria-pressed="' + (lang === code) + '" lang="' + code + '">' + label + '</button>'
  return '<section class="customer customer-intro" lang="' + lang + '"><header class="customer-head"><button type="button" class="btn outline customer-back" data-action="customer-back" aria-label="' + L.back + '">' + icon('chevron-left') + '</button>' +
    '<div><b>' + escape(state.name) + '</b><small>' + L.saved + '</small></div>' +
    '<div class="customer-lang" role="group" aria-label="' + L.languageLabel + '">' + choice('en', 'English') + choice('de', 'Deutsch') + '</div></header>' +
    '<div class="customer-intro-body"><span class="customer-mark">' + icon('house') + '</span><h1>' + L.introTitle + '</h1>' +
    // One line: what the homeowner answers, how long it takes, and what the consultant covers (real counts).
    (shareLine(ctx.result(), 'share.homeowner', lang) || '<p class="muted">' + L.introLead(list.filter(item => item.kind === 'question').length, list.filter(item => item.kind === 'photo').length) + '</p>') +
    '<ol class="customer-howto">' + L.steps.map(([name, title, text], index) => '<li style="--i:' + index + '"><span class="customer-howto-mark">' + icon(name) + '</span><div><b>' + (index + 1) + '. ' + title + '</b><small>' + text + '</small></div></li>').join('') + '</ol>' +
    '<p class="customer-savednote" style="--i:3">' + icon('cloud-check') + '<span>' + L.savedNote + '</span></p></div>' +
    '<div class="customer-controls"><button type="button" class="btn primary customer-begin" data-action="customer-begin">' + L.begin + icon('arrow-right') + '</button></div></section>'
}

// ---- After sending: tell the consultant what is still open. Nothing is sent automatically. ----
const EMAIL_KEY = 'checkin.consultantEmail'
const storedEmail = () => { try { return localStorage.getItem(EMAIL_KEY) || '' } catch { return '' } }
/** The on-site list of a finished check-in: the one stored at sending, or worked out now for check-ins sent before it existed. */
const noticeOf = (ctx, list) => ctx.state().customer.notice || onSiteNotice(list, ctx.state().customer)
const messageOf = (ctx, list) => {
  const state = ctx.state(), customer = state.customer
  return noticeMessage(noticeOf(ctx, list), { language: customer.lang, name: state.name, answered: customer.answered.length, total: list.length })
}

function notifyCard(ctx, L, list) {
  const { icon, escape } = ctx
  const customer = ctx.state().customer
  const notice = noticeOf(ctx, list)
  if (!notice.count) return ''
  const message = messageOf(ctx, list)
  const email = customer.consultantEmail ?? storedEmail()
  const groups = tiered(notice, customer.lang)
  return (notice.conclude ? '<p class="customer-conclusion">' + icon('clipboard-check') + '<span>' + L.conclusion(notice.count) + '</span></p>' : '') +
    '<section class="customer-notify" aria-labelledby="customer-notify-title"><h2 id="customer-notify-title">' + icon('mail') + L.notifyTitle + '</h2><p class="muted">' + L.notifyLead + '</p>' +
    '<label class="field customer-email">' + L.emailLabel + '<input type="email" id="customer-consultant-email" inputmode="email" autocomplete="email" placeholder="' + L.emailPh + '" value="' + escape(email) + '"></label>' +
    '<div class="customer-notify-actions"><a class="btn primary" id="customer-mailto" href="' + escape(mailtoLink(email, message)) + '">' + icon('mail') + L.sendEmail + '</a>' +
    '<button type="button" class="btn outline" data-action="customer-copy">' + icon('copy') + L.copy + '</button></div>' +
    '<small class="customer-notify-note">' + L.emailNote + ' ' + L.inApp + '</small>' +
    '<ol class="customer-tiers">' + groups.map(group => '<li class="tier-' + group.tier + '"><b>' + escape(group.title) + '</b><ul>' +
      group.items.map(item => '<li><span>' + escape(item.name) + '</span><small>' + escape(item.reason) + '</small></li>').join('') + '</ul></li>').join('') + '</ol>' +
    '<details class="customer-message"><summary>' + L.messageLabel + '</summary><textarea readonly rows="12" id="customer-message-text" aria-label="' + L.messageLabel + '">' + escape(message.body) + '</textarea></details></section>'
}

/** The consultant's view of the same list, on the record overview: what the homeowner could not answer, by cost if missed. */
export function onSiteCard(ctx) {
  const state = ctx.state()
  const notice = state?.mode === 'customer' && state.customer?.finished ? state.customer.notice : null
  if (!notice?.count) return ''
  const { icon, escape } = ctx
  return '<section class="panel onsite-card" id="onsite">' + '<div class="onsite-head">' + icon('map-pin') + '<div><h2>' + t('onsite.title', { n: notice.count }) + '</h2><p class="muted">' + t('onsite.lead') + '</p></div></div>' +
    '<ol class="customer-tiers">' + tiered(notice, getLanguage()).map(group => '<li class="tier-' + group.tier + '"><b>' + escape(group.title) + '</b><ul>' +
      group.items.map(item => '<li><span>' + escape(item.name) + ' <small>(' + escape(item.reason) + ')</small></span><small>' + escape(item.check) + '</small></li>').join('') + '</ul></li>').join('') + '</ol></section>'
}

// The consultant's address is remembered on this device, and the email link follows it as it is typed (no render).
document.addEventListener('input', event => {
  if (event.target?.id !== 'customer-consultant-email' || !customerContext) return
  const customer = customerContext.state()?.customer
  if (!customer) return
  const value = String(event.target.value || '').trim().slice(0, 200)
  customer.consultantEmail = value
  try { if (validEmail(value)) localStorage.setItem(EMAIL_KEY, value) } catch {}
  const link = document.querySelector('#customer-mailto')
  if (link) link.href = mailtoLink(value, messageOf(customerContext, agenda(customerContext.result(), customer.lang)))
})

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
  pumpCtx = ctx
  const bubble = message => {
    const text = shownText(message), running = reveals.has(message)
    if (!text && !running && !message.photo) return ''
    return '<div class="bubble ' + (message.from === 'you' ? 'you' : 'them') + (running ? ' speaking' + (text ? '' : ' waiting') : '') + (message.interrupted ? ' interrupted' : '') + '" data-key="' + keyOf(message) + '"' + (running ? ' aria-busy="true"' : '') + '>' +
      (message.photo ? '<img src="' + escape(message.photo) + '" alt="' + L.yourPhoto + '">' : '') + '<p>' + bubbleText(message) + '</p>' + (message.interrupted ? '<small class="bubble-note">' + L.interrupted + '</small>' : '') + '</div>'
  }
  const focus = list.find(item => item.id === customer.focus)
  const chip = (value, label = value) => '<button type="button" class="btn outline" data-action="customer-chip" data-value="' + escape(value) + '">' + escape(label) + '</button>'
  const confirming = focus && customer.confirm?.id === focus.id
  // "I don't know" is always one tap away, also for questions without options.
  const chips = focus?.kind === 'question'
    ? '<div class="customer-chips">' + (confirming ? chip(L.confirmYes) + chip(L.confirmNo) : labelsOf(focus).map(label => chip(label)).join('')) + chip(L.dontKnow) + '</div>' : ''
  const phase = customer.finished || !focus ? 2 : focus.kind === 'photo' ? 1 : 0
  const stepper = '<ol class="customer-steps" aria-label="' + L.progress + '">' + L.stepNames.map((name, index) => '<li class="' + (index < phase ? 'done' : index === phase ? 'now' : '') + '"' + (index === phase ? ' aria-current="step"' : '') + '><i></i>' + name + '</li>').join('') + '</ol>'
  const shown = value => value.map(text => escape(text)).join(', ')
  const reviewList = '<details class="customer-review' + (customer.finished ? ' customer-sent-review' : '') + '"><summary>' + (customer.finished ? L.viewSent : L.review) + '</summary><ul>' + list.map(item => {
    const fact = state.extracted.facts.find(entry => entry.id === item.id)
    const value = item.kind === 'photo' ? (customer.answered.includes(item.id) ? L.photoAdded : L.open) : fact ? shown(item.options.length ? fact.values.map(value => labelFor(item, value)) : fact.values) : L.open
    return '<li><span>' + escape(item.kind === 'photo' ? item.words.split(/[,.]/)[0] : item.ask) + '</span><b>' + value + '</b></li>'
  }).join('') + '</ul></details>'
  const dropped = customer.dropped && !customer.calling && ctx.realtime() ? '<div class="customer-dropped" role="status">' + icon('wifi-off') + '<span>' + L.dropped + '</span><button type="button" class="btn primary" data-action="customer-call">' + icon('phone') + L.reconnect + '</button></div>' : ''
  const heardLine = customer.calling === 'live' ? '<p class="customer-heard" aria-live="polite"' + (customer.heardLine ? '' : ' hidden') + '><span>' + L.heard + ': </span><q class="customer-heard-text">' + escape(customer.heardLine || '') + '</q><small>' + L.notRight + '</small></p>' : ''
  // The voice call's safety controls: what was heard, the read-back as buttons, the microphone level, mute and tap to talk.
  const live = customer.calling === 'live'
  const unclearLine = live && customer.unclearNote && !customer.heardLine ? '<p class="customer-unclear" role="status">' + L.unclearHeard + '</p>' : ''
  const talking = Boolean(call?.talking)
  const callBar = live ? '<div class="customer-callbar"><span class="customer-level' + (customer.muted ? ' muted' : '') + '" role="img" aria-label="' + L.micLevel + '"><i></i><i></i><i></i><i></i><i></i></span>' +
    '<button type="button" class="btn outline customer-mute" data-action="customer-mute" aria-pressed="' + Boolean(customer.muted) + '">' + icon(customer.muted ? 'mic-off' : 'mic') + (customer.muted ? L.unmute : L.mute) + '</button>' +
    '<button type="button" class="btn outline customer-ptt' + (customer.ptt ? ' on' : '') + '" data-action="customer-ptt" aria-pressed="' + Boolean(customer.ptt) + '">' + icon('hand') + L.ptt + '</button></div>' : ''
  const talkButton = live && customer.ptt && !customer.muted ? '<button type="button" class="btn primary customer-talk' + (talking ? ' on' : '') + '" data-action="customer-talk" aria-pressed="' + talking + '">' + icon(talking ? 'square' : 'mic') + (talking ? L.talkDone : L.talkStart) + '</button>' : ''
  const readbackText = confirming ? L.youSaid(labelList(focus, customer.confirm.values, lang)) : ''
  const readback = live && confirming ? '<div class="customer-readback" role="group" aria-label="' + escape(readbackText) + '"><p>' + escape(readbackText) + '</p><div class="customer-chips">' +
    '<button type="button" class="btn primary" data-action="customer-readback" data-answer="yes">' + L.confirmYes + '</button><button type="button" class="btn outline" data-action="customer-readback" data-answer="no">' + L.confirmNo + '</button></div></div>' : ''
  const offer = live && customer.offerTapping ? '<div class="customer-offer" role="status"><p>' + L.hardToHear + '</p><div class="customer-chips">' +
    (customer.ptt ? '' : '<button type="button" class="btn outline" data-action="customer-ptt" aria-pressed="false">' + icon('hand') + L.ptt + '</button>') +
    '<button type="button" class="btn outline" data-action="customer-tapping">' + icon('keyboard') + L.useTapping + '</button></div></div>' : ''
  // Her call screen: a calm waveform, one bold line, the rest below. The wave rests while muted.
  const wave = '<div class="customer-wave' + (customer.muted || !live ? ' still' : '') + '" aria-hidden="true">' + Array.from({ length: 21 }, (_, index) => '<b style="--i:' + index + ';--hh:' + Math.round(16 + 70 * Math.sin(Math.PI * index / 20) * (.55 + .45 * ((index * 7) % 5) / 4)) + 'px"></b>').join('') + '</div>'
  const liveLine = wave + '<div class="customer-live">' + icon(customer.muted ? 'mic-off' : 'audio-lines') + '<span>' + (!live ? L.connecting : customer.muted ? L.muted : customer.ptt ? L.pttHint : L.onCall) + '</span></div>'
  const controls = customer.finished ? ''
    : !focus ? reviewList + ctx.action('customer-finish', L.sendInstaller, 'send', 'primary customer-send')
      : customer.calling && !customer.pendingPhoto ? heardLine + unclearLine + readback + offer + liveLine + talkButton + callBar
      : focus.kind === 'photo'
        ? heardLine + (live ? callBar : '') + '<div class="customer-photo"><button type="button" class="btn primary" data-action="customer-camera" data-camera>' + icon('camera') + L.takePhoto + '</button><input type="file" accept="image/*" capture="environment" id="customer-photo-input" hidden>' + ctx.action('customer-skip', L.skip, 'skip-forward', 'outline') + '</div>' + photoNeeds(ctx, list)
        : dropped + chips + '<form id="customer-form" class="customer-input"><input name="message" autocomplete="off" placeholder="' + L.placeholder + '" aria-label="' + L.answerLabel + '">' +
          '<button type="button" class="btn outline customer-mic ' + (customer.listening ? 'on' : '') + '" data-action="customer-mic" aria-label="' + L.speak + '">' + icon('mic') + '</button><button class="btn primary" aria-label="' + L.send + '">' + icon('send') + '</button></form>'
  return '<section class="customer" lang="' + lang + '"><header class="customer-head"><button type="button" class="btn outline customer-back" data-action="customer-back" aria-label="' + L.back + '">' + icon('chevron-left') + '</button>' +
    '<div><b>' + escape(state.name) + '</b><small>' + L.saved + '</small></div>' +
    (customer.finished ? '' : customer.calling ? '<button type="button" class="btn outline customer-hangup" data-action="customer-hangup">' + icon('phone-off') + L.endCall + '</button>'
      : ctx.realtime() ? '<button type="button" class="btn primary customer-call" data-action="customer-call">' + icon('phone') + L.talk + '</button>'
        : '<button type="button" class="btn outline customer-voice ' + (customer.voice ? 'on' : '') + '" data-action="customer-voice">' + icon(customer.voice ? 'volume-2' : 'volume-x') + (customer.voice ? L.voiceOn : L.voiceOff) + '</button>') + '</header>' +
    stepper +
    '<div class="customer-progress" role="progressbar" aria-valuemin="0" aria-valuemax="' + list.length + '" aria-valuenow="' + done + '"><i style="width:' + Math.round(100 * done / Math.max(1, list.length)) + '%"></i></div><small class="customer-count">' + L.count(done, list.length) + '</small>' +
    // The chat is not a live region: it would read every new word. #customer-announce (on <body>, see announcer) reads each finished message once.
    (customer.finished
      // Sent: what happens next, the consultant's on-site list with the ready message, and (read-only) what was sent.
      ? '<div class="customer-chat customer-sent-panel" id="customer-sent">' + '<div class="customer-done">' + icon('circle-check') + '<div><b>' + L.sentTitle + '</b><p>' + L.sentText(customer.skipped.length) + '</p></div></div>' +
        notifyCard(ctx, L, list) + reviewList + '</div>'
      : '<div class="customer-chat" id="customer-chat" aria-live="off">' + customer.messages.map(bubble).join('') + (customer.thinking ? '<div class="bubble them typing waiting"><p>' + dots + '</p></div>' : '') + '</div>' +
        '<div class="customer-controls">' + controls + '</div>') + '</section>'
}

/** Keeps the newest message in view after each render. */
export function customerShown() {
  const chat = document.querySelector('#customer-chat')
  if (chat) chat.scrollTop = chat.scrollHeight
  document.querySelector('#customer-form input')?.focus({ preventScroll: true })
  // The live region exists before the first message is written into it, so the first message is read too.
  announcer()
  // A call speaks one language for its whole length: the top bar's EN | DE waits until the call has ended.
  const customer = (customerContext || pumpCtx)?.state()?.customer
  const locked = Boolean(customer?.calling)
  for (const button of document.querySelectorAll('[data-action="set-lang"], [data-action="customer-lang"]')) {
    button.disabled = locked
    if (locked) button.title = words(customer.lang).langLocked
  }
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
    if (!customer.voice) { window.speechSynthesis?.cancel(); try { recognition?.abort() } catch {}; for (const reveal of reveals.values()) if (!reveal.live) reveal.queue.hurry() }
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
  // One capture button: the guided camera where the browser has one, else the phone's own camera (file input).
  if (kind === 'customer-camera') {
    if (!customer.pendingPhoto) return true
    if (cameraSupported()) openCheckInCamera(ctx)
    else document.querySelector('#customer-photo-input')?.click()
  }
  if (kind === 'customer-example') {
    const item = agenda(ctx.result(), customer.lang).find(entry => entry.id === button.dataset.id)
    const role = item && subjectOfSlot(item.title)
    if (item) ctx.modal(ctx.escape(t('cam.subject.' + role, {}, customer.lang)), (SUBJECT_EXAMPLES[role] != null ? '<img class="guide-example" src="/photo/' + SUBJECT_EXAMPLES[role] + '" alt="' + ctx.escape(t('g.example', { title: t('cam.subject.' + role, {}, customer.lang) }, customer.lang)) + '">' : '') + '<p class="muted">' + ctx.escape(item.words.charAt(0).toUpperCase() + item.words.slice(1)) + '.</p>')
  }
  if (kind === 'customer-finish') {
    customer.finished = true; state.done = true; window.speechSynthesis?.cancel(); endCall()
    // The in-app notice for the consultant: stored with the check-in, shown in their Customers list and the record overview.
    customer.notice = { at: Date.now(), ...onSiteNotice(agenda(ctx.result(), customer.lang), customer) }
    ctx.save(); ctx.render()
  }
  if (kind === 'customer-copy') {
    const text = messageOf(ctx, agenda(ctx.result(), customer.lang)).body
    let copied = false
    try { await navigator.clipboard.writeText(text); copied = true } catch {}
    if (!copied) { const box = document.querySelector('#customer-message-text'); box?.closest('details')?.setAttribute('open', ''); box?.select() }
    ctx.notify(copied ? L.copied : L.copyFailed)
  }
  // ---- The voice call's own controls. ----
  if (kind === 'customer-readback') {
    // The homeowner answers the read-back by tapping: a tap on Yes is an explicit confirmation, No files nothing.
    const item = agenda(ctx.result(), customer.lang).find(entry => entry.id === customer.confirm?.id)
    if (!item) return true
    const { values, segment } = customer.confirm
    const yes = button.dataset.answer === 'yes'
    const label = labelList(item, values, customer.lang)
    state.segments = [...state.segments, { timeSeconds: null, speaker: 'Homeowner', text: L.tapped + (yes ? L.confirmYes : L.confirmNo), reference: 'Customer self-check' }]
    customer.messages.push({ from: 'you', text: yes ? L.confirmYes : L.confirmNo, segment: state.segments.length - 1 })
    if (yes) {
      file(state, item, values, segment, .9)
      const next = advance(ctx)
      if (call) tellCall('The homeowner tapped Yes on the screen: ' + JSON.stringify(values) + ' for ' + item.id + ' is confirmed and filed. Do not call record_answer for it again. ' +
        (next ? 'Continue with the next item: ' + JSON.stringify(brief(next)) : 'Nothing is open any more: thank them, tell them to tap the send button on the screen, and call finish.'))
    } else {
      customer.confirm = null
      if (call) tellCall('The homeowner tapped No on the screen: ' + label + ' is not right. Nothing was filed. Ask the item ' + item.id + ' again, simply, and wait.')
    }
    ctx.save(); ctx.render()
  }
  if (kind === 'customer-mute' && call) {
    customer.muted = !customer.muted
    if (customer.muted && call.talking) call.talking = null
    applyMic(customer); ctx.render()
  }
  if (kind === 'customer-ptt' && call) {
    customer.ptt = !customer.ptt
    customer.offerTapping = false
    if (!customer.ptt && call.talking) { call.talking = null; call.voice.send({ type: 'input_audio_buffer.clear' }) }
    setTurnDetection(customer); applyMic(customer); ctx.save(); ctx.render()
  }
  if (kind === 'customer-talk' && call && customer.ptt) {
    if (!call.talking) {
      // The homeowner takes the turn: the assistant stops speaking, old audio is dropped, and the microphone opens.
      if (call.turn?.audio === 'playing' && !call.turn.done) { call.voice.send({ type: 'response.cancel' }); call.voice.send({ type: 'output_audio_buffer.clear' }); interruptTurn(ctx, call.turn) }
      call.voice.send({ type: 'input_audio_buffer.clear' })
      call.talking = { at: now() }
      call.partial = ''; customer.heardLine = ''; customer.unclearNote = false
    } else {
      // Done: the microphone closes and the turn is sent for transcription. It counts like a spoken turn.
      const started = call.talking.at
      call.talking = null
      call.speeches.push({ item: null, startMs: null, durationMs: now() - started, sinceAssistant: null })
      call.voice.send({ type: 'input_audio_buffer.commit' })
      call.spokeAt = ++call.clock
    }
    applyMic(customer); ctx.render()
  }
  if (kind === 'customer-tapping') {
    // A noisy room: the call ends and the open question comes back with its answer buttons.
    customer.offerTapping = false
    endCall()
  }
  if (kind === 'customer-resume') { ctx.navigate('customer'); return true }
  if (kind === 'customer-back') {
    // Leaving through the app's own button; the page change runs customerLeave too, which is safe twice.
    customerLeave(ctx); ctx.notify(customer.finished ? L.sentNote : L.paused); ctx.navigate('home')
  }
  return true
}

/** Leaving the chat any way (button, browser Back): stop speaking and listening, end a call, keep everything saved. */
export function customerLeave(ctx) {
  const customer = ctx.state()?.customer
  finishTyping()
  window.speechSynthesis?.cancel()
  try { recognition?.abort() } catch {}
  endCall({ quiet: true })
  const region = typeof document.querySelector === 'function' && document.querySelector('#customer-announce')
  if (region) region.textContent = ''
  if (customer) { customer.confirm = null; customer.thinking = false; ctx.save() }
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

/** After an EN/DE switch (app.mjs): the open question again, in the new language, when the homeowner has not answered it
 *  yet (the copilot spoke last, nothing is being worked out, no call). True when a message was added. */
export function reaskOpenQuestion(ctx) {
  const customer = ctx.state()?.customer
  if (!customer?.started || customer.finished || customer.calling || customer.thinking || customer.messages.at(-1)?.from !== 'copilot') return false
  const before = customer.messages.length
  askAgainAfterCall(ctx)
  return customer.messages.length > before
}
