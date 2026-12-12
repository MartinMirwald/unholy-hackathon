import { assertSurvey, confirmEvidence, departureIssues, deviceState, evidenceKinds, newId, newSurvey, photoState, roomsOf, roomTemplate, statusLabels } from './survey-model.mjs'
import { mountSurveyScene } from './survey-scene.mjs'
import { attachmentHash, mapAttachments } from './survey-assets.mjs'

const $ = selector => document.querySelector(selector)
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c])
const button = (action, text, cls = '', attrs = '') => `<button type="button" class="button ${cls}" data-action="${action}" ${attrs}>${text}</button>`
const dialog = $('#atlas-dialog')
let envelope, database, floorId, roomId, deviceId, section = 'space', editing = false, drawing = false, placing = false
let disposeScene = () => {}, running = false, syncing = false, storageError = '', syncTimer, captureTarget, drawingStart
let config = { visionAvailable: false, storage: 'unknown', accessRequired: false }
let conversationFrame, conversationRecording = false, conversationReady = false
const uploadedAttachments = new Set()
const survey = () => envelope.document
const floor = () => survey().floors.find(item => item.id === floorId) || survey().floors[0]
const room = () => floor()?.rooms.find(item => item.id === roomId) || floor()?.rooms[0]
const device = () => survey().devices.find(item => item.id === deviceId)

function toast(message) {
  const node = $('#atlas-toast'); node.textContent = message; node.classList.add('visible')
  clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.remove('visible'), 6000)
}
function modal(title, content) {
  dialog.innerHTML = `<div class="dialog-heading"><h2>${escape(title)}</h2>${button('close', '×', 'icon', 'aria-label="Close dialog"')}</div>${content}`
  if (!dialog.open) dialog.showModal()
}
const field = (label, name, value = '', type = 'text', attrs = '') => `<label class="field">${label}<input name="${name}" type="${type}" value="${escape(value)}" ${attrs}></label>`
const statePill = (status, text = statusLabels[status]) => `<span class="state-pill ${status}"><i></i>${escape(text)}</span>`

async function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('reonic-field-atlas', 1)
    request.onupgradeneeded = () => { request.result.createObjectStore('visits'); request.result.createObjectStore('settings') }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Local storage could not open. Allow website storage before collecting evidence.'))
  })
}
async function dbGet(store, key) {
  return new Promise((resolve, reject) => {
    const request = database.transaction(store).objectStore(store).get(key)
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
  })
}
async function dbPut(store, key, value) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(store, 'readwrite'); tx.objectStore(store).put(value, key)
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error)
  })
}
async function persist() {
  try {
    await dbPut('visits', survey().id, envelope)
    await dbPut('settings', 'active', survey().id)
    storageError = ''
  } catch {
    storageError = 'This device could not save your changes. Export a backup before closing the app.'
    toast(storageError)
  }
  connection()
}
function changed({ layout = false, reopen = true } = {}) {
  if (reopen) survey().completedAt = null
  if (layout) survey().layoutConfirmed = false
  envelope.change++
  envelope.dirty = true
  persist()
  clearTimeout(syncTimer)
  if (!envelope.conflict) syncTimer = setTimeout(() => sync(), 1600)
  sendConversation('spatial', { document: survey() })
}

function sendConversation(type, payload = {}) {
  if (type === 'spatial') payload = { document: { name: survey().name, place: survey().place, floors: survey().floors, devices: survey().devices, completedAt: survey().completedAt } }
  if (conversationReady) conversationFrame?.contentWindow.postMessage({ source: 'field-atlas', type, visitId: survey().id, ...payload }, location.origin)
}
function mountConversation() {
  if (conversationFrame) return
  conversationReady = false
  conversationFrame = document.createElement('iframe')
  conversationFrame.title = 'Conversation and planner handover'
  conversationFrame.allow = 'microphone; camera; display-capture; autoplay'
  conversationFrame.src = '/?embedded=1&visit=' + encodeURIComponent(survey().id)
  $('#conversation-host').replaceChildren(conversationFrame)
}
window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.source !== conversationFrame?.contentWindow || event.data?.source !== 'visit-copilot' || event.data.visitId !== survey()?.id) return
  const message = event.data
  if (message.type === 'space') { section = 'space'; render() }
  if (message.type === 'ready') {
    conversationReady = true
    sendConversation('init', { document: survey(), view: section === 'handover' ? 'handover' : 'visit' })
  }
  if (message.type === 'saved') {
    if (JSON.stringify(survey().conversation) === JSON.stringify(message.document)) return
    survey().conversation = message.document
    changed({ reopen: false })
  }
  if (message.type === 'status') {
    conversationRecording = message.recording
    $('#capture-status').hidden = !message.recording
    $('#capture-status').innerHTML = `● Visit recording continues ${button('show-conversation', 'Open recorder', 'subtle')}${message.live ? button('leave-voice', 'Leave live voice', 'outline') : ''}${button('stop-capture', 'Stop recording', 'outline')}`
  }
})
window.addEventListener('beforeunload', event => { if (conversationRecording) { event.preventDefault(); event.returnValue = '' } })

