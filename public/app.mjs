import { parseTranscript, retakes, review } from './visit.mjs'

const $ = selector => document.querySelector(selector)
const uuid = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2,'0')).join('')
const main = $('#main')
const dialog = $('#dialog')
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', '"':'&quot;', "'":'&#39;' })[char])
const icon = (name, extra = '') => '<span class="icon ' + extra + '" style="--icon:url(/icon/' + name + '.svg)" aria-hidden="true"></span>'
const action = (name, label, image, classes = '', attrs = '') => '<button type="button" class="btn ' + classes + '" data-action="' + name + '" ' + attrs + '>' + (image ? icon(image) : '') + '<span>' + label + '</span></button>'
const tabs = [
  ['visit','Visit overview','Visit','layout-dashboard'], ['checklist','Checklist','Checklist','list-checks'],
  ['photos','Photos','Photos','camera'], ['handover','Planner handover','Handover','clipboard-list'],
  ['evaluation','Evaluation','Evaluation','chart-no-axes-column-increasing'],
]
const brand = '<div class="brand"><span class="brand-mark">' + icon('zap') + '</span><div><strong>reonic<span>.</span></strong><small>Site Visit Copilot</small></div></div>'
let boot, state, result, evaluation, modelEvaluation
let view = tabs.some(tab => tab[0] === location.hash.slice(1)) ? location.hash.slice(1) : 'visit'
let filter = 'all'
let role = ''
let language = 'en'
let busy = ''
let recording = false
let startedAt = 0
let timer
let recorder, recordingUrl, recognition
let toastTimer
let database

function blank(sample = false) {
  return {
    id: uuid(), sample, name: sample ? boot.demo.name : 'New site visit',
    place: sample ? boot.demo.place : 'Add visit details', hero: sample ? boot.demo.hero : '',
    segments: sample ? boot.demo.segments : [], photos: sample ? boot.demo.photos : [],
    edits: {}, confirmed: [], extracted: null,
  }
}

async function loadSaved() {
  if (!window.indexedDB) return null
  return new Promise(resolve => {
    const open = indexedDB.open('reonic-site-visit', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('visit')
    open.onerror = () => resolve(null)
    open.onsuccess = () => {
      database = open.result
      const read = database.transaction('visit').objectStore('visit').get('active')
      read.onsuccess = () => resolve(read.result)
      read.onerror = () => resolve(null)
    }
  })
}

function save() {
  if (!database) return
  const tx = database.transaction('visit', 'readwrite')
  tx.objectStore('visit').put(state, 'active')
  tx.onerror = () => notify('This browser could not save your changes.')
}

async function request(path, data) {
  const body = data instanceof Blob ? data : data === undefined ? undefined : JSON.stringify(data)
  const response = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': data instanceof Blob ? data.type : 'application/json' }, body,
  })
  const output = await response.json()
  if (!response.ok) throw new Error(output.error)
  return output
}

function notify(message) {
  $('#toast').textContent = message
  $('#toast').classList.add('shown')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => $('#toast').classList.remove('shown'), 4800)
}

function navigate(target) {
  if (location.hash !== '#' + target) location.hash = target
  else showView(target)
}

function showView(target) {
  view = target
  render()
  window.scrollTo(0,0)
  main.focus({ preventScroll: true })
  if (target === 'evaluation' && !evaluation) loadEvaluation()
}

function top() {
  const items = mobile => tabs.map(([id,label,short,glyph]) => '<a href="#' + id + '" class="nav-link ' + (view === id ? 'active' : '') + '" ' + (view === id ? 'aria-current="page"' : '') + '>' + icon(glyph) + '<span>' + (mobile ? short : label) + '</span></a>').join('')
  $('.sidebar').innerHTML = brand + '<nav aria-label="Workspace">' + items(false) + '</nav><div class="side-bottom"><div class="side-profile"><span class="avatar">SV</span><div><b>Site visit workspace</b><small>' + (boot.connected ? 'OpenAI connected' : 'Local demo') + '</small></div></div></div>'
  $('.mobile-nav').innerHTML = items(true)
  $('#topbar').innerHTML = '<div class="desktop-crumb">Workspace ' + icon('chevron-right') + '<strong>' + tabs.find(tab => tab[0] === view)[1] + '</strong></div><div class="mobile-brand">' + brand + '</div><div class="top-actions">' + (recording ? '<span class="record-top"><i></i><span data-timer>00:00</span></span>' : '') + action('new', 'New visit', 'plus', 'top-new') + '</div>'
}

