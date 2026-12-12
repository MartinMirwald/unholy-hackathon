// Syntax-check every .mjs file in the repo with `node --check`.
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const skip = new Set(['node_modules', '.git', '.venv', 'playwright-report', 'test-results'])

function find(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (skip.has(entry.name)) return []
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return find(path)
    return entry.isFile() && entry.name.endsWith('.mjs') ? [path] : []
  })
}

const files = find(root).sort()
if (!files.length) {
  console.error('No .mjs files found.')
  process.exit(1)
}

let failed = 0
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  if (result.status !== 0) {
    failed++
    console.error(`✗ ${relative(root, file)}\n${result.stderr || result.stdout}`)
  }
}
console.log(`Checked ${files.length} .mjs files, ${failed} failed.`)
process.exit(failed ? 1 : 0)