async function api(path, data, method = 'POST') {
  if (!navigator.onLine) throw new Error('You are offline. Your local work is kept; reconnect to continue.')
  const response = await fetch(path, { method: data === undefined ? 'GET' : method, headers: { ...(data === undefined ? {} : { 'Content-Type': 'application/json' }), ...(envelope?.document?.id ? { 'X-Visit-Id': envelope.document.id } : {}) },
    body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(120000) })
  const output = await response.json().catch(() => ({ error: 'The server did not return a usable response. Try again.' }))
  if (!response.ok) {
    if (response.status === 401) config.accessRequired = true
    throw Object.assign(new Error(output.error || 'The remote copy changed. Export your local work and review the cloud copy.'), { status: response.status })
  }
  return output
}
async function loadConfig() {
  try {
    config = await api('/api/survey/config')
    await dbPut('settings', 'config', config)
  } catch { config = await dbGet('settings', 'config') || config }
  connection()
}
function connection() {
  if (!envelope) return
  const status = storageError ? 'Local save failed' : !navigator.onLine ? 'Offline · saved on this device' : config.accessRequired ? 'Workspace locked' : syncing ? 'Syncing…' : envelope.conflict ? 'Cloud conflict · local copy kept' : envelope.dirty ? 'Saved locally · upload pending' : `Synced · version ${envelope.baseVersion}`
  $('#connection').textContent = status
  $('#connection').className = 'connection ' + (storageError || envelope.conflict ? 'warning' : !navigator.onLine ? 'offline' : '')
}
async function sync({ force = false } = {}) {
  if (syncing || !navigator.onLine || envelope.conflict || config.accessRequired || storageError || !envelope.dirty) return
  const target = envelope
  syncing = true; connection()
  try {
    assertSurvey(target.document)
    if (!target.pending) {
      const change = target.change
      const document = await mapAttachments(structuredClone(target.document), async data => {
        if (data.startsWith('asset:')) return data
        if (data.length > 27_000_000) throw new Error('One attachment is too large for cloud upload. Download this audio and keep a local backup; use shorter recordings for cloud handover.')
        const hash = await attachmentHash(data)
        if (!uploadedAttachments.has(hash)) {
          await api('/api/survey/assets/' + hash, { data }, 'PUT')
          uploadedAttachments.add(hash)
        }
        return 'asset:' + hash
      })
      target.pending = { saveId: newId(), expectedVersion: target.baseVersion, document, change }
      await persist()
      if (storageError) throw new Error(storageError)
    }
    const pending = target.pending
    const result = await api('/api/survey/visits/' + target.document.id, pending, 'PUT')
    target.baseVersion = result.version
    target.dirty = target.change !== pending.change
    target.pending = null; target.error = ''
    if (target === envelope) await persist()
  } catch (error) {
    target.error = error.message
    if (error.status === 409) target.conflict = true
    if ([400, 413, 422].includes(error.status)) target.pending = null
    if (target === envelope) { await persist(); if (force || target.conflict) toast(error.message) }
  } finally {
    syncing = false; connection()
    if (target === envelope && target.dirty && !target.pending && !target.error && !target.conflict && !storageError) syncTimer = setTimeout(() => sync(), 500)
  }
}

function render() {
  disposeScene(); disposeScene = () => {}
  sendConversation('spatial')
  const showConversation = ['conversation', 'handover'].includes(section)
  $('#atlas').hidden = showConversation
  $('#conversation-host').hidden = !showConversation
  document.querySelectorAll('[data-view]').forEach(item => item.setAttribute('aria-current', item.dataset.view === section ? 'page' : 'false'))
  if (showConversation) {
    mountConversation()
    sendConversation('view', { view: section === 'handover' ? 'handover' : 'visit' })
    connection()
    return
  }
  if (!floor()) floorId = null
  else { floorId = floor().id; if (!floor().rooms.some(item => item.id === roomId)) roomId = floor().rooms[0]?.id }
  if (!survey().devices.some(item => item.id === deviceId && item.roomId === roomId)) deviceId = null
  const allRooms = roomsOf(survey()), visited = allRooms.filter(item => item.walk === 'visited').length
  const confirmed = survey().devices.filter(item => deviceState(item) === 'complete').length
  $('#atlas').innerHTML = `<section class="visit-heading"><div><p class="eyebrow">Site survey / ${survey().completedAt ? 'Completed' : 'In progress'}</p><h1>${escape(survey().name)}</h1><p class="muted">Rooms, meter photos and checks for this visit.</p></div><div class="heading-actions">${button('sync', '↥ Sync now', 'subtle')}${button('departure', 'Departure check ↗', 'primary')}</div></section>
    ${config.configured === false ? '<div class="notice warning">Cloud setup is incomplete. The server needs Supabase and a team passphrase. Capture stays local until setup is complete.</div>' : ''}
    ${storageError || envelope.error ? `<div class="notice warning" role="alert">${escape(storageError || envelope.error)} ${envelope.conflict ? button('resolve', 'Review conflict', 'subtle') : ''}</div>` : ''}
    <section class="survey-metrics" aria-label="Survey progress"><div><b>${visited}<span> / ${allRooms.length}</span></b><small>Rooms walked</small></div><div><b>${survey().devices.length}</b><small>Meters located</small></div><div><b>${confirmed}<span> / ${survey().devices.length}</span></b><small>Evidence confirmed</small></div><div class="metric-note">${survey().layoutConfirmed ? '✓ Layout confirmed' : '◌ Layout needs your review'}<small>Schematic · not to scale</small></div></section>
    ${section === 'check' ? departurePage() : spacePage()}`
  document.querySelectorAll('[data-view]').forEach(item => item.setAttribute('aria-current', item.dataset.view === section ? 'page' : 'false'))
  if (section !== 'check' && floor()?.rooms.length) {
    disposeScene = mountSurveyScene($('#room-scene'), { floor: floor(), devices: survey().devices, selectedRoom: roomId, selectedDevice: deviceId,
      showChecks: survey().checkRequested, onSelect: selection => { roomId = selection.roomId; deviceId = selection.deviceId; render() } })
  }
  connection()
}

function spacePage() {
  const activeFloor = floor(), activeRoom = room()
  return `<div class="space-grid"><section class="model-card"><div class="model-toolbar"><div class="floor-tabs" role="group" aria-label="Floors">${survey().floors.map(item => button('floor', escape(item.name), item.id === floorId ? 'selected' : '', `data-id="${item.id}"`)).join('')}${button('add-floor', '+ Floor', 'subtle')}</div>${button('toggle-edit', editing ? 'Close plan editor' : 'Edit layout', 'subtle')}</div>
    <div class="room-scene" id="room-scene">${!activeFloor?.rooms.length ? `<div class="scene-empty"><span class="empty-symbol" aria-hidden="true">⌂</span><h2>Add your floor plan</h2><p>Upload a plan or start with a room template.<br>You can edit every room before your visit.</p>${button('template', 'Use room template', 'primary')}${button('upload-plan', 'Upload floor plan', 'subtle')}</div>` : '<p class="scene-help">Drag to rotate · Pinch to zoom · Tap a room</p>'}<span class="model-tag">Schematic model</span></div>
    ${editing && activeFloor ? planEditor(activeFloor) : ''}
    <div class="model-footer"><span><i></i> Room walked</span><span>↯ Electricity meter</span><span>Positions confirmed on site</span></div></section>
    <aside class="room-panel"><div class="panel-title"><p class="eyebrow">${escape(activeFloor?.name || 'Floor plan')}</p><h2>${section === 'walk' ? 'Room walkthrough' : 'Rooms'}</h2><p class="muted">${section === 'walk' ? 'Choose a room to continue. You can change the order.' : 'Select a room to view its meters and photos.'}</p></div>
    <ol class="room-directory">${(activeFloor?.rooms || []).map((item, index) => `<li>${button('room', `<span class="room-number">${String(index + 1).padStart(2, '0')}</span><span><b>${escape(item.name)}</b><small>${item.walk === 'visited' ? 'Walked' : item.walk === 'skipped' ? 'Skipped · return later' : 'Not walked'} · ${survey().devices.filter(d => d.roomId === item.id).length} meters</small></span><span class="walk-dot ${item.walk}">${item.walk === 'visited' ? '✓' : '○'}</span>`, item.id === roomId ? 'active' : '', `data-id="${item.id}"`)}</li>`).join('')}</ol>
    ${activeRoom ? `<div class="walk-actions">${button('visit-room', activeRoom.walk === 'visited' ? 'Mark room unvisited' : '✓ Room walked', 'primary')}${button('skip-room', 'Skip for now', 'subtle')}${button('next-room', 'Next room →', 'subtle')}</div>` : ''}
    ${!survey().layoutConfirmed && activeFloor?.rooms.length ? `<div class="layout-review"><p>Check the room names and layout before starting. Equipment positions are added separately.</p>${button('confirm-layout', 'Confirm layout', 'outline')}</div>` : ''}</aside></div>
    ${activeRoom ? roomDetail(activeRoom) : ''}`
}