function render() {
  result = review(boot.fields, state)
  top()
  main.innerHTML = ({ visit: overview, checklist, photos, handover, evaluation: evaluationPage })[view]()
  main.setAttribute('aria-busy', 'false')
  updateTimer()
}

function cardHead(title, description, aside = '') {
  return '<div class="section-head"><div><h2>' + title + '</h2><p>' + description + '</p></div>' + aside + '</div>'
}

function pageHead(title, summary, aside = '') {
  return '<div class="page-head"><div><h1>' + title + '</h1><p>' + summary + '</p></div>' + aside + '</div>'
}

function orderTag(item, lang = 'en') {
  if (item.cost) return '<span class="pill amber">' + new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(item.cost) + (lang === 'de' ? ' im Gespräch' : ' quoted') + '</span>'
  return '<span class="pill ' + (item.when === 'now' ? 'green' : 'neutral') + '">' + (item.when === 'now' ? lang === 'de' ? 'Vor Ort' : 'On site' : lang === 'de' ? 'Planung' : 'Planner') + '</span>'
}

function reminder(item) {
  return '<article class="reminder"><span class="reminder-icon ' + (item.when === 'planner' ? 'warm' : '') + '">' + icon(item.icon) + '</span><div class="reminder-copy"><div class="row-title"><h3>' + escape(item.title.en) + '</h3>' + orderTag(item) + '</div><p>' + escape(item.description.en) + '</p></div>' +
    '<button class="icon-button" type="button" aria-label="Open ' + escape(item.title.en) + '" data-action="reminder" data-id="' + escape(item.id) + '">' + icon('chevron-right') + '</button></article>'
}

