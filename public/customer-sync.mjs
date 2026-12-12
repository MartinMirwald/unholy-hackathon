import { attachmentHash, attachmentPayloadOffset, isAttachmentData, mapAttachments } from './survey-assets.mjs'

const customers = '/api/survey/customers'
const assets = '/api/survey/assets/'
// Vercel functions limit incoming bodies. Each part is a valid, independently hashed data URL.
const partSize = 2_000_000

async function request(path, data) {
  const signal = AbortSignal.timeout(120_000)
  const response = await fetch(path, data === undefined ? { cache: 'no-store', signal } : {
    signal,
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(result.error || 'Customer sync failed.'), { status: response.status })
  return result
}

function dataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export const listCustomers = async () => (await request(customers)).records

export async function uploadCustomer(record) {
  const { sync, ...document } = record
  document.state = { ...document.state }
  document.state.recordings = await Promise.all((document.state.recordings || []).map(async capture => {
    const { audio, ...rest } = capture
    if (audio instanceof Blob) rest.audioData = await dataURL(audio)
    return rest
  }))
  const snapshot = await packAttachments(document)
  return request(customers + '/' + record.id, { document: snapshot, expectedVersion: sync.version, saveId: sync.pending })
}

export async function packAttachments(document, uploaded = new Set()) {
  return mapAttachments(document, async value => {
    if (!value.startsWith('data:')) return value
    if (!isAttachmentData(value)) throw new Error('Unsupported attachment format.')
    const offsetStart = attachmentPayloadOffset(value)
    const header = value.slice(0, offsetStart)
    const parts = []
    for (let offset = offsetStart; offset < value.length; offset += partSize) {
      const data = header + value.slice(offset, offset + partSize)
      const hash = await attachmentHash(data)
      if (!uploaded.has(hash)) {
        await request(assets + hash, { data })
        uploaded.add(hash)
      }
      parts.push(hash)
    }
    if (!parts.length) return value
    return parts.length === 1 ? 'asset:' + parts[0] : 'asset-parts:' + parts.join(',')
  })
}

export async function unpackAttachments(document) {
  const downloads = new Map()
  return mapAttachments(document, async value => {
    const hashes = value.startsWith('asset-parts:') ? value.slice('asset-parts:'.length).split(',')
      : value.startsWith('asset:') ? [value.slice(6)] : null
    if (!hashes) return value
    let combined = ''
    for (const hash of hashes) {
      if (!downloads.has(hash)) downloads.set(hash, request(assets + hash))
      const { data } = await downloads.get(hash)
      if (await attachmentHash(data) !== hash) throw new Error('An attachment failed its integrity check.')
      combined += combined ? data.slice(attachmentPayloadOffset(data)) : data
    }
    return combined
  })
}

export async function downloadCustomer(id) {
  const { version, document } = await request(customers + '/' + id)
  const record = await unpackAttachments(document)
  for (const capture of record.state.recordings || []) {
    if (typeof capture.audioData === 'string' && /^data:(audio|video)\//i.test(capture.audioData)) {
      capture.audio = await (await fetch(capture.audioData)).blob()
      delete capture.audioData
    }
  }
  return { ...record, sync: { version } }
}