function planEditor(activeFloor) {
  const selected = activeFloor.rooms.find(item => item.id === roomId)
  return `<section class="plan-editor" aria-label="Floor plan editor"><div class="editor-heading"><div><h3>Edit the schematic</h3><p>Draw a room rectangle or drag a room to move it. Use Edit room for size, name and order.</p></div><div>${button('upload-plan', 'Upload plan', 'subtle')}${button('recognise-plan', 'AI room proposal', 'subtle', !activeFloor.background || running ? 'disabled' : '')}${button('draw-room', drawing ? 'Drawing · drag below' : '+ Draw room', drawing ? 'primary' : 'outline')}${button('add-room', '+ Room', 'subtle')}${selected ? button('edit-room', 'Edit room', 'subtle', `data-id="${selected.id}"`) : ''}</div></div>
    <svg id="plan-editor" viewBox="0 0 100 100" role="img" aria-label="Editable floor plan; room fields are also available using Edit room" class="${drawing ? 'drawing' : ''}">${activeFloor.background ? `<image href="${escape(activeFloor.background)}" width="100" height="100" preserveAspectRatio="none" opacity=".55"/>` : ''}<defs><pattern id="plan-grid" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M 5 0 L 0 0 0 5" fill="none" stroke="#dfe5ef" stroke-width=".15"/></pattern></defs><rect width="100" height="100" fill="url(#plan-grid)"/>
    ${activeFloor.rooms.map(item => `<g data-room="${item.id}"><rect x="${item.x}" y="${item.y}" width="${item.width}" height="${item.depth}" class="${item.id === roomId ? 'chosen' : ''}"/><text x="${item.x + 1}" y="${item.y + 4}">${escape(item.name)}</text></g>`).join('')}<rect id="draw-preview" hidden fill="#2864f52b" stroke="#2864f5" stroke-width=".5"/></svg>
    <p class="fine">AI proposals need your review. Rectangles describe room locations, not measured walls or safe routes.</p></section>`
}

function roomDetail(activeRoom) {
  const meters = survey().devices.filter(item => item.roomId === activeRoom.id)
  return `<section class="equipment-section"><div class="section-heading"><div><p class="eyebrow">${escape(floor().name)} / ${escape(activeRoom.name)}</p><h2>Electricity meters</h2></div>${button('add-device', '+ Add electricity meter', 'primary')}</div>
    <div class="equipment-grid"><div class="equipment-list">${meters.length ? meters.map(item => button('device', `<span class="equipment-symbol">↯</span><span><b>${escape(item.name)}</b><small>${evidenceKinds.filter(k => item.photos[k]).length} of 2 photos saved · ${item.positionConfirmed ? 'position confirmed' : 'position to confirm'}</small></span><span>↗</span>`, item.id === deviceId ? 'selected' : '', `data-id="${item.id}"`)).join('') : '<div class="empty-equipment"><h3>Look around before moving on.</h3><p>Add every electricity meter you find here. A room without a marker is not automatically checked.</p></div>'}</div>
    <div class="device-detail">${device() ? deviceDetail(device()) : '<p class="muted">Select a meter to capture its evidence, or add one at its location.</p>'}</div></div></section>`
}

function deviceDetail(item) {
  return `<div class="device-heading"><div><p class="eyebrow">Electricity meter</p><h3>${escape(item.name)}</h3></div>${button('edit-device', 'Edit', 'subtle', `data-id="${item.id}"`)}</div>
    <div class="position-box"><p>${item.positionConfirmed ? '✓ Position confirmed' : 'Choose its location, then confirm it.'} ${button('place-device', placing ? 'Tap the position below' : 'Move pin', 'subtle')}</p><div class="device-position" id="device-position" role="button" tabindex="0" aria-label="Set meter position in this room"><span class="position-room">${escape(room().name)}</span><span class="meter-pin" style="left:${item.x * 100}%;top:${item.y * 100}%">↯</span></div>${!item.positionConfirmed ? button('confirm-position', 'Confirm this position', 'outline') : ''}</div>
    <div class="capture-slots">${evidenceKinds.map(kind => {
      const photo = item.photos[kind]
      return `<article class="capture-slot"><div class="capture-label"><b>${kind === 'meter' ? '02 / Meter close-up' : '01 / Cabinet overview'}</b><span>${photo ? 'Saved' : 'Needed'}</span></div>${photo ? `<img src="${escape(photo.url)}" alt="${escape(item.name)} ${kind === 'meter' ? 'meter close-up' : 'cabinet overview'}">` : `<div class="capture-placeholder">${kind === 'meter' ? '1.8.0 + serial' : 'Whole cabinet'}</div>`}<p>${kind === 'meter' ? 'Show the complete serial, 1.8.0 register and reading in the same frame.' : 'Show the whole cabinet, its installed meters and visible breaker layout. Leave sealed covers in place.'}</p>${button('capture', photo ? 'Replace photo' : 'Take photo', 'outline', `data-kind="${kind}" data-id="${item.id}"`)}${kind === 'cabinet' && survey().devices.some(d => d.id !== item.id && d.photos.cabinet) ? button('reuse-cabinet', 'Use existing overview', 'subtle') : ''}</article>`
    }).join('')}</div><p class="fine">Photos are saved quietly. Start Departure check when you are ready to review them.</p>`
}

