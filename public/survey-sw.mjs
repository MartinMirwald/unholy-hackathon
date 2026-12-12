const CACHE = 'field-atlas-v15'
const SHELL = ['/survey', '/survey.mjs', '/survey-model.mjs', '/survey-scene.mjs', '/survey.css', '/manifest.webmanifest', '/survey-icon.svg', '/survey-icon-192.png', '/survey-icon-512.png', '/vendor/three.module.js', '/vendor/three.core.js', '/vendor/OrbitControls.js', '/', '/app.mjs', '/visit.mjs', '/style.css', '/realtime.mjs', '/photo-review.mjs', '/photo-labels.mjs', '/numbers.mjs', '/ui-language.mjs', '/ui-language.css']
SHELL.push('/survey-assets.mjs')
// The conversation workspace imports its offline fact extractor; without it the embedded visit cannot start offline.
SHELL.push('/transcript-rules.mjs', '/home.mjs', '/guide.mjs', '/customer.mjs')
// customer.mjs imports the answer checks of the homeowner check-in.
SHELL.push('/answer-check.mjs', '/customer-agenda.mjs')
// customer.mjs and home.mjs import the on-site notice of a finished check-in.
SHELL.push('/onsite-notice.mjs')
// app.mjs imports the language dictionaries and the prototype sign-in.
SHELL.push('/i18n.mjs', '/auth.mjs', '/account.mjs')
// guide.mjs and customer.mjs import the guided camera.
SHELL.push('/camera.mjs')
// guide.mjs imports the guided Talk step.
SHELL.push('/talk.mjs')
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting())))
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('field-atlas-') && key !== CACHE) await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method === 'GET' && url.origin === self.location.origin && url.pathname === '/api/bootstrap') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE)
      try { const response = await fetch(event.request); if (response.ok) await cache.put(url.pathname, response.clone()); return response }
      catch { return await cache.match(url.pathname) || new Response(JSON.stringify({error:'Open the conversation once online before using it offline.'}), {status:503, headers:{'Content-Type':'application/json'}}) }
    })())
    return
  }
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !SHELL.includes(url.pathname)) return
  // Network first, so a new version of the app is never hidden behind an old cache. The cache is the offline copy.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    try {
      const response = await fetch(event.request, { cache: 'no-cache' })
      if (response.ok) await cache.put(url.pathname, response.clone())
      return response
    } catch { return await cache.match(url.pathname) || Response.error() }
  })())
})
