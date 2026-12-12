import { isAttachmentReference } from './survey-assets.mjs'

export const evidenceKinds = ['cabinet', 'meter']
export const statusLabels = { missing: 'Not captured', pending: 'Awaiting AI check', retake: 'Retake needed', confirm: 'Your review needed', complete: 'Confirmed' }
export const newId = () => crypto.randomUUID()

export function newSurvey(name = 'New site survey') {
  return { schemaVersion: 1, id: newId(), name, place: '', customer: '', layoutConfirmed: false, floors: [], devices: [], checkRequested: false, completedAt: null }
}

export function roomTemplate() {
  return [
    { id: newId(), name: 'Entrance', x: 4, y: 4, width: 32, depth: 40, walk: 'unvisited' },
    { id: newId(), name: 'Utility room', x: 38, y: 4, width: 55, depth: 40, walk: 'unvisited' },
    { id: newId(), name: 'Hallway', x: 4, y: 47, width: 89, depth: 18, walk: 'unvisited' },
    { id: newId(), name: 'Living room', x: 4, y: 68, width: 55, depth: 27, walk: 'unvisited' },
    { id: newId(), name: 'Kitchen', x: 62, y: 68, width: 31, depth: 27, walk: 'unvisited' },
  ]
}

export function roomsOf(survey) {
  return survey.floors.flatMap(floor => floor.rooms.map(room => ({ ...room, floorId: floor.id, floorName: floor.name })))
}

export function photoState(photo) {
  if (!photo) return 'missing'
  if (!photo.review) return 'pending'
  if (photo.review.status === 'retake') return 'retake'
  if (photo.review.status !== 'accepted') return 'confirm'
  if (!photo.confirmedAt) return 'confirm'
  return 'complete'
}

export function deviceState(device) {
  const states = evidenceKinds.map(kind => photoState(device.photos[kind]))
  if (!device.positionConfirmed) return 'confirm'
  return ['retake', 'missing', 'pending', 'confirm'].find(state => states.includes(state)) || 'complete'
}

export function departureIssues(survey) {
  const issues = []
  const rooms = roomsOf(survey)
  if (!survey.layoutConfirmed) issues.push({ text: 'Review and confirm the schematic layout.', type: 'layout' })
  if (!rooms.length) issues.push({ text: 'Add the rooms that need to be visited.', type: 'layout' })
  for (const room of rooms) {
    if (room.walk !== 'visited') issues.push({ text: `${room.floorName} · ${room.name}: ${room.walk === 'skipped' ? 'skipped, return to inspect' : 'not walked yet'}.`, roomId: room.id, type: 'walk' })
  }
  if (!survey.devices.length) issues.push({ text: 'Locate and add at least one electricity meter.', type: 'device' })
  for (const device of survey.devices) {
    if (!device.positionConfirmed) issues.push({ text: `${device.name}: confirm the room and marked position.`, deviceId: device.id, type: 'position' })
    for (const kind of evidenceKinds) {
      const photo = device.photos[kind]
      const status = photoState(photo)
      if (status !== 'complete') issues.push({ text: `${device.name} · ${kind === 'meter' ? 'meter close-up' : 'cabinet overview'}: ${photo?.review?.reason || statusLabels[status]}.`, deviceId: device.id, kind, type: status })
      if (kind === 'meter' && status === 'complete' && (!photo.values?.serial?.trim() || !/^\d+(\.\d+)?$/.test(photo.values?.reading || ''))) {
        issues.push({ text: `${device.name}: confirm the literal serial number and a numeric 1.8.0 reading.`, deviceId: device.id, kind, type: 'confirm' })
      }
    }
  }
  const serials = new Map()
  for (const device of survey.devices) {
    const serial = device.photos.meter?.values?.serial?.trim()
    if (!serial) continue
    if (serials.has(serial)) issues.push({ text: `${device.name} and ${serials.get(serial)} have the same serial (${serial}). Verify that two different meters were captured.`, deviceId: device.id, type: 'duplicate' })
    else serials.set(serial, device.name)
  }
  return issues
}

export function confirmEvidence(device, kind, values = {}) {
  const photo = device.photos[kind]
  if (!photo || photo.review?.status !== 'accepted') throw new Error('A successful online photo check is required before confirmation.')
  if (kind === 'meter') {
    const serial = String(values.serial || '').trim()
    const reading = String(values.reading || '').trim()
    if (!serial || serial.length > 100 || !/^\d+(\.\d+)?$/.test(reading)) throw new Error('Enter the literal serial and numeric reading (decimal dot, no thousands separators).')
    photo.values = { serial, reading }
  }
  photo.confirmedAt = new Date().toISOString()
}

