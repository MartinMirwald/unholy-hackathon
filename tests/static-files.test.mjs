// Every browser module must be served. server.mjs serves an explicit allowlist (staticFiles), and the Field Atlas
// service worker (public/survey-sw.mjs) caches an explicit SHELL for offline use. A module that is imported but
// missing from either list loads fine on a developer's machine with a warm cache and fails for a first-time visitor
// ("Loading visit…" forever). This test walks the real import graph from the HTML entry points and every file in public/.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = path => readFileSync(root + path, 'utf8')

// The served paths and the files behind them, read from server.mjs as written.
const server = read('server.mjs')
const block = server.slice(server.indexOf('const staticFiles = {'), server.indexOf('\n}\n', server.indexOf('const staticFiles = {')))
const staticFiles = new Map([...block.matchAll(/'([^']+)':\s*\['([^']+)'/g)].map(([, path, file]) => [path, file]))

// The service worker's SHELL: the first array plus every SHELL.push(...).
const worker = read('public/survey-sw.mjs')
const shell = new Set([...worker.matchAll(/(?:const SHELL = \[|SHELL\.push\()([^\])]*)/g)].flatMap(([, list]) => [...list.matchAll(/'([^']+)'/g)].map(([, path]) => path)))

const importMap = { three: '/vendor/three.module.js' }
const specifiers = source => [...source.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)].map(match => match[1] || match[2] || match[3])
const resolve = (specifier, from) => importMap[specifier] || new URL(specifier, 'http://app' + from).pathname

/** Every served path reachable from `entry` (a URL path), following imports through the files server.mjs serves. */
function graph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen
  seen.add(entry)
  const file = staticFiles.get(entry)
  if (!file || !/\.(mjs|js)$/.test(file)) return seen
  for (const specifier of specifiers(readFileSync(root + file, 'utf8'))) graph(resolve(specifier, entry), seen)
  return seen
}

const scripts = html => [...read(html).matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)].map(([, src]) => src)

test('the allowlist is read from server.mjs and the service worker', () => {
  assert.ok(staticFiles.size > 20 && staticFiles.has('/app.mjs'))
  assert.ok(shell.has('/app.mjs') && shell.has('/talk.mjs'))
})

test('every module the HTML pages load, and everything they import, is in server.mjs staticFiles', () => {
  for (const html of ['public/index.html', 'public/survey.html']) {
    const entries = scripts(html)
    assert.ok(entries.length, html + ' loads a module')
    for (const entry of entries) for (const path of graph(entry)) assert.ok(staticFiles.has(path), path + ' (reached from ' + html + ') is missing in staticFiles in server.mjs')
  }
})

test('every module imported by a file in public/ is served', () => {
  for (const name of readdirSync(root + 'public').filter(name => name.endsWith('.mjs'))) {
    for (const specifier of specifiers(read('public/' + name))) {
      const path = resolve(specifier, '/' + name)
      assert.ok(staticFiles.has(path), path + ' (imported by public/' + name + ') is missing in staticFiles in server.mjs')
    }
  }
})

test('the service worker caches the whole module graph of both pages, so offline reloads work', () => {
  for (const entry of ['/app.mjs', '/survey.mjs']) {
    for (const path of graph(entry)) assert.ok(shell.has(path), path + ' (reached from ' + entry + ') is missing in SHELL in public/survey-sw.mjs')
  }
  // And nothing in SHELL is a path the server would answer with 404 (install would fail as a whole).
  for (const path of shell) assert.ok(staticFiles.has(path), path + ' is in SHELL but not served')
})

test('the main page shows a reload button when its modules cannot load', () => {
  const html = read('public/index.html')
  assert.match(html, /onerror="[^"]*reonicLoadFailed/)
  assert.match(html, /data-reload/)
})
