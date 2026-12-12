// Push the offline checklist evaluation to Langfuse as a dataset run, so runs can be compared in
// Langfuse → Datasets. Called by `npm run evaluate` only when Langfuse keys are configured.
// The task is the deterministic checklist review (no model calls): each visit is one dataset item.
import { caseChecks, handWritten, simulatedVisits, visitChecks } from '../public/visit.mjs'
import { langfuse, observe } from '../langfuse.mjs'

const DATASET = 'site-visit-checklist'

const transcriptText = segments => segments.map(segment => segment.speaker + ': ' + segment.text).join('\n')

function evaluationVisits(realCases) {
  return [
    ...simulatedVisits().map(visit => ({ suite: 'scripted', visit, check: visitChecks, expected: visit.truth })),
    ...handWritten.map(visit => ({ suite: 'hand-written', visit, check: visitChecks, expected: visit.truth })),
    ...realCases.map(visit => ({ suite: 'reonic-real', visit, check: caseChecks,
      expected: { answers: visit.expected, flags: visit.actions, noFlags: visit.noActions } })),
  ]
}

async function ensureDataset(client, entries) {
  try {
    await client.api.datasets.get(DATASET)
  } catch {
    await client.api.datasets.create({ name: DATASET, description: 'Site visits with known checklist answers: scripted variants, hand-written visits and a real Reonic transcript.' })
  }
  // Items are upserted on their id, so re-running keeps one item per visit.
  for (const { suite, visit, expected } of entries) {
    await client.api.datasetItems.create({
      datasetName: DATASET, id: DATASET + '-' + visit.id,
      input: { transcript: transcriptText(visit.segments), photos: visit.photos.map(photo => photo.name) },
      expectedOutput: expected,
      metadata: { visitId: visit.id, suite },
    })
  }
}

const fieldAccuracy = async ({ output }) => ({
  name: 'field_accuracy', value: output.checked ? output.correct / output.checked : 0,
  comment: output.misses.length ? 'missed: ' + output.misses.map(miss => miss.field).join('; ') : 'all fields correct',
})

const confidentMisses = async ({ output }) => ({
  name: 'confident_wrong_answers', value: output.misses.filter(miss => miss.confidence != null && miss.confidence >= .8).length,
  comment: 'wrong answers the rules marked at least 0.8 confident',
})

const averageAccuracy = async ({ itemResults }) => {
  const values = itemResults.flatMap(result => result.evaluations).filter(e => e.name === 'field_accuracy').map(e => e.value)
  const average = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
  return { name: 'avg_field_accuracy', value: average, comment: values.length + ' visits' }
}

export async function runLangfuseExperiment({ fields, realCases }) {
  const client = langfuse()
  if (!client) return null
  const entries = evaluationVisits(realCases)
  const byId = new Map(entries.map(entry => [entry.visit.id, entry]))
  await ensureDataset(client, entries)
  const dataset = await client.dataset.get(DATASET)
  const result = await dataset.runExperiment({
    name: 'checklist-rules',
    description: 'Deterministic checklist review over the evaluation visits.',
    metadata: { mode: 'offline rules' },
    task: async item => {
      const entry = byId.get(item.metadata?.visitId)
      if (!entry) throw new Error('Unknown evaluation visit ' + item.metadata?.visitId)
      return observe('apply-checklist-rules', { asType: 'chain', input: { visitId: entry.visit.id, suite: entry.suite } }, async span => {
        const checks = entry.check(fields, entry.visit)
        const output = {
          answers: Object.fromEntries(checks.map(check => [check.field, check.actual])),
          checked: checks.length, correct: checks.filter(check => check.correct).length,
          misses: checks.filter(check => !check.correct),
        }
        span.update({ output })
        return output
      })
    },
    evaluators: [fieldAccuracy, confidentMisses],
    runEvaluators: [averageAccuracy],
  })
  return { dataset: DATASET, runName: result.runName, url: result.datasetRunUrl, average: result.runEvaluations?.[0]?.value }
}
