import { execFile } from 'node:child_process'
import { readingValue } from './public/photo-review.mjs'

const serial = value => {
  const text = String(value ?? '').trim()
  return /^(?=[A-Z0-9 /.-]{5,40}$)(?=(?:\D*\d){4})[A-Z0-9][A-Z0-9 /.-]*$/i.test(text) ? text : null
}
const serialKey = value => value.toUpperCase().replace(/\s+/g, '')

export function runMeterOcr(python, script, image) {
  return new Promise((resolve, reject) => {
    const child = execFile(python, [script], { timeout: 90_000, maxBuffer: 512_000, windowsHide: true }, (error, stdout) => {
      if (error) return reject(error)
      try { resolve(JSON.parse(stdout)) } catch (failure) { reject(failure) }
    })
    child.stdin.on('error', reject)
    child.stdin.end(Buffer.from(image.split(',')[1], 'base64'))
  })
}

export function verifyMeterText(first, readings, rawSerial, lines) {
  if (first?.role !== 'meter' || first.issues?.length) return {}
  const markers = new Set(first.markers)
  const ocr = Array.isArray(lines) ? lines.filter(line => line.score >= .9).map(line => line.text) : []
  const candidates = {
    meterReading: ocr.map(line => readingValue('meterReading', line.match(/^\s*1\s*[.]\s*8\s*[.]\s*0(?:\s*:\s*|\s+)(\d+(?:[.,]\d+)?)\s*(?:kWh)?\s*$/i)?.[1])).filter(Boolean),
    meterNumber: ocr.map(line => serial(line.match(/^\s*(?:z[aä]hler(?:nummer|[- ]?nr\.?)|serial(?:\s+(?:number|no\.?))?|s\/n)\s*[:#]?\s+(.+)$/i)?.[1])).filter(Boolean),
  }
  const proposals = {
    meterReading: markers.has('consumption_180_and_value') ? readingValue('meterReading', readings?.meterReading?.value) : null,
    meterNumber: markers.has('separately_readable_meter_serial') ? serial(rawSerial) : null,
  }
  return Object.fromEntries(Object.entries(proposals).flatMap(([key, proposal]) => {
    const normalize = key === 'meterNumber' ? serialKey : value => value
    const distinct = new Map(candidates[key].map(value => [normalize(value), value]))
    if (key === 'meterNumber' && proposal && ocr.some(line => serial(line) && serialKey(line.trim()) === serialKey(proposal))) {
      distinct.set(serialKey(proposal), proposal)
    }
    const value = proposal || (distinct.size === 1 ? distinct.values().next().value : null)
    if (!value) return []
    const verified = Boolean(proposal && first.clarity === 'clear' && distinct.size === 1 && distinct.has(normalize(proposal)))
    return [[key, { value, status: verified ? 'verified' : 'review',
      ...(distinct.size === 1 && !distinct.has(normalize(value)) ? { alternative: distinct.values().next().value } : {}) }]]
  }))
}
