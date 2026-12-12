// The guided camera: one full-screen sheet for every needed photo, in the consultant's visit and the homeowner's
// check-in. It shows a frame for the current subject (a portrait box for the meter cabinet, a small landscape box
// for the meter display, a wide box with a horizon line for the roof ...), a level from the phone's tilt sensor,
// one instruction line, a shutter, and Retake / Use on the still. A used photo goes through the caller's own
// photo pipeline (addPhoto and its verdict). An accepted photo moves on to the next needed subject.
//
// Without a camera (no getUserMedia, an insecure page, permission denied) the caller falls back to the native
// file input with capture="environment": the same list, the same pipeline, only without the frame.
//
// The pure parts (frame per subject, frame box, tilt math, level state) are exported for the unit tests.
import { getLanguage, onLanguageChange, t } from './i18n.mjs'

// One frame per subject. aspect = width / height of the box, size = share of the view it may take at most.
// straight: the photo must be taken straight on, so the camera must not point up or down either.
// level: false where the phone points at the ground (a roof tile), so no level is shown.
export const SUBJECT_FRAMES = {
  cabinet: { aspect: 0.72, size: 0.8, straight: true, level: true },
  fuse: { aspect: 0.8, size: 0.7, straight: true, level: true },
  meter: { aspect: 1.6, size: 0.72, straight: true, level: true },
  tile: { aspect: 1.25, size: 0.62, straight: false, level: false },
  roof: { aspect: 1.6, size: 0.94, straight: false, level: true, horizon: true },
  heating: { aspect: 0.7, size: 0.8, straight: true, level: true },
  heatpump: { aspect: 1.6, size: 0.94, straight: false, level: true, horizon: true },
  other: { aspect: 1, size: 0.8, straight: false, level: true },
}
// Example photo (challenge image number) per subject, for the needed-photo rows and the example dialog.
export const SUBJECT_EXAMPLES = { cabinet: 19, fuse: 20, meter: 11, tile: 0, roof: 15, heating: 39, heatpump: 13 }
// How far the phone may lean (degrees) before the frame turns amber: sideways (roll), and up or down (pitch)
// for subjects photographed straight on.
export const ROLL_LIMIT = 5
export const PITCH_LIMIT = 10

/** The frame for a subject (a guide role); an unknown subject gets a plain square. */
export const frameFor = role => SUBJECT_FRAMES[role] || SUBJECT_FRAMES.other

/** The subject's checklist slot title to its frame: the homeowner's photo items are checklist slots. */
export function subjectOfSlot(title = '') {
  const text = String(title)
  if (/meter cabinet/i.test(text)) return 'cabinet'
  if (/meter 1\.8\.0|electricity meter/i.test(text)) return 'meter'
  if (/service connection|house connection/i.test(text)) return 'fuse'
  if (/roof tile/i.test(text)) return 'tile'
  if (/roof/i.test(text)) return 'roof'
  if (/heating/i.test(text)) return 'heating'
  if (/heat pump/i.test(text)) return 'heatpump'
  return 'other'
}

/** The frame's box in a view of width × height pixels: as large as `size` allows, centred, a little above the middle. */
export function frameBox(role, width, height) {
  const frame = frameFor(role)
  let w = width * frame.size, h = w / frame.aspect
  if (h > height * frame.size) { h = height * frame.size; w = h * frame.aspect }
  const x = (width - w) / 2, y = Math.max(0, (height - h) / 2 - height * 0.04)
  return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) }
}

const deg = radians => radians * 180 / Math.PI
const wrap = angle => ((angle + 180) % 360 + 360) % 360 - 180

/**
 * The phone's lean from a deviceorientation event (beta, gamma in degrees) and the screen's orientation angle.
 * roll: rotation of the picture around the camera axis (0 = the picture's edges are level), pitch: how far the
 * camera points up (+) or down (-) from the horizon. flat: the phone lies nearly flat, so roll means nothing.
 * Up in the phone's own axes (x right, y to the top edge, z out of the screen) is (-sinγ·cosβ, sinβ, cosγ·cosβ).
 */