function departurePage() {
  const issues = departureIssues(survey())
  const complete = survey().completedAt
  const pending = survey().devices.flatMap(d => evidenceKinds.map(k => d.photos[k])).filter(p => p && !p.review).length
  return `<section class="departure-heading"><div><p class="eyebrow">Before you leave</p><h2>${complete ? 'Room and meter evidence ready' : 'Review your site survey'}</h2><p>${complete ? 'Room and meter evidence was checked online and confirmed by a person. Review the full conversation checklist and open planning questions in Handover.' : 'Check the photos and confirm the values before completing this visit.'}</p></div>${button('run-check', running ? 'Checking photos…' : pending ? `Check ${pending} new photo${pending === 1 ? '' : 's'}` : 'Check for new photos', 'primary', running || !navigator.onLine ? 'disabled' : '')}</section>
    ${!navigator.onLine ? '<div class="notice warning">Offline capture is available. Reconnect to analyse photos and complete this visit.</div>' : ''}
    ${!config.visionAvailable ? '<div class="notice">AI photo checks need a server vision key. Saved photos stay pending; they are not marked successful in demo mode.</div>' : ''}
    ${running ? '<p class="notice" role="status">Checking each photo in two passes. You will confirm the result yourself.</p>' : ''}
    <div class="departure-grid"><section class="evidence-review">${survey().devices.length ? survey().devices.map(item => {
      const r = roomsOf(survey()).find(r => r.id === item.roomId)
      return `<article class="review-device"><div class="device-heading"><div><p class="eyebrow">${escape(r.floorName)} / ${escape(r.name)}</p><h3>${escape(item.name)}</h3></div>${statePill(deviceState(item))}</div>${!item.positionConfirmed ? button('locate-device', 'Confirm room and position →', 'subtle', `data-id="${item.id}"`) : ''}<div class="review-photos">${evidenceKinds.map(kind => evidenceReview(item, kind)).join('')}</div></article>`
    }).join('') : '<div class="notice">No meters located. Return to Spaces and mark the equipment you find.</div>'}</section><aside class="departure-summary"><p class="eyebrow">Required checks</p><h3>${issues.length ? `${issues.length} ${issues.length === 1 ? 'thing' : 'things'} to resolve` : 'All checks resolved'}</h3><ul>${issues.map(issue => `<li>${issue.deviceId ? button('locate-device', escape(issue.text), 'text-button', `data-id="${issue.deviceId}"`) : issue.roomId ? button('locate-room', escape(issue.text), 'text-button', `data-id="${issue.roomId}"`) : escape(issue.text)}</li>`).join('')}</ul>${button('complete', complete ? 'Visit completed ✓' : 'Complete visit', 'primary full', issues.length || running || complete || !navigator.onLine || storageError ? 'disabled' : '')}<p class="fine">Completion needs a confirmed layout, every room walked, online photo checks and your approval of each photo and reading.</p></aside></div>`
}

function evidenceReview(item, kind) {
  const photo = item.photos[kind], status = photoState(photo)
  return `<section class="review-photo"><h4>${kind === 'meter' ? 'Meter close-up' : 'Cabinet overview'}</h4>${statePill(status)}${photo ? `<img src="${escape(photo.url)}" alt="${escape(item.name)} ${kind}"><p>${escape(photo.review?.reason || 'Saved. Waiting for an online check.')}</p>` : '<p>No photo captured yet.</p>'}
    ${photo?.review?.status === 'accepted' && !photo.confirmedAt ? `<form data-form="confirm-photo" data-id="${item.id}" data-kind="${kind}">${kind === 'meter' ? field('Literal serial number', 'serial', photo.values?.serial ?? photo.review.serial ?? '', 'text', 'required maxlength="100" autocomplete="off"') + field('1.8.0 reading · kWh', 'reading', photo.values?.reading ?? photo.review.reading ?? '', 'text', 'required inputmode="decimal" autocomplete="off"') + '<p class="fine">Check every character against the image. Use a decimal dot and no thousands separators.</p>' : ''}<label class="check-label"><input name="verified" type="checkbox" required> I checked this photo${kind === 'meter' ? ' and both values' : ' and its required details'}.</label><button class="button primary" type="submit">Confirm ${kind === 'meter' ? 'values & photo' : 'photo'}</button></form>` : ''}
    ${photo?.confirmedAt ? `<p class="confirmed-values">✓ Confirmed${kind === 'meter' ? `<br><b>${escape(photo.values?.serial)}</b><br>1.8.0 · ${escape(photo.values?.reading)} kWh` : ''}</p>` : ''}
    <div class="review-actions">${button('capture', photo ? 'Retake photo' : 'Take photo', 'outline', `data-id="${item.id}" data-kind="${kind}"`)}${photo?.confirmedAt ? button('edit-confirmation', 'Correct confirmation', 'subtle', `data-id="${item.id}" data-kind="${kind}"`) : ''}${photo?.review && !photo.confirmedAt ? button('retry-check', 'Retry AI check', 'subtle', `data-id="${item.id}" data-kind="${kind}" ${running || !navigator.onLine ? 'disabled' : ''}`) : ''}</div></section>`
}

function selectRoom(id) {
  const match = roomsOf(survey()).find(item => item.id === id)
  if (!match) return
  floorId = match.floorId; roomId = id; deviceId = null; render()
}
function editRoom(id) {
  const r = floor().rooms.find(item => item.id === id)
  if (!r) return
  modal('Edit room', `<form data-form="room" data-id="${id}">${field('Room name', 'name', r.name, 'text', 'required maxlength="120"')}<div class="field-grid">${field('Left · %', 'x', r.x, 'number', 'min="0" max="98" step="any" required')}${field('Top · %', 'y', r.y, 'number', 'min="0" max="98" step="any" required')}${field('Width · %', 'width', r.width, 'number', 'min="2" max="100" step="any" required')}${field('Depth · %', 'depth', r.depth, 'number', 'min="2" max="100" step="any" required')}</div><div class="dialog-actions"><button class="button primary">Save room</button>${button('room-up', 'Earlier in walk', 'subtle', `data-id="${id}"`)}${button('room-down', 'Later in walk', 'subtle', `data-id="${id}"`)}${button('remove-room', 'Remove room', 'danger', `data-id="${id}"`)}</div></form>`)
}
function editDevice(item) {
  modal(item ? 'Edit meter' : 'Add electricity meter', `<form data-form="device" data-id="${item?.id || ''}">${field('Meter label', 'name', item?.name || `Meter ${survey().devices.length + 1}`, 'text', 'required maxlength="120"')}<label class="field">Room<select name="roomId">${roomsOf(survey()).map(r => `<option value="${r.id}"${r.id === (item?.roomId || roomId) ? ' selected' : ''}>${escape(r.floorName)} / ${escape(r.name)}</option>`).join('')}</select></label><p class="fine">Add only equipment you have located. Place its marker and confirm the position after saving.</p><button class="button primary">Save meter</button>${item ? button('remove-device', 'Remove meter', 'danger', `data-id="${item.id}"`) : ''}</form>`)
}

