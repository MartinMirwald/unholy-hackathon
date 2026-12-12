// Prototype sign-in for consultants and homeowners.
//
// HONEST LIMITS: this is browser-only auth for a demo. Accounts live in this browser's IndexedDB and the
// signed-in user in localStorage. Passwords are never stored in clear (PBKDF2, SHA-256, 200k iterations,
// random salt per account), but anyone with access to this device and its browser profile can read the
// account rows and edit the session. It keeps records apart per user on a shared demo device; it does NOT
// protect data against someone holding the device. The planned replacement is Supabase Auth: swap the
// store below (getAccount, putAccount, getSession, setSession) for one backed by Supabase and keep the
// rest of the app unchanged.

export const ROLES = ['consultant', 'homeowner']
export const ITERATIONS = 200_000
export const MIN_PASSWORD = 8
/** One password for both demo accounts, shown in the sign-in hint and in the README. */
export const DEMO_PASSWORD = 'reonic-demo'
export const DEMO_ACCOUNTS = {
  consultant: { email: 'demo@consultant.test', name: 'Demo Consultant', company: 'Reonic Demo GmbH' },
  homeowner: { email: 'demo@homeowner.test', name: 'Demo Homeowner' },
}

const bytesToBase64 = bytes => btoa(String.fromCharCode(...bytes))
const base64ToBytes = text => Uint8Array.from(atob(text), char => char.charCodeAt(0))
const normalEmail = email => String(email ?? '').trim().toLowerCase()
const randomId = () => globalThis.crypto.randomUUID?.() || bytesToBase64(globalThis.crypto.getRandomValues(new Uint8Array(16))).replace(/[^a-z0-9]/gi, '')

/** PBKDF2-SHA-256 of a password with the given salt (bytes). Returns the 256-bit hash as base64. */
export async function hashPassword(password, salt, iterations = ITERATIONS) {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new AuthError('unsupported', 'This browser cannot hash passwords (WebCrypto is missing).')
  const key = await subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveBits'])
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256)
  return bytesToBase64(new Uint8Array(bits))
}

/** Same length, every byte compared: no early exit on the first difference. */
function sameText(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index)
  return diff === 0
}

export class AuthError extends Error {
  constructor(code, message) { super(message); this.code = code }
}

/** What the rest of the app may see of an account: never the salt or the hash. */
export const publicUser = account => account && { id: account.id, email: account.email, name: account.name, role: account.role, company: account.company || '' }

/**
 * The auth service. `store` is the whole storage interface:
 *   getAccount(email) -> account | null, putAccount(account), getSession() -> { id, email } | null, setSession(value | null)
 * Swap it for a Supabase-backed store later; nothing else needs to change.
 */
export function createAuth(store) {
  async function signUp({ email, password, name, role, company = '' }) {
    email = normalEmail(email)
    name = String(name ?? '').trim()
    if (!ROLES.includes(role)) throw new AuthError('role', 'Choose consultant or homeowner.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AuthError('email', 'Enter a valid email address.')
    if (String(password ?? '').length < MIN_PASSWORD) throw new AuthError('password', 'Use at least ' + MIN_PASSWORD + ' characters for the password.')
    if (!name) throw new AuthError('name', 'Enter your name.')
    if (await store.getAccount(email)) throw new AuthError('exists', 'An account with this email already exists. Sign in instead.')
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16))
    const account = { id: randomId(), email, name, role, company: role === 'consultant' ? String(company ?? '').trim() : '',
      salt: bytesToBase64(salt), iterations: ITERATIONS, hash: await hashPassword(password, salt, ITERATIONS), created: Date.now() }
    await store.putAccount(account)
    await store.setSession({ id: account.id, email })
    return publicUser(account)
  }

  async function signIn({ email, password }) {
    const account = await store.getAccount(normalEmail(email))
    // One message for "no such account" and "wrong password", so the form does not reveal which emails exist.
    const wrong = new AuthError('credentials', 'Email or password is not right.')
    if (!account) throw wrong
    const hash = await hashPassword(String(password ?? ''), base64ToBytes(account.salt), account.iterations || ITERATIONS)
    if (!sameText(hash, account.hash)) throw wrong
    await store.setSession({ id: account.id, email: account.email })
    return publicUser(account)
  }

  async function signOut() { await store.setSession(null) }

  async function currentUser() {
    const session = await store.getSession()
    if (!session?.email) return null
    const account = await store.getAccount(session.email)
    return account && account.id === session.id ? publicUser(account) : null
  }

  /** The one-tap demo account of a role: created on first use, then signed in. */
  async function useDemo(role) {
    const demo = DEMO_ACCOUNTS[role]
    if (!demo) throw new AuthError('role', 'Choose consultant or homeowner.')
    if (await store.getAccount(demo.email)) return signIn({ email: demo.email, password: DEMO_PASSWORD })
    return signUp({ ...demo, role, password: DEMO_PASSWORD })
  }

  return { signUp, signIn, signOut, currentUser, useDemo }
}

/** In-memory store for tests and for browsers without IndexedDB. */
export function memoryStore() {
  const accounts = new Map()
  let session = null
  return {
    getAccount: async email => accounts.get(email) || null,
    putAccount: async account => { accounts.set(account.email, structuredClone(account)) },
    getSession: async () => session,
    setSession: async value => { session = value ? { ...value } : null },
  }
}

/** The browser store: accounts in IndexedDB ("reonic-auth"), the session in localStorage ("session"). */
export function browserStore() {
  if (!globalThis.indexedDB) return memoryStore()
  let opened
  const db = () => opened ||= new Promise((resolve, reject) => {
    const open = indexedDB.open('reonic-auth', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('accounts')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  const run = (mode, work) => db().then(database => new Promise((resolve, reject) => {
    const request = work(database.transaction('accounts', mode).objectStore('accounts'))
    request.onsuccess = () => resolve(request.result ?? null)
    request.onerror = () => reject(request.error)
  }))
  return {
    getAccount: email => run('readonly', store => store.get(email)),
    putAccount: account => run('readwrite', store => store.put(account, account.email)),
    getSession: async () => { try { return JSON.parse(localStorage.getItem('session') || 'null') } catch { return null } },
    setSession: async value => { if (value) localStorage.setItem('session', JSON.stringify(value)); else localStorage.removeItem('session') },
  }
}