export function tiltFrom(beta, gamma, screenAngle = 0) {
  if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return null
  const b = beta * Math.PI / 180, g = gamma * Math.PI / 180
  const up = [-Math.sin(g) * Math.cos(b), Math.sin(b), Math.cos(g) * Math.cos(b)]
  const roll = wrap(deg(Math.atan2(up[0], up[1])) - (Number(screenAngle) || 0))
  // The rear camera looks along -z: it points above the horizon when the screen faces down a little (up.z < 0).
  const pitch = deg(Math.asin(Math.max(-1, Math.min(1, -up[2]))))
  return { roll: Math.round(roll * 10) / 10, pitch: Math.round(pitch * 10) / 10, flat: Math.abs(up[2]) > 0.8 }
}

/** 'level' (green), 'tilted' (amber), 'free' (no level for this subject) or 'unknown' (no sensor reading yet). */
export function levelState(tilt, role) {
  const frame = frameFor(role)
  if (!frame.level) return 'free'
  if (!tilt) return 'unknown'
  if (tilt.flat) return frame.straight ? 'tilted' : 'free'
  if (Math.abs(tilt.roll) > ROLL_LIMIT) return 'tilted'
  if (frame.straight && Math.abs(tilt.pitch) > PITCH_LIMIT) return 'tilted'
  return 'level'
}

// Live hint: a small grayscale frame of the video, sampled every HINT_EVERY ms, checked for light, steadiness,
// glare and detail (ported from cameraHint in guided-camera.mjs). Pure: frame = { width, height, data } with one
// luma byte per pixel; previous = the frame before (or null). Returns an i18n key, or '' when the view is fine.
export const HINT_EVERY = 400
export const HINT_SIZE = { width: 96, height: 72 }
export function liveHint(frame, previous) {
  const { width, height, data } = frame || {}
  if (!width || !height || !data) return ''
  let total = 0, bright = 0, difference = 0, detail = 0, count = 0
  const same = previous && previous.width === width && previous.height === height
  for (let y = Math.max(1, Math.floor(height / 5)); y < height * 0.8; y++) {
    for (let x = Math.max(1, Math.floor(width / 5)); x < width * 0.8; x++) {
      const i = y * width + x, value = data[i]
      total += value
      if (value > 248) bright++
      detail += Math.abs(value - data[i - 1]) + Math.abs(value - data[i - width])
      if (same) difference += Math.abs(value - previous.data[i])
      count++
    }
  }
  if (!count) return ''
  if (total / count < 45) return 'cam.hint.dark'
  if (bright / count > 0.2) return 'cam.hint.glare'
  if (same && difference / count > 16) return 'cam.hint.steady'
  if (detail / count < 6) return 'cam.hint.focus'
  return ''
}

/** True where the live camera can work: a secure page with getUserMedia. Otherwise use the file input. */
export function cameraSupported(scope = globalThis) {
  return Boolean(scope.isSecureContext !== false && scope.navigator?.mediaDevices?.getUserMedia)
}

/** The next needed subject after `current`, in list order and wrapping around; null when all are done. */
export function nextSubject(list, current) {
  const index = list.findIndex(item => item.id === current)
  const order = [...list.slice(index + 1), ...list.slice(0, Math.max(0, index))]
  return order.find(item => !item.done)?.id || null
}

/** The list of needed photos under the capture button: each row is status only; a tap shows the example. */
export function neededList(rows, { icon, escape, label, itemClass = '' }) {
  const mark = row => row.state === 'done' ? 'circle-check' : row.state === 'warn' ? 'triangle-alert' : row.state === 'now' ? 'circle-dot' : 'circle'
  return '<ul class="need-list" aria-label="' + escape(label) + '">' + rows.map(row =>
    '<li class="need ' + (itemClass ? itemClass + ' ' : '') + row.state + '"><button type="button" class="need-row" ' + (row.attrs || '') + ' aria-label="' + escape(row.aria || row.title) + '">' +
    (row.image != null ? '<img src="/photo/' + row.image + '" alt="" loading="lazy">' : '<span class="need-img"></span>') +
    '<span class="need-text"><b>' + escape(row.title) + '</b><small>' + escape(row.note) + '</small></span>' +
    '<span class="need-mark">' + icon(mark(row)) + '</span></button></li>').join('') + '</ul>'
}

// ---- The sheet (browser only) ----

let sheet = null
let orientationAsked = false

/** Ask iOS for the tilt sensor. Must run inside the tap itself, so camera buttons carry data-camera. */
export function askOrientation() {
  if (orientationAsked) return
  orientationAsked = true
  const ask = globalThis.DeviceOrientationEvent?.requestPermission
  if (typeof ask === 'function') { try { ask.call(globalThis.DeviceOrientationEvent).catch(() => {}) } catch {} }
}
if (globalThis.document) document.addEventListener('click', event => { if (event.target.closest?.('[data-camera]')) askOrientation() }, true)