function overview() {
  const resolved = result.items.filter(item => item.status === 'filled').length
  const count = result.items.filter(item => item.type !== 'Signature').length
  const onsite = result.actions.filter(item => item.when === 'now').length
  const selected = result.actions.find(item => item.role)
  const stats = [
    ['list-checks', resolved + '<span> / ' + count + '</span>', 'Checklist fields filled', 'checklist'],
    ['camera', state.photos.length, 'Photos captured', 'photos'],
    ['triangle-alert', onsite, 'On-site follow-ups', 'priorities'],
  ]
  return '<section class="hero ' + (state.hero ? 'has-image' : '') + '">' +
    (state.hero ? '<img class="hero-photo" src="' + escape(state.hero) + '" alt="Exterior of the example home">' : '') +
    '<div class="hero-content"><div class="hero-status"><i></i>' + (recording ? 'Recording in progress' : state.sample ? 'Example visit' : 'In progress') + '</div>' +
    '<h1>' + escape(state.name) + '</h1><p>' + icon('map-pin') + escape(state.place) + '</p>' +
    '<div class="hero-actions">' + action(recording ? 'stop' : 'record', recording ? 'Stop recording' : 'Start recording', recording ? 'square' : 'mic', 'bright', busy ? 'disabled' : '') + action('photo', 'Add photo', 'camera', 'hero-secondary') + '</div></div></section>' +
    (busy ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    '<section class="stats" aria-label="Visit progress">' + stats.map(([glyph,value,label,target]) => '<a class="stat" href="#' + target + '">' + icon(glyph) + '<div><b>' + value + '</b><small>' + label + '</small></div>' + icon('arrow-up-right','stat-arrow') + '</a>').join('') + '</section>' +
    '<details class="panel visit-brief"><summary>' + icon('clipboard-list') + '<strong>Planner summary</strong><span>' + result.actions.filter(item => item.when === 'planner').length + ' planning follow-ups</span>' + icon('chevron-down') + '</summary>' +
    '<div><p>' + escape([result.facts.house, result.facts.customer].filter(Boolean).join(' · ') || 'Property and customer goals are awaiting confirmation.') + '</p>' +
    '<ul>' + result.actions.slice(0,3).map(item => '<li>' + escape(item.title.en) + '</li>').join('') + '</ul>' +
    '<a href="#handover">Open full handover ' + icon('arrow-up-right') + '</a></div></details>' +
    '<div class="overview-grid"><section class="panel" id="priorities">' + cardHead('Before you leave','Follow-ups ordered by quoted cost and on-site impact.', '<span class="pill dark">' + result.actions.length + ' open</span>') +
    (result.actions.length ? '<div class="list">' + result.actions.map(reminder).join('') + '</div>' : '<p class="empty">All visit follow-ups are resolved.</p>') + '</section>' +
    '<div class="side-stack"><section class="panel quick-guide">' + cardHead('Photo guide','See what the planner needs to read.') +
    (selected ? '<button class="guide-link" type="button" data-action="guide" data-role="' + selected.role + '"><img src="/photo/' + boot.guide[selected.role].image + '" alt=""><div><strong>' + escape(boot.guide[selected.role].title) + '</strong><small>View example</small></div>' + icon('arrow-up-right') + '</button>' : '<p class="empty">You can find capture examples in Photos.</p>') + '</section>' +
    '<section class="panel conversation">' + cardHead('Conversation', state.segments.length + ' transcript entries') +
    (recordingUrl ? '<audio controls src="' + escape(recordingUrl) + '"></audio>' : '') +
    action('transcript', 'Open transcript', 'file-text', 'outline full') +
    (recording && result.actions.some(item => item.when === 'now') ? action('next-question', 'Read next follow-up', 'volume-2', 'outline full') : '') + '</section></div></div>'
}

function evidence(item) {
  if (!item) return ''
  return '<div class="evidence">' + icon(item.kind === 'photo' ? 'image' : item.kind === 'manual' ? 'pencil' : 'quote') +
    '<div><b>' + escape(item.label) + '</b>' + (item.quote ? '<p>“' + escape(item.quote) + '”</p>' : '') +
    (item.url ? '<img src="' + escape(item.url) + '" alt="' + escape(item.label) + '">' : '') + '</div></div>'
}

function checklist() {
  const status = { filled: 'green', missing: 'neutral', conflict: 'amber', 'needs human': 'amber' }
  const sections = new Map()
  for (const item of result.items) {
    if (filter === 'review' && (item.status === 'filled' || item.type === 'Signature')) continue
    const name = item.block + ' · ' + item.section
    sections.set(name, [...(sections.get(name) || []), item])
  }
  return pageHead('Checklist','Review answers, evidence, and items to confirm.') +
    '<div class="segmented" aria-label="Checklist filter">' + action('filter-all','All fields',null,filter === 'all' ? 'selected' : '') +
    action('filter-review','Needs review',null,filter === 'review' ? 'selected' : '') + '</div>' +
    '<div class="checklist">' + [...sections].map(([name,items]) => '<section class="panel"><div class="check-heading"><h2>' + escape(name) + '</h2><span>' + items.length + ' fields</span></div>' +
    items.map(item => '<details class="check-item"><summary><span><b>' + escape(item.title) + '</b><small>' + escape(item.values.join(', ') || (item.type === 'Signature' ? 'Awaiting signature' : 'No answer yet')) + '</small></span><span class="pill ' + status[item.status] + '">' + item.status + '</span>' + icon('chevron-down') + '</summary>' +
      '<div class="check-body">' + item.evidence.map(evidence).join('') + (item.confidence != null && item.type !== 'Image' ? '<p class="muted">Confidence: ' + Math.round(item.confidence * 100) + '%</p>' : '') +
      (['Image','Signature'].includes(item.type) ? '' : action('edit', 'Correct answer', 'pencil', 'outline', 'data-id="' + item.id + '"')) + '</div></details>').join('') + '</section>').join('') + '</div>'
}

function photos() {
  return pageHead('Photos','Check image quality and capture the evidence the planner needs.', action('photo','Add photo','camera','primary')) +
    (busy ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    '<section class="photo-grid">' + (state.photos.length ? state.photos.map(image => '<article class="panel photo-card"><img src="' + escape(image.url) + '" alt="' + escape(image.name) + '"><div><h2>' + escape(image.name) + '</h2>' +
      '<p class="muted">' + (image.quality?.length ? escape(image.quality[0].en) : image.unverified ? 'Awaiting a photo-slot assignment.' : 'Available as checklist evidence.') + '</p>' +
      action('photo-detail', image.quality?.length ? 'Review photo' : 'Photo details', 'arrow-up-right', 'outline', 'data-id="' + escape(image.id) + '"') + '</div></article>').join('') : '<p class="empty">Add your first site photo to start the evidence library.</p>') +
    '</section><section class="panel guide-panel">' + cardHead('Capture examples','Choose a subject to see a reference photo.') + '<div class="guide-grid">' +
    Object.entries(boot.guide).map(([id, entry]) => '<button type="button" data-action="guide" data-role="' + id + '">' + icon('camera') + '<span>' + escape(entry.title) + '</span>' + icon('chevron-right') + '</button>').join('') +
    '</div></section>'
}

function handover() {
  const de = language === 'de'
  const title = de ? 'Übergabe an die Planung' : 'Planner handover'
  const risks = result.actions.filter(item => item.when === 'planner').slice(0,3)
  const pending = result.actions.filter(item => item.when === 'now')
  const f = result.facts
  const labels = de ? ['Gebäude','Kundenwünsche','Dach','Projektrisiken','Offene Punkte','Zusagen aus dem Gespräch'] : ['Property','Customer goals','Roof','Top planning risks','Still to confirm','Consultant promises']
  const knownHouse = { 'detached house': 'Einfamilienhaus', 'terraced house': 'Reihenhaus', 'semi-detached house': 'Doppelhaushälfte' }
  const translatedGoals = [
    [/\b(?:solar|pv)\b/i,'Photovoltaik'], [/\bheat pump\b/i,'Wärmepumpe'], [/\bbattery\b/i,'Batteriespeicher'],
  ].filter(([pattern]) => pattern.test(f.customer ?? '')).map(([,label]) => label)
  if (f.wallbox?.value === 'Yes') translatedGoals.push('Wallbox')
  const tileLabels = { 'Beaver tail': 'Biberschwanzziegel', 'Frankfurt pan tile': 'Frankfurter Pfanne', 'Pantile':'Hohlpfanne', 'Flat tile':'Flachziegel' }
  const roofMaterial = { 'Clay appearance': 'vermutlich Ton', 'Concrete appearance': 'vermutlich Beton' }
  const fallback = de ? 'Noch offen' : 'Awaiting confirmation'
  const brief = [
    de ? knownHouse[f.house?.toLowerCase()] || f.house : f.house,
    de ? translatedGoals.join(', ') || f.customer : f.customer,
    [de ? tileLabels[f.tile.value] || f.tile.value : f.tile.value, f.pitch.value, de ? roofMaterial[f.roof] || f.roof : f.roof].filter(Boolean).join(' · '),
  ]
  return pageHead(title, escape(state.name) + ' · ' + escape(state.place), '<div class="segmented" aria-label="Handover language">' +
    action('en','English',null,!de ? 'selected' : '', 'aria-pressed="' + !de + '"') + action('de','Deutsch',null,de ? 'selected' : '', 'aria-pressed="' + de + '"') + '</div>') +
    '<div lang="' + language + '"><section class="panel handover-card">' + cardHead(de ? 'Besuchsübersicht' : 'Visit summary', de ? 'Für die Planung und Angebotserstellung.' : 'For design and offer preparation.') +
    '<dl class="brief">' + brief.map((value,i) => '<div><dt>' + labels[i] + '</dt><dd>' + escape(value || fallback) + '</dd></div>').join('') + '</dl></section>' +
    '<div class="handover-grid">' + [[risks,3], [pending,4]].map(([list,i]) => '<section class="panel handover-card"><h2>' + labels[i] + '</h2>' +
      (list.length ? list.map(item => '<div class="summary-row"><div class="row-title"><b>' + escape(item.title[language]) + '</b>' + orderTag(item, language) + '</div><p>' + escape(item.description[language]) + '</p></div>').join('') : '<p class="muted">' + (de ? 'Keine offenen Punkte.' : 'No open items.') + '</p>') + '</section>').join('') +
    '</div><section class="panel handover-card"><h2>' + labels[5] + '</h2>' + (result.promises.length ? result.promises.map(evidence).join('') : '<p class="muted">' + (de ? 'Keine Zusagen erfasst.' : 'No commitments captured.') + '</p>') + '</section></div>'
}

function evaluationPage() {
  const report = modelEvaluation || evaluation
  return pageHead('Evaluation','Compare extracted answers with the expected checklist.', boot.connected ? action('evaluate-model','Run model simulation','flask-conical','primary', busy ? 'disabled' : '') : '') +
    (busy ? '<div class="inline-status" role="status">' + escape(busy) + '</div>' : '') +
    (!report ? '<p class="empty">Loading the visit suite…</p>' : '<div class="handover-grid">' +
    report.suites.map(suite => '<section class="panel handover-card"><h2>' + escape(suite.label) + '</h2><p class="metric">' +
      Math.round(100 * suite.correct / suite.fields) + '%</p><p class="muted">' + suite.correct + ' / ' + suite.fields + ' field checks across ' + suite.visits + ' visits</p><h3>Confidence calibration</h3>' +
      '<div class="chart-key"><i></i> Predicted <i></i> Observed</div>' +
      suite.calibration.map(bin => '<div class="chart-row"><span>' + Math.round(bin.min * 100) + '–' + Math.round(bin.max * 100) + '% · n=' + bin.count + '</span><div><div class="bar predicted" style="--width:' + (bin.predicted * 100) + '%">' + Math.round(bin.predicted * 100) + '%</div><div class="bar observed" style="--width:' + (bin.observed * 100) + '%">' + Math.round(bin.observed * 100) + '%</div></div></div>').join('') +
      (suite.misses.length ? '<details><summary>' + suite.misses.length + ' missed field' + (suite.misses.length === 1 ? '' : 's') + '</summary><ul>' +
        suite.misses.map(miss => '<li>' + escape(miss.visit + ' · ' + miss.field + ' · expected ' + (miss.expected ?? 'no answer') + ', got ' + (miss.actual ?? 'no answer')) + '</li>').join('') + '</ul></details>' : '') +
      '</section>').join('') + '</div><p class="evaluation-note">These fixtures use pre-labelled sample images. The chart measures scored answers on this suite. It does not validate image recognition or establish production calibration.</p>' +
      '<section class="panel handover-card"><h2>Example simulated transcript</h2>' + report.sample.map(segment => '<p><b>' + escape(segment.speaker) + '</b> ' + escape(segment.text) + '</p>').join('') + '</section>')
}

function modal(title, body) {
  dialog.innerHTML = '<div class="dialog-head"><h2>' + title + '</h2><button type="button" class="icon-button" aria-label="Close dialog" data-action="close">' + icon('x') + '</button></div>' + body
  if (!dialog.open) dialog.showModal()
}

function showGuide(id) {
  const entry = boot.guide[id]
  if (!entry) return
  modal(escape(entry.title), '<img class="guide-example" src="/photo/' + entry.image + '" alt="Example ' + escape(entry.title) + ' photo"><p class="muted">' + escape(entry.hint) + '</p><div class="dialog-actions">' +
    action('photo','Capture photo','camera','primary','data-role="' + id + '"') +
    (state.sample ? action('sample-retake','Use sample retake','image','outline','data-role="' + id + '"') : '') + '</div>')
}

function showTranscript() {
  const options = '<div class="dialog-actions">' + action('upload-transcript','Import file','upload','outline') +
    [1,2,3].map(id => action('sample-transcript','Sample ' + id,null,'outline','data-id="' + id + '"')).join('') + '</div>'
  const text = state.segments.map(segment => segment.speaker + ': ' + segment.text).join('\n')
  modal('Conversation transcript', '<p class="muted">Import a Reonic transcript or paste notes with one speaker per line.</p>' + options +
    '<form id="transcript-form"><label class="field">Transcript<textarea name="transcript" rows="9" placeholder="Homeowner: We would like solar and a wallbox.">' + escape(text) + '</textarea></label><button class="btn primary" type="submit">Analyze transcript</button></form>')
}

function focusRole(nextRole) {
  role = nextRole || ''
  if (dialog.open) dialog.close()
  $('#photo-input').click()
}

async function analyzeTranscript(segments) {
  state.segments = segments
  state.extracted = null
  save()
  if (!boot.connected || !segments.length) return render()
  const visitId = state.id
  busy = 'Analyzing transcript…'
  render()
  try {
    const extraction = await request('/api/analyze-transcript', { segments })
    if (state.id === visitId && state.segments === segments) state.extracted = extraction
  } catch (error) {
    notify(error.message + ' Local transcript analysis is available.')
  } finally {
    busy = ''
    save()
    render()
  }
}

function updateTimer() {
  if (!recording) return
  const elapsed = Math.floor((Date.now() - startedAt) / 1000)
  const display = String(Math.floor(elapsed / 60)).padStart(2,'0') + ':' + String(elapsed % 60).padStart(2,'0')
  document.querySelectorAll('[data-timer]').forEach(element => { element.textContent = display })
}

async function startRecording() {
  if (recording || busy) return
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    return notify('Microphone capture requires a supported browser on localhost or HTTPS.')
  }
  const visitId = state.id
  const live = $('#live-captions')?.checked
  let stream
  busy = 'Waiting for microphone permission…'
  render()
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const media = new MediaRecorder(stream)
    recorder = media
    const chunks = []
    const visitSegments = state.segments.length
    media.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data) })
    media.addEventListener('stop', async () => {
      stream.getTracks().forEach(track => track.stop())
      const audio = new Blob(chunks, { type: media.mimeType || chunks[0]?.type || 'audio/webm' })
      if (recordingUrl) URL.revokeObjectURL(recordingUrl)
      recordingUrl = URL.createObjectURL(audio)
      if (state.id !== visitId) return
      let segments = state.segments
      try {
        if (boot.connected && segments.length === visitSegments && audio.size) {
          busy = 'Transcribing recording…'
          render()
          const { text } = await request('/api/transcribe', audio)
          segments = [...segments, ...parseTranscript(text)]
        }
        if (state.id === visitId) await analyzeTranscript(segments)
      } catch (error) {
        notify(error.message + ' The recording is still available for playback.')
      } finally {
        busy = ''
        render()
      }
    })
    startedAt = Date.now()
    media.start()
    recording = true
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (live && Recognition) {
      recognition = new Recognition()
      recognition.continuous = true
      recognition.interimResults = false
      recognition.lang = $('#record-language')?.value || 'en-GB'
      recognition.onresult = event => {
        if (!recording || state.id !== visitId) return
        const newLines = Array.from(event.results).slice(event.resultIndex).filter(result => result.isFinal)
        if (!newLines.length) return
        state.segments = [...state.segments, ...newLines.map(result => ({ speaker:'Unidentified speaker', timeSeconds:(Date.now()-startedAt)/1000, text:result[0].transcript }))]
        state.extracted = null
        save()
        render()
      }
      recognition.onerror = () => notify('Live captions are unavailable. Audio is still recording.')
      try { recognition.start() } catch { notify('Live captions did not start. Audio is still recording.') }
    }
    dialog.close()
    timer = setInterval(updateTimer, 1000)
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop())
    notify(error.message || 'Unable to start the microphone.')
  } finally {
    busy = ''
    render()
  }
}