async function imageData(file, maxSize = 1800) {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file. Export PDF plans as PNG or JPEG first.')
  if (file.size > 30_000_000) throw new Error('Choose an image smaller than 30 MB.')
  const url = URL.createObjectURL(file)
  try {
    const image = new Image(); image.src = url; await image.decode()
    const scale = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas'); canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale)
    const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const value = canvas.toDataURL('image/jpeg', .88)
    if (value.length > 3_500_000) throw new Error('The image is too large after compression. Choose a smaller image.')
    return value
  } finally { URL.revokeObjectURL(url) }
}

async function runPhotoChecks(only) {
  if (running) return
  if (!navigator.onLine) return toast('Reconnect to run photo checks. Your photos are saved locally.')
  if (config.accessRequired) return unlock()
  const current = envelope
  current.document.checkRequested = true
  running = true; changed(); render()
  const jobs = only ? [only] : current.document.devices.flatMap(item => evidenceKinds.filter(kind => item.photos[kind] && !item.photos[kind].review).map(kind => ({ item, kind, photo: item.photos[kind] })))
  let failed = false
  try {
    for (const { item, kind, photo } of jobs) {
      try {
        const result = await api('/api/survey/inspect', { image: photo.url, kind })
        if (envelope !== current || item.photos[kind]?.id !== photo.id) continue
        photo.review = result; photo.confirmedAt = null
        changed(); render()
      } catch (error) { failed = true; toast(error.message); break }
    }
  } finally {
    running = false
    if (envelope === current) { await persist(); render(); if (!failed) toast(jobs.length ? 'Checks finished. Review and confirm each result.' : 'No new photos. Review the remaining tasks below.') }
  }
}