export function assertSurvey(value) {
  const fail = () => { throw new Error('Invalid survey document. Keep a local export and check the file format.') }
  const text = (v, max = 120) => typeof v === 'string' && v.length > 0 && v.length <= max
  const id = v => typeof v === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(v)
  const image = v => typeof v === 'string' && (isAttachmentReference(v) || /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(v) && v.length <= 3_500_000)
  if (!value || value.schemaVersion !== 1 || !id(value.id) || !text(value.name) || typeof value.layoutConfirmed !== 'boolean' || !Array.isArray(value.floors) || value.floors.length > 12 || !Array.isArray(value.devices) || value.devices.length > 100) fail()
  for (const key of ['place','customer']) if (value[key] !== undefined && (typeof value[key] !== 'string' || value[key].length > 300)) fail()
  if (value.conversation !== undefined) {
    const conversation = value.conversation
    if (!conversation || conversation.id !== value.id || !Array.isArray(conversation.segments) || conversation.segments.length > 10000 || !Array.isArray(conversation.photos) || conversation.photos.length > 200 || !Array.isArray(conversation.recordings) || conversation.recordings.length > 100) fail()
    for (const segment of conversation.segments) if (!text(segment.speaker, 120) || typeof segment.text !== 'string' || segment.text.length > 200000) fail()
    for (const photo of conversation.photos) if (!image(photo.url) && !(photo.sample && /^\/photo\/\d+$/.test(photo.url))) fail()
    for (const recording of conversation.recordings) {
      if (!id(recording.id) || typeof recording.audioData !== 'string' || !(isAttachmentReference(recording.audioData) || /^data:(audio|video)\/[a-z0-9.+-]+(?:;codecs=[a-z0-9., -]+)?;base64,[a-zA-Z0-9+/=]+$/i.test(recording.audioData))) fail()
    }
    if (conversation.visualNotes && (!Array.isArray(conversation.visualNotes) || conversation.visualNotes.length > 200 || conversation.visualNotes.some(note => !image(note.image)))) fail()
  }
  const ids = new Set([value.id]), rooms = new Set()
  const unique = key => { if (!id(key) || ids.has(key)) fail(); ids.add(key) }
  for (const floor of value.floors) {
    unique(floor.id)
    if (!text(floor.name) || !Array.isArray(floor.rooms) || floor.rooms.length > 80 || (floor.background && !image(floor.background))) fail()
    for (const room of floor.rooms) {
      unique(room.id); rooms.add(room.id)
      if (!text(room.name) || !['visited', 'unvisited', 'skipped'].includes(room.walk) || !['x','y','width','depth'].every(k => Number.isFinite(room[k])) || room.x < 0 || room.y < 0 || room.width < 2 || room.depth < 2 || room.x + room.width > 100.01 || room.y + room.depth > 100.01) fail()
    }
  }
  for (const device of value.devices) {
    unique(device.id)
    if (!text(device.name) || !rooms.has(device.roomId) || !Number.isFinite(device.x) || !Number.isFinite(device.y) || device.x < 0 || device.x > 1 || device.y < 0 || device.y > 1 || typeof device.positionConfirmed !== 'boolean' || !device.photos) fail()
    for (const kind of evidenceKinds) {
      const photo = device.photos[kind]
      if (!photo) continue
      // Cabinet evidence can be shared by several meters; the immutable photo id may repeat.
      if (!id(photo.id) || !text(photo.name, 250) || !image(photo.url)) fail()
      if (photo.review && (!['accepted', 'retake', 'confirm'].includes(photo.review.status) || typeof photo.review.reason !== 'string' || photo.review.reason.length > 1500)) fail()
      if (photo.values && (typeof photo.values.serial !== 'string' || typeof photo.values.reading !== 'string')) fail()
      if (photo.confirmedAt && !Number.isFinite(Date.parse(photo.confirmedAt))) fail()
    }
  }
  if (typeof value.checkRequested !== 'boolean' || (value.completedAt !== null && !Number.isFinite(Date.parse(value.completedAt)))) fail()
  if (value.completedAt && departureIssues(value).length) fail()
  return value
}