function stopRecording() {
  if (!recording) return
  recording = false
  recognition?.stop()
  recognition = null
  clearInterval(timer)
  busy = 'Saving recording…'
  recorder.stop()
  render()
}

async function photoData(file) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1440 / Math.max(image.width,image.height))
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.drawImage(image,0,0,canvas.width,canvas.height)
    const size = 96
    const thumbnail = document.createElement('canvas')
    thumbnail.width = thumbnail.height = size
    const sample = thumbnail.getContext('2d', { willReadFrequently: true })
    sample.drawImage(canvas,0,0,size,size)
    const pixels = sample.getImageData(0,0,size,size).data
    const luminance = Array.from({ length: size * size }, (_,i) => .2126 * pixels[i*4] + .7152 * pixels[i*4+1] + .0722 * pixels[i*4+2])
    const mean = luminance.reduce((sum,x) => sum+x,0) / luminance.length
    let edges = 0
    for (let i = size + 1; i < luminance.length - size - 1; i++) {
      edges += (4*luminance[i] - luminance[i-1] - luminance[i+1] - luminance[i-size] - luminance[i+size]) ** 2
    }
    const issues = []
    if (mean < 35) issues.push({ en:'The image is very dark. Add light and retake the photo.', de:'Das Bild ist sehr dunkel. Mit mehr Licht erneut fotografieren.' })
    else if (edges / luminance.length < 16) issues.push({ en:'The image has very little detail. Focus on the subject and retake.', de:'Das Bild zeigt wenige Details. Motiv scharfstellen und erneut fotografieren.' })
    return { url: canvas.toDataURL('image/jpeg',.78), quality: issues }
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function addPhoto(file, expected) {
  const visitId = state.id
  busy = 'Checking photo…'
  render()
  try {
    const image = { ...(await photoData(file)), id: uuid(), name: file.name, role: expected, slots: [], unverified: !boot.connected }
    if (boot.connected) {
      try {
        const vision = await request('/api/analyze-photo', { image: image.url, expected: boot.guide[expected]?.field || null })
        image.role = vision.role || expected
        image.slots = vision.slots
        image.observations = vision.facts
        image.quality.push(...vision.quality)
        image.unverified = !vision.slots.length && !vision.quality.length
      } catch (error) {
        image.unverified = true
        image.slots = []
        notify(error.message + ' You can assign the photo manually.')
      }
    }
    if (visitId !== state.id) return
    state.photos = [image, ...state.photos]
    save()
    if (image.quality.length) notify(image.quality[0].en)
    else if (!image.unverified) notify('Photo added to the visit.')
    else notify('Photo added. Open Photos to assign its checklist slot.')
  } catch {
    notify('This image could not be opened. Try a JPEG, PNG or WebP file.')
  } finally {
    busy = ''
    render()
  }
}