function exportSurvey() {
  const blob = new Blob([JSON.stringify(survey(), null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob), link = document.createElement('a')
  link.href = url; link.download = 'survey-' + survey().id + '.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function unlock() {
  modal('Unlock team workspace', `<p>Use the shared team passphrase. API keys stay on the server.</p><form data-form="unlock">${field('Team passphrase', 'passphrase', '', 'password', 'required autocomplete="current-password"')}<button class="button primary">Unlock</button></form>`)
}
async function workspace() {
  const records = await new Promise((resolve, reject) => {
    const request = database.transaction('visits').objectStore('visits').getAll()
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
  })
  let cloud = [], cloudError = ''
  if (navigator.onLine && !config.accessRequired) {
    try { cloud = (await api('/api/survey/visits')).visits } catch (error) { cloudError = error.message }
  }
  modal('Your field workspace', `<p class="fine">${escape(config.storage === 'supabase' ? 'Cloud: Supabase' : config.storage === 'local' ? 'Server disk storage · local development' : 'Cloud connection not checked')} · Offline edits remain on this device.</p>
    <h3>Current visit details</h3><form data-form="visit-details">${field('Visit name', 'name', survey().name, 'text', 'required maxlength="120"')}${field('Property address or location', 'place', survey().place || '', 'text', 'maxlength="300"')}${field('Customer or property label', 'customer', survey().customer || '', 'text', 'maxlength="300"')}<button class="button outline">Save visit details</button></form>
    <form data-form="new-survey">${field('New survey name', 'name', '', 'text', 'required maxlength="120"')}<button class="button primary" ${running || syncing ? 'disabled' : ''}>Create survey</button></form><div class="dialog-actions">${button('export', 'Export current survey', 'outline')}${button('import', 'Import backup', 'subtle')}${button('share', 'Open on another device', 'subtle')}${button('unlock', 'Unlock workspace', 'subtle')}</div>
    <h3>Saved on this device</h3><div class="saved-surveys">${records.map(record => button('open-local', `${escape(record.document.name)} <small>${record.dirty ? 'Local changes pending' : 'Synced'}</small>`, 'subtle', `data-id="${record.document.id}" ${running || syncing ? 'disabled' : ''}`)).join('')}</div>
    <h3>Workspace cloud visits</h3><div class="saved-surveys">${cloud.map(record => button('open-cloud', `${escape(record.name)} <small>Version ${record.version}</small>`, 'subtle', `data-id="${escape(record.id)}" ${running || syncing ? 'disabled' : ''}`)).join('') || `<p class="fine">${escape(cloudError || 'No cloud visits available. Sync this visit to add it.')}</p>`}</div>
    <form data-form="open-remote">${field('Open a synced survey · visit id', 'id', '', 'text', 'required pattern="[a-zA-Z0-9-]{1,64}"')}<button class="button outline" ${running || syncing ? 'disabled' : ''}>Load cloud copy</button></form><p class="fine">Load the visit online before going offline. Keep the app open when reconnecting to upload.</p>`)
}
async function openEnvelope(next) {
  if (conversationRecording) throw new Error('Stop and save the current recording before changing visits.')
  if (running || syncing) throw new Error('Finish the current check or sync before changing visits.')
  clearTimeout(syncTimer)
  assertSurvey(next.document)
  envelope = next; floorId = roomId = deviceId = null; editing = false; section = 'space'
  conversationFrame?.remove(); conversationFrame = null; conversationReady = false
  history.replaceState({}, '', '/survey')
  await persist(); dialog.close(); render()
}
async function loadRemote(id, replace = false) {
  if (!/^[a-zA-Z0-9-]{1,64}$/.test(id)) throw new Error('Enter a valid visit id.')
  const local = await dbGet('visits', id)
  if (local?.dirty && !replace) {
    modal('Local changes are waiting', `<p>This device has unsynced work for that visit. Open the local copy or export it before replacing it with the cloud copy.</p><div class="dialog-actions">${button('open-local', 'Keep local copy', 'primary', `data-id="${id}"`)}${button('export-local', 'Export local backup', 'outline', `data-id="${id}"`)}${button('replace-remote', 'Replace with cloud copy', 'danger', `data-id="${id}"`)}</div>`)
    return
  }
  const record = await api('/api/survey/visits/' + id)
  record.document = await mapAttachments(record.document, async reference => {
    if (!reference.startsWith('asset:')) return reference
    const { data } = await api('/api/survey/assets/' + reference.slice(6))
    if (await attachmentHash(data) !== reference.slice(6)) throw new Error('An attachment failed its integrity check. Your local visit has been kept.')
    return data
  })
  await openEnvelope({ document: assertSurvey(record.document), baseVersion: record.version, change: 0, dirty: false, pending: null })
}

document.addEventListener('click', async event => {
  try {
    const nav = event.target.closest('[data-view]')
    if (nav) { section = nav.dataset.view; if (section === 'check' && !survey().checkRequested) { survey().checkRequested = true; envelope.dirty = true; envelope.change++; persist() }; render(); return }
    const target = event.target.closest('[data-action]')
    if (!target) return
    const { action, id, kind } = target.dataset
    if (action === 'show-conversation') { section = 'conversation'; render(); return }
    if (action === 'leave-voice') { sendConversation('leave'); return }
    if (action === 'stop-capture') { sendConversation('stop'); return }
    if (action === 'close') dialog.close()
    if (action === 'floor') { floorId = id; roomId = deviceId = null; render() }
    if (action === 'room' || action === 'locate-room') { if (action === 'locate-room') section = 'walk'; selectRoom(id) }
    if (action === 'device' || action === 'locate-device') { const item = survey().devices.find(d => d.id === id); if (item) { section = 'space'; selectRoom(item.roomId); deviceId = id; render(); $('.device-detail')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) } }
    if (action === 'add-floor') modal('Add floor', `<form data-form="floor">${field('Floor name', 'name', 'Ground floor', 'text', 'required maxlength="120"')}<button class="button primary">Add floor</button></form>`)
    if (action === 'template') {
      if (floor()?.rooms.length) throw new Error('Create an empty floor before adding a template.')
      if (!floor()) survey().floors.push({ id: newId(), name: 'Ground floor', rooms: [] })
      floorId = floor().id; floor().rooms = roomTemplate(); roomId = floor().rooms[0].id; editing = true; changed({ layout: true }); render()
    }
    if (action === 'toggle-edit') { editing = !editing; render() }
    if (action === 'draw-room') { drawing = !drawing; render() }
    if (action === 'add-room') { const r = { id: newId(), name: 'New room', x: 5, y: 5, width: 25, depth: 25, walk: 'unvisited' }; floor().rooms.push(r); roomId = r.id; changed({ layout: true }); render(); editRoom(r.id) }
    if (action === 'edit-room') editRoom(id)
    if (action === 'room-up' || action === 'room-down') {
      const rooms = floor().rooms, index = rooms.findIndex(r => r.id === id), next = index + (action === 'room-up' ? -1 : 1)
      if (next >= 0 && next < rooms.length) { [rooms[index], rooms[next]] = [rooms[next], rooms[index]]; changed(); render() }
      dialog.close()
    }
    if (action === 'remove-room') {
      if (survey().devices.some(d => d.roomId === id)) throw new Error('Move or remove this room’s meters before removing the room.')
      floor().rooms = floor().rooms.filter(r => r.id !== id); changed({ layout: true }); dialog.close(); render()
    }
    if (action === 'confirm-layout') { if (!roomsOf(survey()).length) return; survey().layoutConfirmed = true; changed(); render() }
    if (action === 'visit-room' || action === 'skip-room') { room().walk = action === 'skip-room' ? 'skipped' : room().walk === 'visited' ? 'unvisited' : 'visited'; changed(); render() }
    if (action === 'next-room') { const rooms = roomsOf(survey()), index = rooms.findIndex(r => r.id === roomId); selectRoom(rooms[(index + 1) % rooms.length].id) }
    if (action === 'add-device') editDevice()
    if (action === 'edit-device') editDevice(device())
    if (action === 'remove-device') {
      modal('Remove this meter?', `<p>Its photos and confirmations will be removed from this visit. Export a backup first if you need to keep them.</p>${button('export', 'Export backup', 'outline')}${button('delete-device', 'Remove meter and evidence', 'danger', `data-id="${id}"`)}`)
    }
    if (action === 'delete-device') { survey().devices = survey().devices.filter(d => d.id !== id); changed(); dialog.close(); render() }
    if (action === 'place-device') { placing = true; toast('Tap the room rectangle to place the meter, then confirm its position.'); render() }
    if (action === 'confirm-position') { device().positionConfirmed = true; placing = false; changed(); render() }
    if (action === 'capture') { if (running) throw new Error('Finish the current check first.'); captureTarget = { surveyId: survey().id, deviceId: id, kind }; $('#evidence-file').click() }
    if (action === 'reuse-cabinet') modal('Choose a cabinet overview', `<p>Choose only an overview of the cabinet containing this meter. You must confirm it for this meter separately.</p>${survey().devices.filter(d => d.id !== deviceId && d.photos.cabinet).map(d => button('use-cabinet', escape(d.name), 'outline', `data-id="${d.id}"`)).join('')}`)
    if (action === 'use-cabinet') { device().photos.cabinet = { ...structuredClone(survey().devices.find(d => d.id === id).photos.cabinet), confirmedAt: null }; changed(); dialog.close(); render() }
    if (action === 'departure') { section = 'check'; if (!survey().checkRequested) { survey().checkRequested = true; envelope.dirty = true; envelope.change++; persist() }; render(); window.scrollTo(0, 0) }
    if (action === 'edit-confirmation') { const item = survey().devices.find(d => d.id === id); item.photos[kind].confirmedAt = null; changed(); render() }
    if (action === 'run-check') await runPhotoChecks()
    if (action === 'retry-check') { const item = survey().devices.find(d => d.id === id); await runPhotoChecks([{ item, kind, photo: item.photos[kind] }][0]) }
    if (action === 'complete') {
      if (!navigator.onLine || running || storageError) throw new Error('Reconnect and finish saving before completing the visit.')
      if (departureIssues(survey()).length) throw new Error('Resolve every required check before completing.')
      // Checking reachability avoids treating a stale navigator.onLine value as proof of connectivity.
      await api('/api/survey/config')
      survey().completedAt = new Date().toISOString(); envelope.change++; envelope.dirty = true; await persist(); render(); await sync({ force: true })
      toast(envelope.dirty ? 'Completion is saved locally; cloud sync is still pending.' : 'Visit completed and synced. Ready for planning.')
    }
    if (action === 'upload-plan') {
      if (!floor()) { survey().floors.push({ id: newId(), name: 'Ground floor', rooms: [] }); floorId = floor().id; changed({ layout: true }) }
      $('#plan-file').dataset.floor = floor().id; $('#plan-file').click()
    }
    if (action === 'recognise-plan') {
      if (running) return
      if (config.accessRequired) return unlock()
      const activeFloor = floor(), current = envelope
      running = true; render(); toast('Reading the plan. The proposal will wait for your review.')
      try {
        const proposal = await api('/api/survey/plan', { image: activeFloor.background })
        if (current !== envelope) return
        modal('Review AI room proposal', `<p>${proposal.rooms.length} schematic room rectangles found. This does not establish dimensions or equipment locations. Existing rooms will be kept; proposals are added for you to edit.</p>${button('apply-plan', 'Add proposed rooms', 'primary')}${button('close', 'Discard proposal', 'subtle')}`)
        dialog.planProposal = { floorId: activeFloor.id, rooms: proposal.rooms }
      } finally { running = false; render() }
    }
    if (action === 'apply-plan') {
      const proposal = dialog.planProposal, activeFloor = survey().floors.find(f => f.id === proposal?.floorId)
      if (activeFloor) {
        const additions = proposal.rooms.filter(r => !activeFloor.rooms.some(existing => existing.name.trim().toLowerCase() === r.name.trim().toLowerCase() && ['x','y','width','depth'].every(k => Math.abs(existing[k] - r[k]) < .5)))
        if (activeFloor.rooms.length + additions.length > 80) throw new Error('Keep at most 80 rooms on one floor. Remove duplicate proposals or use another floor.')
        activeFloor.rooms.push(...additions.map(r => ({ ...r, id: newId(), walk: 'unvisited' }))); floorId = activeFloor.id; editing = true; changed({ layout: true }); dialog.planProposal = null; dialog.close(); render()
      }
    }
    if (action === 'sync') { if (config.accessRequired) return unlock(); await sync({ force: true }); render() }
    if (action === 'unlock') unlock()
    if (action === 'export') exportSurvey()
    if (action === 'import') $('#survey-import').click()
    if (action === 'open-local') { const record = await dbGet('visits', id); if (record) await openEnvelope(record) }
    if (action === 'open-cloud') await loadRemote(id)
    if (action === 'replace-remote') await loadRemote(id, true)
    if (action === 'export-local') {
      const record = await dbGet('visits', id), url = URL.createObjectURL(new Blob([JSON.stringify(record.document)], { type: 'application/json' })), a = document.createElement('a')
      a.href = url; a.download = `survey-${id}-local.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
    if (action === 'resolve') await loadRemote(survey().id)
    if (action === 'share') {
      await sync({ force: true })
      if (envelope.dirty) throw new Error('Sync the visit successfully before sharing its link.')
      const link = location.origin + '/survey?visit=' + survey().id
      modal('Continue on your phone or iPad', `<p>Open this link on the other device, unlock the team workspace, and load the visit online before going offline.</p>${field('Survey link', 'share', link, 'url', 'readonly')}<p>Visit id: <code>${escape(survey().id)}</code></p><p class="fine">On iPhone or iPad: Safari → Share → Add to Home Screen → Open as Web App. Keep the app open when syncing.</p>`)
    }
  } catch (error) { toast(error.message) }
})

document.addEventListener('submit', async event => {
  if (!event.target.matches('[data-form]')) return
  event.preventDefault()
  const form = event.target, data = new FormData(form), type = form.dataset.form
  const submit = form.querySelector('button[type="submit"], button:not([type])')
  if (submit) submit.disabled = true
  try {
    if (type === 'visit-details') {
      survey().name = String(data.get('name')).trim()
      survey().place = String(data.get('place')).trim()
      survey().customer = String(data.get('customer')).trim()
      changed({ reopen: false }); dialog.close(); render()
    }
    if (type === 'floor') { const f = { id: newId(), name: String(data.get('name')).trim(), rooms: [] }; survey().floors.push(f); floorId = f.id; changed({ layout: true }); dialog.close(); render() }
    if (type === 'room') {
      const r = floor().rooms.find(r => r.id === form.dataset.id)
      const next = { ...r, name: String(data.get('name')).trim(), ...Object.fromEntries(['x','y','width','depth'].map(k => [k, Number(data.get(k))])) }
      if (!next.name || next.x < 0 || next.y < 0 || next.width < 2 || next.depth < 2 || next.x + next.width > 100 || next.y + next.depth > 100) throw new Error('Keep the room rectangle inside the 0–100% plan.')
      Object.assign(r, next); changed({ layout: true }); dialog.close(); render()
    }
    if (type === 'device') {
      const name = String(data.get('name')).trim(), nextRoom = String(data.get('roomId'))
      if (!name || !roomsOf(survey()).some(r => r.id === nextRoom)) throw new Error('Choose a room and meter name.')
      let item = survey().devices.find(d => d.id === form.dataset.id)
      if (item) {
        if (item.name !== name || item.roomId !== nextRoom) { item.positionConfirmed = false; evidenceKinds.forEach(k => { if (item.photos[k]) item.photos[k].confirmedAt = null }) }
        Object.assign(item, { name, roomId: nextRoom })
      } else { item = { id: newId(), name, roomId: nextRoom, x: .25, y: .25, positionConfirmed: false, photos: { cabinet: null, meter: null } }; survey().devices.push(item) }
      const r = roomsOf(survey()).find(r => r.id === nextRoom); floorId = r.floorId; roomId = r.id; deviceId = item.id
      changed(); dialog.close(); render()
    }
    if (type === 'confirm-photo') {
      const item = survey().devices.find(d => d.id === form.dataset.id)
      if (!data.has('verified')) throw new Error('Check the image and confirm the values first.')
      confirmEvidence(item, form.dataset.kind, { serial: data.get('serial'), reading: data.get('reading') })
      changed(); render()
    }
    if (type === 'unlock') { await api('/api/survey/access', { passphrase: data.get('passphrase') }); config.accessRequired = false; dialog.close(); await loadConfig(); await sync(); const shared = new URL(location.href).searchParams.get('visit'); if (shared) await loadRemote(shared) }
    if (type === 'new-survey') {
      const document = newSurvey(String(data.get('name')).trim())
      await openEnvelope({ document, baseVersion: 0, change: 0, dirty: true, pending: null })
    }
    if (type === 'open-remote') await loadRemote(String(data.get('id')).trim())
  } catch (error) { toast(error.message) }
  finally { if (submit?.isConnected) submit.disabled = false }
})

$('#plan-file').addEventListener('change', async event => {
  const file = event.target.files[0], target = survey().floors.find(f => f.id === event.target.dataset.floor), current = envelope
  event.target.value = ''
  if (!file || !target) return
  try {
    const image = await imageData(file, 2000)
    if (current !== envelope) return
    target.background = image; floorId = target.id; editing = true; changed({ layout: true }); render()
    toast('Plan saved. Draw rooms over it, or request an AI room proposal.')
  } catch (error) { toast(error.message) }
})
$('#evidence-file').addEventListener('change', async event => {
  const file = event.target.files[0], target = captureTarget, current = envelope
  event.target.value = ''
  if (!file || target?.surveyId !== survey().id) return
  try {
    const url = await imageData(file)
    if (current !== envelope) return
    const item = survey().devices.find(d => d.id === target.deviceId)
    if (!item) return
    item.photos[target.kind] = { id: newId(), name: file.name.slice(0, 250), url, capturedAt: new Date().toISOString(), review: null, confirmedAt: null }
    changed(); await persist(); render(); toast(storageError || 'Photo saved. It will be reviewed during Departure check.')
  } catch (error) { toast(error.message) }
})
$('#survey-import').addEventListener('change', async event => {
  const file = event.target.files[0]; event.target.value = ''
  if (!file) return
  try {
    if (file.size > 28_000_000) throw new Error('Choose a survey export smaller than 28 MB.')
    const document = assertSurvey(JSON.parse(await file.text()))
    // Imports become a separate visit so a backup cannot overwrite a newer cloud document.
    document.id = newId(); document.name = (document.name + ' · imported').slice(0, 120); document.completedAt = null
    await openEnvelope({ document, baseVersion: 0, change: 0, dirty: true, pending: null })
  } catch (error) { toast(error.message) }
})

const point = (event, svg) => {
  const matrix = svg.getScreenCTM().inverse(), p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix)
  return { x: Math.max(0, Math.min(100, p.x)), y: Math.max(0, Math.min(100, p.y)) }
}
document.addEventListener('pointerdown', event => {
  const svg = event.target.closest('#plan-editor')
  if (!svg) return
  event.preventDefault(); svg.setPointerCapture(event.pointerId)
  const p = point(event, svg), id = event.target.closest('[data-room]')?.dataset.room
  drawingStart = { ...p, id: drawing ? null : id, drawing, room: id ? { ...floor().rooms.find(r => r.id === id) } : null }
})
document.addEventListener('pointermove', event => {
  const svg = event.target.closest('#plan-editor')
  if (!svg || !drawingStart) return
  const p = point(event, svg), start = drawingStart
  if (start.drawing) {
    const preview = $('#draw-preview'); preview.removeAttribute('hidden')
    for (const [key, value] of Object.entries({ x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), width: Math.abs(p.x - start.x), height: Math.abs(p.y - start.y) })) preview.setAttribute(key, value)
  } else if (start.room) {
    const r = floor().rooms.find(r => r.id === start.id)
    r.x = Math.max(0, Math.min(100 - r.width, start.room.x + p.x - start.x)); r.y = Math.max(0, Math.min(100 - r.depth, start.room.y + p.y - start.y))
    const group = svg.querySelector(`[data-room="${r.id}"]`), rect = group.querySelector('rect'), text = group.querySelector('text')
    rect.setAttribute('x', r.x); rect.setAttribute('y', r.y); text.setAttribute('x', r.x + 1); text.setAttribute('y', r.y + 4)
  }
})
document.addEventListener('pointerup', event => {
  const svg = event.target.closest('#plan-editor')
  if (svg && drawingStart) {
    const p = point(event, svg), start = drawingStart; drawingStart = null
    if (start.drawing && Math.abs(p.x - start.x) >= 2 && Math.abs(p.y - start.y) >= 2) {
      const r = { id: newId(), name: 'Room ' + (floor().rooms.length + 1), x: Math.min(p.x, start.x), y: Math.min(p.y, start.y), width: Math.abs(p.x - start.x), depth: Math.abs(p.y - start.y), walk: 'unvisited' }
      floor().rooms.push(r); roomId = r.id; drawing = false; changed({ layout: true }); render(); editRoom(r.id)
    } else if (start.id) { roomId = start.id; changed({ layout: true }); render() }
    else render()
  }
})
document.addEventListener('pointercancel', () => { if (drawingStart) { if (drawingStart.room) Object.assign(floor().rooms.find(r => r.id === drawingStart.id), drawingStart.room); drawingStart = null; render() } })
document.addEventListener('click', event => {
  const area = event.target.closest('#device-position')
  if (!area || !placing || !device()) return
  const bounds = area.getBoundingClientRect()
  device().x = Math.max(.03, Math.min(.97, (event.clientX - bounds.left) / bounds.width))
  device().y = Math.max(.03, Math.min(.97, (event.clientY - bounds.top) / bounds.height))
  device().positionConfirmed = false
  evidenceKinds.forEach(kind => { if (device().photos[kind]) device().photos[kind].confirmedAt = null })
  placing = false; changed(); render()
})
document.addEventListener('keydown', event => {
  if (event.target.id !== 'device-position' || !device()) return
  const moves = { ArrowLeft: [-.05,0], ArrowRight: [.05,0], ArrowUp: [0,-.05], ArrowDown: [0,.05] }
  const move = moves[event.key]
  if (!move) return
  event.preventDefault(); device().x = Math.max(.03, Math.min(.97, device().x + move[0])); device().y = Math.max(.03, Math.min(.97, device().y + move[1])); device().positionConfirmed = false
  evidenceKinds.forEach(kind => { if (device().photos[kind]) device().photos[kind].confirmedAt = null })
  changed(); render(); $('#device-position')?.focus()
})
$('#workspace-button').addEventListener('click', () => workspace().catch(error => toast(error.message)))
window.addEventListener('offline', () => { connection(); if (section === 'check') render() })
window.addEventListener('online', async () => { await loadConfig(); await sync(); render() })
document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadConfig().then(() => sync()); } })

try {
  database = await openDatabase()
  const active = await dbGet('settings', 'active')
  envelope = active ? await dbGet('visits', active) : null
  if (!envelope) envelope = { document: newSurvey('Home site survey'), baseVersion: 0, change: 0, dirty: true, pending: null }
  assertSurvey(survey()); await persist(); await loadConfig(); render()
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/survey-sw.mjs', { type: 'module', scope: '/' }).then(() => navigator.serviceWorker.ready).then(() => toast('App ready for offline collection. Open your visit before going offline.')).catch(() => toast('Offline app installation failed. Stay online or export your work before leaving.'))
  const shared = new URL(location.href).searchParams.get('visit')
  if (shared && !config.accessRequired) await loadRemote(shared)
  if (config.accessRequired && navigator.onLine) unlock()
} catch (error) {
  if (envelope) { render(); toast(error.message) }
  else $('#atlas').textContent = error.message
}
