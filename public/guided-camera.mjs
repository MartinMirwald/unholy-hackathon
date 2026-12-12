const sampleWidth = 96
const sampleHeight = 72
const patchRadius = 3
let closeCamera

export function closeGuidedCamera() { closeCamera?.() }

export function cameraHint(frame, previous, anchor) {
  const { width, height, data } = frame
  let total = 0, bright = 0, difference = 0, detail = 0, count = 0
  for (let y = Math.floor(height / 5); y < height * .8; y++) {
    for (let x = Math.floor(width / 5); x < width * .8; x++) {
      const i = y * width + x, value = data[i]
      total += value
      bright += value > 248 ? 1 : 0
      detail += Math.abs(value - data[i - 1]) + Math.abs(value - data[i - width])
      if (previous) difference += Math.abs(value - previous.data[i])
      count++
    }
  }
  if (total / count < 45) return 'Add light to the subject.'
  if (bright / count > .2) return 'Bright areas may hide details. Try a different angle.'
  if (previous && difference / count > 16) return 'Hold the phone steady.'
  if (detail / count < 6) return 'Let the camera focus or add light.'
  if (anchor?.x < .36) return 'Pan left to center the subject.'
  if (anchor?.x > .64) return 'Pan right to center the subject.'
  if (anchor?.y < .32) return 'Tilt the camera up.'
  if (anchor?.y > .68) return 'Tilt the camera down.'
  return anchor ? 'Subject centered. Check that the required details are visible.' : 'Align the subject with the guide.'
}

