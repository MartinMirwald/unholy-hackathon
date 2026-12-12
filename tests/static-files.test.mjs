// Every browser module must be served. server.mjs serves an explicit allowlist (staticFiles). A module that is imported
// but missing from it loads fine on a developer's machine with a warm cache and fails for a first-time visitor
// ("Loading visit…" forever). This test walks the real import graph from the HTML entry points and every file in public/.
// The Field Atlas service worker (public/survey-sw.mjs) used to cache an offline SHELL; since the online workspace
// (Supabase saving) it only retires old installations. If a SHELL comes back, it must again cover both module graphs.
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
const classicScripts = html => [...read(html).matchAll(/<script(?![^>]*type="module")[^>]*src="([^"]+)"/g)].map(([, src]) => src)

test('the allowlist is read from server.mjs and the service worker', () => {
  assert.ok(staticFiles.size > 20 && staticFiles.has('/app.mjs'))
  // Either a caching worker with the app in its SHELL, or a worker that only retires old caches and unregisters.
  if (shell.size) assert.ok(shell.has('/app.mjs') && shell.has('/talk.mjs'))
  else {
    assert.doesNotMatch(worker, /addEventListener\('fetch'/)
    assert.match(worker, /registration\.unregister\(\)/)
  }
})

test('every module the HTML pages load, and everything they import, is in server.mjs staticFiles', () => {
  for (const html of ['public/index.html', 'public/survey.html']) {
    const entries = scripts(html)
    assert.ok(entries.length, html + ' loads a module')
    for (const src of classicScripts(html)) assert.ok(staticFiles.has(src), src + ' (a script of ' + html + ') is missing in staticFiles in server.mjs')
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
  if (!shell.size) return // retired worker: nothing is cached, so nothing can be missing
  for (const entry of ['/app.mjs', '/survey.mjs']) {
    for (const path of graph(entry)) assert.ok(shell.has(path), path + ' (reached from ' + entry + ') is missing in SHELL in public/survey-sw.mjs')
  }
  // And nothing in SHELL is a path the server would answer with 404 (install would fail as a whole).
  for (const path of shell) assert.ok(staticFiles.has(path), path + ' is in SHELL but not served')
})

test('the main page shows a reload button when its modules cannot load', () => {
  // The guard is its own file (the page's CSP, script-src 'self', blocks inline scripts and onerror attributes)
  // and loads before the app module.
  const html = read('public/index.html')
  assert.doesNotMatch(html, /<script>|\son[a-z]+="/)
  assert.ok(html.indexOf('src="/load-guard.js"') > -1 && html.indexOf('src="/load-guard.js"') < html.indexOf('src="/app.mjs"'))
  const guard = read('public/load-guard.js')
  assert.match(guard, /reonicLoadFailed/)
  assert.match(guard, /data-reload/)
  assert.match(guard, /addEventListener\('error'[\s\S]*true\)/)
})
