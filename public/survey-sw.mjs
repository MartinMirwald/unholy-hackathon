// Retire installations from previous releases, including devices opening a cached shell.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('field-atlas-')) await caches.delete(key)
  await self.clients.claim()
  await self.registration.unregister()
})()))