function patch(frame, x, y) {
  if (x < patchRadius || y < patchRadius || x >= frame.width - patchRadius || y >= frame.height - patchRadius) return null
  const values = []
  for (let row = y - patchRadius; row <= y + patchRadius; row++) {
    for (let col = x - patchRadius; col <= x + patchRadius; col++) values.push(frame.data[row * frame.width + col])
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  return values.map(value => value - mean)
}

function trackedPosition(frame, target) {
  let best = { score: Infinity }, alternate = Infinity
  const points = []
  for (let dy = -8; dy <= 8; dy += 2) {
    for (let dx = -8; dx <= 8; dx += 2) {
      const x = target.x + dx, y = target.y + dy
      const values = patch(frame, x, y)
      if (!values) continue
      const score = values.reduce((sum, value, i) => sum + Math.abs(value - target.values[i]), 0) / values.length
      points.push({ x, y, score })
      if (score < best.score) best = { x, y, score }
    }
  }
  for (const point of points) if (Math.hypot(point.x - best.x, point.y - best.y) > 4) alternate = Math.min(alternate, point.score)
  return best.score < 18 && (alternate - best.score >= 3 || best.score < 1 && best.x === target.x && best.y === target.y) ? best : null
}

export function showGuidedCamera({ instructions, capture, library, native, findSubject }) {
  closeGuidedCamera()
  const opener = document.activeElement
  const dialog = document.createElement('dialog')
  dialog.className = 'guided-camera'
  dialog.setAttribute('aria-labelledby', 'guided-camera-title')
  dialog.innerHTML = '<header><h2 id="guided-camera-title">AI Camera</h2><button type="button" data-camera="close" aria-label="Close camera">×</button></header>' +
    '<div class="camera-view"><video playsinline muted autoplay aria-label="Live camera preview"></video><div class="camera-frame" aria-hidden="true"></div>' +
    '<button type="button" class="camera-target" aria-label="Track a point in the preview" disabled></button><span class="camera-marker" hidden></span></div>' +
    '<p class="camera-instructions"></p><p class="camera-hint" role="status">Opening camera…</p>' +
    '<div class="camera-actions"><button type="button" data-camera="capture" disabled>Capture photo</button>' +
    (findSubject ? '<button type="button" data-camera="find" disabled>Find subject with AI</button>' : '') +
    '<button type="button" data-camera="library">Choose from library</button><button type="button" data-camera="native">Use phone camera</button></div>'
  const video = dialog.querySelector('video')
  const view = dialog.querySelector('.camera-view')
  const hint = dialog.querySelector('.camera-hint')
  const marker = dialog.querySelector('.camera-marker')
  const tracker = dialog.querySelector('.camera-target')
  const shutter = dialog.querySelector('[data-camera="capture"]')
  const finder = dialog.querySelector('[data-camera="find"]')
  dialog.querySelector('.camera-instructions').textContent = instructions || 'Tap the subject to track its position.'
  const sample = document.createElement('canvas')
  sample.width = sampleWidth
  sample.height = sampleHeight
  const context = sample.getContext('2d', { willReadFrequently: true })
  let stream, timer, previous, target, ended = false, finding = false, lastHint

  function setHint(text) {
    if (text !== lastHint) { hint.textContent = text; lastHint = text }
  }

  function stop() {
    if (ended) return
    ended = true
    clearInterval(timer)
    stream?.getTracks().forEach(track => track.stop())
    window.removeEventListener('pagehide', stop)
    window.removeEventListener('hashchange', stop)
    document.removeEventListener('visibilitychange', onVisibility)
    dialog.remove()
    if (closeCamera === stop) closeCamera = undefined
    if (opener?.isConnected) opener.focus({ preventScroll: true })
  }

  function onVisibility() { if (document.hidden) stop() }

  function readFrame() {
    context.drawImage(video, 0, 0, sampleWidth, sampleHeight)
    const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight).data
    const luma = new Uint8Array(sampleWidth * sampleHeight)
    for (let i = 0; i < luma.length; i++) luma[i] = (pixels[4 * i] * 54 + pixels[4 * i + 1] * 183 + pixels[4 * i + 2] * 19) / 256
    return { width: sampleWidth, height: sampleHeight, data: luma }
  }

  function setTarget(frame, x, y) {
    x = Math.round(x * (frame.width - 1)); y = Math.round(y * (frame.height - 1))
    const values = patch(frame, x, y)
    if (!values || Math.max(...values) - Math.min(...values) < 25) return false
    target = { x, y, values, missed: 0 }
    return true
  }

  function preview() {
    if (ended || document.hidden || video.readyState < 2 || !video.videoWidth) return
    view.style.setProperty('--camera-ratio', video.videoWidth / video.videoHeight)
    shutter.disabled = false
    tracker.disabled = false
    const frame = readFrame()
    let anchor
    if (target) {
      const position = trackedPosition(frame, target)
      if (position) {
        Object.assign(target, position, { missed: 0 })
        anchor = { x: target.x / (frame.width - 1), y: target.y / (frame.height - 1) }
        marker.style.left = anchor.x * 100 + '%'
        marker.style.top = anchor.y * 100 + '%'
      } else if (++target.missed > 3) target = null
    }
    marker.hidden = !anchor
    if (!finding) setHint(target && !anchor ? 'Reposition the subject inside the guide.' : cameraHint(frame, previous, anchor))
    previous = frame
  }

  function frameCanvas(maximum) {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, maximum / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
    return canvas
  }

  closeCamera = stop
  window.addEventListener('pagehide', stop)
  window.addEventListener('hashchange', stop)
  document.addEventListener('visibilitychange', onVisibility)
  dialog.addEventListener('close', stop)
  dialog.addEventListener('click', async event => {
    const action = event.target.closest('[data-camera]')?.dataset.camera
    if (action === 'close') { stop(); return }
    if (action === 'library' || action === 'native') { stop(); (action === 'library' ? library : native)(); return }
    if (action === 'find' && !finding && video.readyState >= 2) {
      const frame = readFrame(), snapshot = frameCanvas(576).toDataURL('image/jpeg', .8)
      finding = true
      finder.disabled = true
      setHint('Checking a preview frame…')
      try {
        const match = await findSubject(snapshot)
        if (ended) return
        if (match?.found && setTarget(frame, match.x + match.width / 2, match.y + match.height / 2)) {
          setHint('Subject found. Follow the framing guide.')
        } else setHint('Subject unclear. Tap it in the preview to track it.')
      } catch { if (!ended) setHint('AI preview unavailable. You can still frame and capture the photo.') }
      finally {
        if (!ended) window.setTimeout(() => { if (!ended) { finding = false; finder.disabled = false } }, 1600)
      }
      return
    }
    if (action === 'capture' && video.readyState >= 2) {
      shutter.disabled = true
      clearInterval(timer)
      const fallback = frameCanvas(1920)
      let blob
      try {
        const track = stream?.getVideoTracks()[0]
        if (track && globalThis.ImageCapture) blob = await new ImageCapture(track).takePhoto()
      } catch {}
      blob ||= await new Promise(resolve => fallback.toBlob(resolve, 'image/jpeg', .92))
      if (ended) return
      if (!blob) { setHint('Could not capture a photo. Use the phone camera.'); return }
      stop()
      capture(new File([blob], 'site-photo-' + Date.now() + (blob.type === 'image/png' ? '.png' : '.jpg'), { type: blob.type || 'image/jpeg' }))
    }
  })
  tracker.addEventListener('click', event => {
    if (video.readyState < 2) return
    const rect = tracker.getBoundingClientRect()
    const x = event.detail ? (event.clientX - rect.left) / rect.width : .5
    const y = event.detail ? (event.clientY - rect.top) / rect.height : .5
    if (!setTarget(readFrame(), x, y)) { target = null; setHint('Tap a visible edge or label to track it.') }
  })
  document.body.append(dialog)
  dialog.showModal()
  void (async () => {
    try {
      const opened = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
      if (ended) { opened.getTracks().forEach(track => track.stop()); return }
      stream = opened
      video.srcObject = stream
      await video.play()
      if (ended) return
      if (finder) finder.disabled = false
      preview()
      timer = window.setInterval(preview, 180)
    } catch {
      stream?.getTracks().forEach(track => track.stop())
      if (!ended) setHint('Live camera unavailable. Use the phone camera or choose a photo from the library.')
    }
  })()
}
