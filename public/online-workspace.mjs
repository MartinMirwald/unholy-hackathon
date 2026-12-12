// The words can be passed in (the main app passes them in its own language); the Field Atlas uses the defaults.
export function requireConnection({ label = 'Connection required', title = 'Internet connection required',
  text = 'Reconnect to view or edit the workspace. Changes are saved to the server while you are online.' } = {}) {
  const notice = document.createElement('dialog')
  notice.setAttribute('aria-label', label)
  const heading = document.createElement('h2')
  heading.textContent = title
  const message = document.createElement('p')
  message.textContent = text
  notice.append(heading, message)
  document.body.append(notice)
  notice.addEventListener('cancel', event => event.preventDefault())
  function update() {
    if (navigator.onLine && notice.open) notice.close()
    if (!navigator.onLine && !notice.open) notice.showModal()
  }
  window.addEventListener('offline', update)
  window.addEventListener('online', update)
  update()
}

export async function retireOfflineWorkspace() {
  if ('serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations()
    await Promise.allSettled(registrations.filter(registration =>
      [registration.active, registration.waiting, registration.installing]
        .some(worker => worker && new URL(worker.scriptURL).pathname === '/survey-sw.mjs'))
      .map(registration => registration.update()))
  }
  if ('caches' in window) {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith('field-atlas-')).map(key => caches.delete(key)))
  }
}

// Read the previous release's drafts only when the user requests an upload.
export function readPreviousRecords(database, store) {
  if (!window.indexedDB) return Promise.resolve([])
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database)
    open.onupgradeneeded = () => open.transaction.abort()
    open.onerror = () => {
      if (open.error?.name === 'AbortError') resolve([])
      else reject(open.error)
    }
    open.onsuccess = () => {
      const db = open.result
      if (!db.objectStoreNames.contains(store)) { db.close(); resolve([]); return }
      const read = db.transaction(store).objectStore(store).getAll()
      read.onsuccess = () => { db.close(); resolve(read.result) }
      read.onerror = () => { db.close(); reject(read.error) }
    }
  })
}
