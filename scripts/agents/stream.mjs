// Reads `claude -p --output-format stream-json --verbose` on stdin, prints readable
// progress for the Orca tab, and writes the final message to the file in argv[2].
// Exits 1 when the run ends in an error or without a final message.
import { writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const out = process.argv[2]
let result = null

const short = (value, n = 140) => {
  const s = typeof value === 'string' ? value : JSON.stringify(value)
  return s.length > n ? s.slice(0, n) + '…' : s
}

for await (const line of createInterface({ input: process.stdin })) {
  let event
  try { event = JSON.parse(line) } catch { continue }
  if (event.type === 'assistant') {
    for (const part of event.message?.content ?? []) {
      if (part.type === 'text' && part.text.trim()) console.log(`\n${short(part.text.trim(), 400)}`)
      if (part.type === 'tool_use') console.log(`  → ${part.name} ${short(part.input?.command ?? part.input?.file_path ?? part.input?.pattern ?? part.input)}`)
    }
  } else if (event.type === 'result') {
    result = event
  }
}

if (!result || result.is_error || typeof result.result !== 'string' || !result.result.trim()) {
  console.error(`\n✗ no final message (${result?.subtype ?? 'stream ended'})`)
  process.exit(1)
}
writeFileSync(out, result.result.trim() + '\n')
const cost = result.total_cost_usd != null ? ` · $${result.total_cost_usd.toFixed(2)}` : ''
console.log(`\n✓ wrote ${out} · ${Math.round((result.duration_ms ?? 0) / 1000)}s${cost}`)