async function loadEvaluation(useModel = false) {
  if (useModel) {
    busy = 'Generating and scoring 24 model-written visits…'
    render()
  }
  try {
    if (useModel) modelEvaluation = await request('/api/model-evaluation', {})
    else evaluation = await request('/api/evaluation')
  } catch (error) {
    notify(error.message)
  } finally {
    if (useModel) busy = ''
    if (view === 'evaluation') render()
  }
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]')
  if (!button || button.disabled || !boot) return
  const { action: kind, id, role: photoRole } = button.dataset
  if (kind === 'close') dialog.close()
  if (kind === 'new') {
    if (recording || busy) return notify('Finish the current capture first.')
    modal('New site visit', '<form id="new-form"><p class="muted">This replaces the visit currently stored on this device.</p><label class="field">Visit name<input name="name" placeholder="e.g. Weber residence" required></label><label class="field">Location<input name="place" placeholder="e.g. Munich, Germany"></label><div class="dialog-actions"><button class="btn primary">Create visit</button>' + action('reset-demo','Load demo',null,'outline') + '</div></form>')
  }
  if (kind === 'reset-demo') {
    state = blank(true)
    clearAudio()
    save()
    dialog.close()
    navigate('visit')
  }
  if (kind === 'record') {
    const supportsLive = window.SpeechRecognition || window.webkitSpeechRecognition
    modal('Start visit recording', '<p class="muted">Confirm everyone present has agreed to the recording before continuing.</p>' +
      (supportsLive ? '<label class="field inline"><input id="live-captions" type="checkbox"> Enable live captions through your browser’s speech service</label><label class="field">Spoken language<select id="record-language"><option value="en-GB">English</option><option value="de-DE">Deutsch</option></select></label>' : '') +
      (boot.connected ? '<p class="muted">If live captions are unavailable, the recording is sent to OpenAI for transcription when you stop.</p>' : '<p class="muted">The recording is available for playback on this page.</p>') +
      action('start-mic','Everyone agrees. Start recording','mic','primary'))
  }
  if (kind === 'start-mic') {
    button.disabled = true
    await startRecording()
    if (button.isConnected) button.disabled = false
  }
  if (kind === 'stop') stopRecording()
  if (kind === 'next-question') {
    const next = result.actions.find(item => item.when === 'now' && !item.role) || result.actions.find(item => item.when === 'now')
    if (next && window.speechSynthesis) {
      speechSynthesis.cancel()
      speechSynthesis.speak(new SpeechSynthesisUtterance(next.description.en))
      notify(next.description.en)
    }
  }
  if (kind === 'photo') {
    if (busy) return notify('Finish the current analysis first.')
    focusRole(photoRole)
  }
  if (kind === 'guide') showGuide(photoRole)
  if (kind === 'sample-retake') {
    const image = retakes[photoRole]
    state.photos = [image, ...state.photos.filter(photo => photo.id !== image.id)]
    save()
    dialog.close()
    render()
    notify(image.quality.length ? image.quality[0].en : 'Sample retake added. Checklist updated.')
  }
  if (kind === 'photo-detail') {
    const image = state.photos.find(photo => photo.id === id)
    if (!image) return
    const slots = boot.fields.filter(field => field.type === 'Image')
    modal(escape(image.name), '<img class="guide-example" src="' + escape(image.url) + '" alt="' + escape(image.name) + '">' +
      (image.quality?.length ? image.quality.map(issue => '<p class="muted">' + escape(issue.en) + '</p>').join('') : '') +
      '<form id="photo-form" data-id="' + escape(id) + '"><label class="field">Assign to checklist slot<select name="slot" required><option value="">Choose a slot</option>' +
      slots.map(field => '<option value="' + field.id + '">' + escape(field.title + ' · ' + field.segment) + '</option>').join('') + '</select></label>' +
      '<div class="dialog-actions"><button class="btn primary" type="submit">' + (image.quality?.length ? 'Confirm usable and assign' : 'Assign photo') + '</button>' +
      action('photo','Retake','camera','outline','data-role="' + escape(image.role) + '"') + action('remove-photo','Remove','trash-2','outline','data-id="' + escape(id) + '"') + '</div></form>')
  }
  if (kind === 'remove-photo') {
    state.photos = state.photos.filter(image => image.id !== id)
    save()
    dialog.close()
    render()
  }
  if (kind === 'reminder') {
    const item = result.actions.find(item => item.id === id)
    if (!item) return
    modal(escape(item.title.en), '<p class="muted">' + escape(item.description.en) + '</p>' + orderTag(item) + evidence(item.evidence) +
      '<div class="dialog-actions">' + (item.role ? action('guide','View photo guide','image','primary','data-role="' + item.role + '"') : action('confirm','Mark reviewed','check','primary','data-id="' + escape(id) + '"')) +
      (item.id === 'timeline' || item.id === 'person' ? action('transcript','Open transcript','file-text','outline') : '') + '</div>')
  }
  if (kind === 'confirm') {
    state.confirmed = [...new Set([...state.confirmed,id])]
    save()
    dialog.close()
    render()
  }
  if (kind === 'transcript') showTranscript()
  if (kind === 'upload-transcript') $('#transcript-input').click()
  if (kind === 'sample-transcript') {
    if (busy || recording) return notify('Finish the current capture first.')
    try {
      const { segments } = await request('/api/transcript/' + id)
      dialog.close()
      await analyzeTranscript(segments)
      notify('Sample transcript loaded.')
    } catch (error) { notify(error.message) }
  }
  if (kind === 'filter-all' || kind === 'filter-review') {
    filter = kind === 'filter-all' ? 'all' : 'review'
    render()
    document.querySelector('[data-action="' + kind + '"]')?.focus()
  }
  if (kind === 'en' || kind === 'de') {
    language = kind
    render()
    document.querySelector('[data-action="' + kind + '"]')?.focus()
  }
  if (kind === 'edit') {
    const field = result.items.find(item => item.id === id)
    if (!field) return
    const options = field.parts?.map(part => part.text) || []
    const control = options.length && field.type === 'Checkbox' ?
      options.map(option => '<label class="field inline"><input type="checkbox" name="value" value="' + escape(option) + '"' + (field.values.includes(option) ? ' checked' : '') + '>' + escape(option) + '</label>').join('') :
      options.length && field.type === 'Radio' ?
        '<label class="field">Answer<select name="value"><option value="">Use extracted evidence</option>' + options.map(option => '<option' + (field.values.includes(option) ? ' selected' : '') + '>' + escape(option) + '</option>').join('') + '</select></label>' :
        '<label class="field">Answer<textarea name="value" rows="3">' + escape(field.values[0]) + '</textarea></label>'
    modal('Correct ' + escape(field.title.toLowerCase()), '<form id="edit-form" data-id="' + id + '">' + control +
      '<div class="dialog-actions"><button class="btn primary">Save correction</button>' + (state.edits[id] ? action('reset-edit','Use extracted answer',null,'outline','data-id="' + id + '"') : '') + '</div></form>')
  }
  if (kind === 'reset-edit') {
    delete state.edits[id]
    save()
    dialog.close()
    render()
  }
  if (kind === 'evaluate-model' && !busy) await loadEvaluation(true)
})