/**
 * Open the camera sheet.
 * options.subjects(): [{ id, role, title, line, done }] in order, read fresh after every photo.
 * options.start: the subject id to begin with (default: the first one not done).
 * options.onPhoto(file, subject): runs the photo pipeline; resolves { advance, message, tone } where tone is
 *   'good', 'warn' or 'bad'. advance = the photo counts, go on to the next needed subject.
 * options.pick(current): optional, the next subject id after an accepted photo (the check-in decides itself).
 * options.switchable: the person may switch the subject in the sheet (the consultant).
 * options.onFallback(subject): the camera could not start; open the native file input instead.
 * options.lang(): the language of the sheet (the check-in has its own).
 */
export async function openCamera(options) {
  if (sheet) closeCamera()
  const icon = options.icon
  const lang = () => options.lang?.() || getLanguage()
  const say = (key, vars) => t(key, vars, lang())
  const list = () => options.subjects()
  const first = list().find(item => !item.done)?.id || list()[0]?.id
  const me = { current: list().some(item => item.id === options.start) ? options.start : first, phase: 'live', result: null, nextChip: '', tilt: null, stream: null, still: null, file: null, timers: [] }
  sheet = me
  const root = document.createElement('div')
  root.className = 'cam'
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.innerHTML = '<video class="cam-video" playsinline muted autoplay></video><img class="cam-still" alt="" hidden><div class="cam-frame" aria-hidden="true"><i></i><i></i><i></i><i></i><span class="cam-horizon"></span></div>' +
    '<div class="cam-ui"></div>'
  me.root = root
  me.video = root.querySelector('.cam-video')
  me.still = root.querySelector('.cam-still')
  me.frame = root.querySelector('.cam-frame')
  me.ui = root.querySelector('.cam-ui')
  document.body.appendChild(root)
  document.body.classList.add('cam-open')
  me.subject = () => list().find(item => item.id === me.current) || list()[0]

  const place = () => {
    const subject = me.subject()
    // Between the instruction lines at the top and the shutter at the bottom.
    const above = [...me.ui.querySelectorAll('.cam-top, .cam-line, .cam-level, .cam-hint')].reduce((low, node) => Math.max(low, node.getBoundingClientRect().bottom), 0)
    const below = me.ui.querySelector('.cam-bottom')?.getBoundingClientRect().top || root.clientHeight - 120
    const top = above + 14, room = Math.max(120, Math.min(below, root.clientHeight - 110) - 14 - top)
    const box = frameBox(subject?.role, root.clientWidth, room)
    Object.assign(me.frame.style, { left: box.x + 'px', top: (box.y + top) + 'px', width: box.width + 'px', height: box.height + 'px' })
    me.frame.classList.toggle('horizon', Boolean(frameFor(subject?.role).horizon))
  }
  const levelLine = () => {
    const state = levelState(me.tilt, me.subject()?.role)
    me.frame.dataset.level = state
    const line = me.ui.querySelector('.cam-level')
    if (!line) return
    line.dataset.level = state
    line.textContent = state === 'tilted' ? say('cam.tilted') : state === 'level' ? say('cam.level') : ''
  }
  const draw = () => {
    const subject = me.subject()
    const items = list()
    const index = items.findIndex(item => item.id === me.current)
    const done = options.count ? options.count().done : items.filter(item => item.done).length
    root.setAttribute('aria-label', say('cam.title', { title: subject?.title || '' }))
    me.video.hidden = me.phase !== 'live' && me.phase !== 'error'
    me.still.hidden = me.phase === 'live' || me.phase === 'error'
    // The frame guides the live view only; on the still the photo speaks for itself.
    me.frame.hidden = me.phase !== 'live'
    const switcher = options.switchable && items.length > 1
      ? '<button type="button" class="cam-round" data-cam="prev" aria-label="' + say('cam.prev') + '">' + icon('chevron-left') + '</button>' : ''
    const switcherNext = options.switchable && items.length > 1
      ? '<button type="button" class="cam-round" data-cam="next" aria-label="' + say('cam.next') + '">' + icon('chevron-right') + '</button>' : ''
    const top = '<div class="cam-top"><button type="button" class="cam-round" data-cam="close" aria-label="' + say('cam.close') + '">' + icon('x') + '</button>' +
      '<div class="cam-subject">' + switcher + '<div><b>' + esc(subject?.title || '') + '</b><small>' + say('cam.count', { n: done, total: options.count ? options.count().total : items.length }) + (index >= 0 && subject?.done ? ' · ' + say('cam.alreadyDone') : '') + '</small></div>' + switcherNext + '</div></div>'
    const line = '<p class="cam-line">' + esc(subject?.line || '') + '</p><p class="cam-level" aria-live="polite"></p>' +
      '<p class="cam-hint" aria-live="polite">' + (me.phase === 'live' && me.hint ? esc(say(me.hint)) : '') + '</p>'
    const chip = me.nextChip ? '<p class="cam-chip" role="status">' + icon('arrow-right') + esc(me.nextChip) + '</p>' : ''
    let bottom = ''
    if (me.phase === 'live' || me.phase === 'starting') {
      bottom = '<div class="cam-bottom"><span></span><button type="button" class="cam-shutter" data-cam="shoot" aria-label="' + say('cam.shoot') + '"' + (me.phase === 'starting' ? ' disabled' : '') + '><i></i></button><span></span></div>'
    } else if (me.phase === 'still') {
      bottom = '<div class="cam-bottom cam-choose"><button type="button" class="btn outline cam-btn" data-cam="retake">' + icon('rotate-ccw') + '<span>' + say('cam.retake') + '</span></button>' +
        '<button type="button" class="btn primary cam-btn" data-cam="use">' + icon('check') + '<span>' + say('cam.use') + '</span></button></div>'
    } else if (me.phase === 'checking') {
      bottom = '<div class="cam-bottom"><p class="cam-wait" role="status">' + icon('loader-circle') + '<span>' + say('cam.checking') + '</span></p></div>'
    } else if (me.phase === 'result') {
      const result = me.result
      bottom = '<div class="cam-result ' + result.tone + '" role="status">' + icon(result.tone === 'good' ? 'circle-check' : 'triangle-alert') + '<p>' + esc(result.message) + '</p></div>' +
        '<div class="cam-bottom cam-choose">' + (result.advance ? '' : '<button type="button" class="btn outline cam-btn" data-cam="close">' + icon('list-checks') + '<span>' + say(options.decideLabel || 'cam.decide') + '</span></button>' +
        '<button type="button" class="btn primary cam-btn" data-cam="again">' + icon('camera') + '<span>' + say('cam.again') + '</span></button>') + '</div>'
    } else if (me.phase === 'error') {
      bottom = '<div class="cam-result bad" role="alert">' + icon('camera-off') + '<p>' + say('cam.noCamera') + '</p></div><div class="cam-bottom cam-choose">' +
        '<button type="button" class="btn outline cam-btn" data-cam="close">' + icon('x') + '<span>' + say('cam.close') + '</span></button>' +
        '<button type="button" class="btn primary cam-btn" data-cam="fallback">' + icon('camera') + '<span>' + say('cam.phoneCamera') + '</span></button></div>'
    }
    me.ui.innerHTML = top + line + chip + bottom
    levelLine()
    place()
  }
  me.draw = draw

  const live = () => { me.phase = 'live'; me.still.removeAttribute('src'); me.hint = ''; me.previous = null; draw() }
  // Live hint: every HINT_EVERY ms a small grayscale frame, only while the live view shows.
  const sample = document.createElement('canvas')
  sample.width = HINT_SIZE.width; sample.height = HINT_SIZE.height
  const sampleContext = sample.getContext('2d', { willReadFrequently: true })
  const hintTick = () => {
    if (sheet !== me || me.phase !== 'live' || document.hidden || me.video.readyState < 2 || !me.video.videoWidth || !sampleContext) return
    let frame
    try {
      sampleContext.drawImage(me.video, 0, 0, sample.width, sample.height)
      const pixels = sampleContext.getImageData(0, 0, sample.width, sample.height).data
      const data = new Uint8Array(sample.width * sample.height)
      for (let i = 0; i < data.length; i++) data[i] = (pixels[4 * i] * 54 + pixels[4 * i + 1] * 183 + pixels[4 * i + 2] * 19) >> 8
      frame = { width: sample.width, height: sample.height, data }
    } catch { return }
    const key = liveHint(frame, me.previous)
    me.previous = frame
    if (key === me.hint) return
    me.hint = key
    const node = me.ui.querySelector('.cam-hint')
    if (node) node.textContent = key ? say(key) : ''
  }
  me.hintTimer = setInterval(hintTick, HINT_EVERY)
  const shoot = async () => {
    const video = me.video
    if (!video.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth; canvas.height = video.videoHeight
    canvas.getContext('2d').drawImage(video, 0, 0)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92))
    if (!blob || sheet !== me) return
    const subject = me.subject()
    me.file = new File([blob], 'camera-' + (subject?.role || 'photo') + '-' + Date.now() + '.jpg', { type: 'image/jpeg' })
    if (me.stillUrl) URL.revokeObjectURL(me.stillUrl)
    me.stillUrl = URL.createObjectURL(blob)
    me.still.src = me.stillUrl
    me.nextChip = ''
    me.phase = 'still'
    draw()
  }
  const use = async () => {
    const subject = me.subject()
    const file = me.file
    if (!file || !subject) return
    me.phase = 'checking'; draw()
    let result
    try { result = await options.onPhoto(file, subject) } catch (error) { console.warn(error); result = null }
    if (sheet !== me) return
    me.result = result || { advance: false, tone: 'bad', message: say('cam.failed') }
    me.phase = 'result'
    draw()
    if (!me.result.advance) return
    // Accepted: a moment to read the verdict, then the next needed subject with a "Next: ..." chip.
    me.timers.push(setTimeout(() => {
      if (sheet !== me) return
      const next = options.pick ? options.pick(me.current) : nextSubject(list(), me.current)
      if (!next) return closeCamera()
      me.current = next
      me.nextChip = options.nextText ? options.nextText() : say('cam.nextChip', { title: me.subject()?.title || '' })
      live()
      me.timers.push(setTimeout(() => { if (sheet === me && me.nextChip) { me.nextChip = ''; const chip = me.ui.querySelector('.cam-chip'); if (chip) chip.remove() } }, 3500))
    }, 1400))
  }
  const step = by => {
    const items = list()
    const index = items.findIndex(item => item.id === me.current)
    me.current = items[(index + by + items.length) % items.length]?.id
    me.nextChip = ''
    live()
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('[data-cam]')
    if (!button || button.disabled) return
    const kind = button.dataset.cam
    if (kind === 'close') return closeCamera()
    if (kind === 'shoot') return void shoot()
    if (kind === 'retake' || kind === 'again') return live()
    if (kind === 'use') return void use()
    if (kind === 'prev') return step(-1)
    if (kind === 'next') return step(1)
    if (kind === 'fallback') { const subject = me.subject(); closeCamera(); return options.onFallback?.(subject) }
  })
  me.keys = event => { if (event.key === 'Escape') closeCamera() }
  document.addEventListener('keydown', me.keys)
  me.resize = () => place()
  addEventListener('resize', me.resize)
  me.orient = event => {
    me.tilt = tiltFrom(event.beta, event.gamma, screen.orientation?.angle ?? globalThis.orientation ?? 0)
    levelLine()
  }
  addEventListener('deviceorientation', me.orient)
  me.stopLang = onLanguageChange(() => draw())
  me.onClose = options.onClose

  me.phase = 'starting'
  draw()
  root.querySelector('[data-cam="close"]')?.focus()
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } })
    if (sheet !== me) { stream.getTracks().forEach(track => track.stop()); return }
    me.stream = stream
    me.video.srcObject = stream
    await me.video.play().catch(() => {})
    if (!me.video.videoWidth) await new Promise(resolve => { me.video.addEventListener('loadedmetadata', resolve, { once: true }); me.timers.push(setTimeout(resolve, 4000)) })
    if (sheet !== me) return
    live()
  } catch (error) {
    console.warn('camera', error)
    if (sheet !== me) return
    me.phase = 'error'
    draw()
  }
}

/** Close the sheet: stop the camera, the sensors and the timers. */
export function closeCamera() {
  const me = sheet
  if (!me) return
  sheet = null
  me.timers.forEach(clearTimeout)
  clearInterval(me.hintTimer)
  me.stream?.getTracks().forEach(track => track.stop())
  if (me.stillUrl) URL.revokeObjectURL(me.stillUrl)
  removeEventListener('resize', me.resize)
  removeEventListener('deviceorientation', me.orient)
  document.removeEventListener('keydown', me.keys)
  me.stopLang?.()
  me.root.remove()
  document.body.classList.remove('cam-open')
  me.onClose?.()
}

/** Is the sheet open (the app does not redraw under it then). */
export const cameraOpen = () => Boolean(sheet)

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
