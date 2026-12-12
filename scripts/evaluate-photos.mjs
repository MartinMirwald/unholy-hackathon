import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import AdmZip from 'adm-zip'
import { photoLabels } from '../public/photo-labels.mjs'
import { parseNumber } from '../public/numbers.mjs'

const { values } = parseArgs({ options: { url: { type: 'string', default: 'http://localhost:4173' }, ids: { type: 'string' } } })
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const zip = new AdmZip(join(root, '2026_12_11_munich_csse_Hackathon', 'Hackathon Images (1).zip'))
const images = zip.getEntries().filter(entry => entry.entryName.startsWith('Hackathon Images/') && entry.name.endsWith('.jpeg'))
const ids = values.ids ? values.ids.split(',').map(Number) : images.map((_, index) => index)
const endpoint = new URL('/api/analyze-photo', values.url)
// Groups this run's photo reviews into one Langfuse session when the server traces.
const session = 'photo-evaluation-' + Date.now()

// Manually inspected examples. The rest are an exploratory pass without a presumed label.
const expectedRoles = new Map([[0,'tile'], [7,'tile'], [15,'roof'], [17,'tile'], [19,'cabinet'], [23,'roof'], [34,'cabinet'], [41,'tile']])
const shouldHold = new Set([2, 6, 11, 12, 20, 21, 24, 29, 31, 35, 36, 42])
const results = []
for (let start = 0; start < ids.length; start += 6) {
  const batch = await Promise.all(ids.slice(start, start + 6).map(async id => {
    const entry = images[id]
    if (!entry) return { id, status: 'error', error: 'Unknown image index' }
    try {
      const image = 'data:image/jpeg;base64,' + zip.readFile(entry).toString('base64')
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Visit-Id': session },
        body: JSON.stringify({ image, expected: null }),
        signal: AbortSignal.timeout(240_000),
      })
      const review = await response.json()
      if (!response.ok) throw new Error(review.error || 'HTTP ' + response.status)
      const expected = expectedRoles.get(id) || (shouldHold.has(id) ? 'hold' : null)
      const correct = expected === 'hold' ? !review.slots.length : expected ? review.role === expected && review.status === 'accepted' : null
      // The reading step against our hand-written labels: every labelled fact is one check.
      const read = review.findings?.facts || {}
      const facts = Object.entries(photoLabels[id]?.facts || {}).map(([key, value]) => ({
        key, expected: value, read: read[key] ?? null,
        correct: key === 'meterReading' ? Math.floor(parseNumber(read[key], 'en') ?? -1) === Math.floor(parseNumber(value, 'en')) : String(read[key] ?? '').toLowerCase() === String(value).toLowerCase(),
      }))
      // A fact the model reports that the label does not have. Not wrong by itself, but worth a look.
      const extra = Object.keys(read).filter(key => !(key in (photoLabels[id]?.facts || {})))
      return { id, status: review.status, role: review.role, assigned: review.slots.length, reason: review.quality[0]?.en, expected, correct,
        caption: review.findings?.caption, suggested: review.findings?.suggested?.length || 0, facts, extra }
    } catch (error) {
      return { id, status: 'error', error: error.message }
    }
  }))
  for (const item of batch) {
    results.push(item)
    console.log(JSON.stringify(item))
  }
}
console.log(JSON.stringify({ total: results.length, byStatus: results.reduce((counts, item) => {
  counts[item.status] = (counts[item.status] || 0) + 1
  return counts
}, {}), labeled: results.filter(item => item.expected).length, matching: results.filter(item => item.correct).length,
  reading: { labelledFacts: results.flatMap(item => item.facts || []).length, matching: results.flatMap(item => item.facts || []).filter(fact => fact.correct).length,
    misses: results.flatMap(item => (item.facts || []).filter(fact => !fact.correct).map(fact => item.id + ' ' + fact.key + ': expected ' + fact.expected + ', read ' + fact.read)) } }))
if (results.some(item => item.status === 'error')) process.exitCode = 1