function clearAudio() {
  if (recordingUrl) URL.revokeObjectURL(recordingUrl)
  recordingUrl = null
}

document.addEventListener('submit', async event => {
  event.preventDefault()
  const form = event.target
  const data = new FormData(form)
  if (form.id === 'new-form') {
    state = { ...blank(), name: data.get('name').trim() || 'New site visit', place: data.get('place').trim() || 'Location pending' }
    clearAudio()
    save()
    dialog.close()
    navigate('visit')
  }
  if (form.id === 'edit-form') {
    const values = data.getAll('value').map(value => value.trim()).filter(Boolean)
    if (values.length) state.edits[form.dataset.id] = values
    else delete state.edits[form.dataset.id]
    save()
    dialog.close()
    render()
  }
  if (form.id === 'photo-form') {
    const image = state.photos.find(photo => photo.id === form.dataset.id)
    image.slots = [...new Set([...(image.slots || []), data.get('slot')])]
    image.quality = []
    image.unverified = false
    save()
    dialog.close()
    render()
  }
  if (form.id === 'transcript-form') {
    if (busy || recording) return notify('Finish the current capture first.')
    dialog.close()
    const raw = data.get('transcript')
    const original = state.segments.map(segment => segment.speaker + ': ' + segment.text).join('\n')
    await analyzeTranscript(raw === original ? state.segments : parseTranscript(raw))
  }
})

$('#photo-input').addEventListener('change', async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (file) await addPhoto(file, role)
})

$('#transcript-input').addEventListener('change', async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file || busy || recording) return
  try {
    const raw = await file.text()
    const segments = /\.json$/i.test(file.name) ? JSON.parse(raw).segments : parseTranscript(raw)
    if (!Array.isArray(segments) || !segments.every(segment => typeof segment?.text === 'string' && typeof segment?.speaker === 'string')) throw new Error('Choose a Reonic transcript JSON or a plain text file.')
    dialog.close()
    await analyzeTranscript(segments)
  } catch (error) { notify(error.message) }
})

window.addEventListener('hashchange', () => {
  const target = location.hash.slice(1)
  if (target === 'priorities') {
    if (view !== 'visit') showView('visit')
    $('#priorities')?.scrollIntoView({ block: 'start' })
    return
  }
  if (tabs.some(tab => tab[0] === target)) showView(target)
})

try {
  boot = await request('/api/bootstrap')
  state = await loadSaved() || blank(true)
  render()
  if (view === 'evaluation') loadEvaluation()
} catch (error) {
  main.textContent = 'Could not load the visit. ' + error.message
  main.setAttribute('aria-busy','false')
}
