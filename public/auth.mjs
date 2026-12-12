// Prototype sign-in for consultants and homeowners.
//
// HONEST LIMITS: this is browser-only auth for a demo. Accounts live in this browser's IndexedDB and the
// signed-in user in localStorage. Passwords are never stored in clear (PBKDF2, SHA-256, 600k iterations,
// random salt per account; older rows are re-hashed at the next sign-in), and a session ends after 30 days, but anyone with access to this device and its browser profile can read the
// account rows and edit the session. It keeps records apart per user on a shared demo device; it does NOT
// protect data against someone holding the device. The planned replacement is Supabase Auth: swap the
// store below (getAccount, putAccount, getSession, setSession) for one backed by Supabase and keep the
// rest of the app unchanged.

export const ROLES = ['consultant', 'homeowner']
export const ITERATIONS = 600_000
/** Rows written before `iterations` was stored used this count. */
const LEGACY_ITERATIONS = 200_000
/** How long a session lasts. */
export const SESSION_DAYS = 30
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000
// An unknown email still costs one full hash (against this fixed salt), so the time taken does not say which emails exist.
const DUMMY_SALT = new Uint8Array(16).fill(7)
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
const demoEmails = new Set(Object.values(DEMO_ACCOUNTS).map(demo => demo.email))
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
 *   getAccount(email) -> account | null, putAccount(account), getSession() -> { id, email, expiresAt } | null, setSession(value | null),
 *   and optionally peekSession() -> the same, synchronously (for checks that cannot wait, such as before a save).
 * Swap it for a Supabase-backed store later; nothing else needs to change.
 * `options.iterations` lowers the PBKDF2 cost in tests only; `options.now` is the clock.
 */
export function createAuth(store, { iterations = ITERATIONS, now = () => Date.now() } = {}) {
  const startSession = account => store.setSession({ id: account.id, email: account.email, expiresAt: now() + SESSION_MS })
  const live = session => Boolean(session?.email && session.id && Number(session.expiresAt) > now())

  /** A new account row with a fresh salt. Writes it (replacing any row with this email) and signs it in. */
  async function createAccount({ email, password, name, role, company = '' }) {
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16))
    const account = { id: randomId(), email, name, role, company: role === 'consultant' ? String(company ?? '').trim() : '',
      salt: bytesToBase64(salt), iterations, hash: await hashPassword(password, salt, iterations), created: now() }
    await store.putAccount(account)
    await startSession(account)
    return publicUser(account)
  }

  // Checks follow the order of the form: name, email, password.
  async function signUp({ email, password, name, role, company = '' }) {
    email = normalEmail(email)
    name = String(name ?? '').trim()
    if (!ROLES.includes(role)) throw new AuthError('role', 'Choose consultant or homeowner.')
    if (!name) throw new AuthError('name', 'Enter your name.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AuthError('email', 'Enter a valid email address.')
    if (String(password ?? '').length < MIN_PASSWORD) throw new AuthError('password', 'Use at least ' + MIN_PASSWORD + ' characters for the password.')
    // The demo emails belong to the one-tap demo accounts: nobody can register them with another password.
    if (demoEmails.has(email)) throw new AuthError('reserved', 'This email belongs to a demo account. Use another email.')
    if (await store.getAccount(email)) throw new AuthError('exists', 'An account with this email already exists. Sign in instead.')
    return createAccount({ email, password, name, role, company })
  }

  /** `role` (optional): the sign-in page's role. An account of the other role is refused, after the password check. */
  async function signIn({ email, password, role }) {
    const account = await store.getAccount(normalEmail(email))
    // One message for "no such account" and "wrong password", so the form does not reveal which emails exist.
    const wrong = new AuthError('credentials', 'Email or password is not right.')
    if (!account) {
      await hashPassword(String(password ?? ''), DUMMY_SALT, iterations)
      throw wrong
    }
    const rounds = account.iterations || LEGACY_ITERATIONS
    const hash = await hashPassword(String(password ?? ''), base64ToBytes(account.salt), rounds)
    if (!sameText(hash, account.hash)) throw wrong
    if (role && account.role !== role) {
      const error = new AuthError('wrongRole', 'This is a ' + account.role + ' account. Sign in on the ' + account.role + ' page.')
      error.role = account.role
      throw error
    }
    // Hashed with fewer rounds than today: hash again now, while the password is at hand.
    if (rounds < iterations) {
      const salt = globalThis.crypto.getRandomValues(new Uint8Array(16))
      await store.putAccount({ ...account, salt: bytesToBase64(salt), iterations, hash: await hashPassword(String(password ?? ''), salt, iterations) })
    }
    await startSession(account)
    return publicUser(account)
  }

  async function signOut() { await store.setSession(null) }

  async function currentUser() {
    const session = await store.getSession()
    if (!session) return null
    if (!live(session)) { await store.setSession(null); return null }
    const account = await store.getAccount(session.email)
    if (account && account.id === session.id) return publicUser(account)
    // A session for no account (or someone else's id) is no session: drop it, so every tab agrees.
    await store.setSession(null)
    return null
  }

  /** The signed-in id as the store has it right now (null when signed out or expired), or undefined when the store cannot tell synchronously. */
  function sessionId() {
    if (typeof store.peekSession !== 'function') return undefined
    const session = store.peekSession()
    return live(session) ? session.id : null
  }

  /** The one-tap demo account of a role: created on first use, then signed in. A demo row that no longer opens with the
   *  demo password (or has the other role) is replaced by a fresh one. */
  async function useDemo(role) {
    const demo = DEMO_ACCOUNTS[role]
    if (!demo) throw new AuthError('role', 'Choose consultant or homeowner.')
    const existing = await store.getAccount(demo.email)
    if (existing?.role === role) {
      try { return await signIn({ email: demo.email, password: DEMO_PASSWORD, role }) }
      catch (error) { if (error.code !== 'credentials') throw error }
    }
    return createAccount({ ...demo, role, password: DEMO_PASSWORD })
  }

  return { signUp, signIn, signOut, currentUser, sessionId, useDemo }
}

/** In-memory store for tests and for browsers without IndexedDB. */
export function memoryStore() {
  const accounts = new Map()
  let session = null
  return {
    getAccount: async email => accounts.get(email) || null,
    putAccount: async account => { accounts.set(account.email, structuredClone(account)) },
    getSession: async () => session,
    peekSession: () => session,
    setSession: async value => { session = value ? { ...value } : null },
  }
}

/** The browser store: accounts in IndexedDB ("reonic-auth"), the session in localStorage ("session"). */
export function browserStore() {
  if (!globalThis.indexedDB) return memoryStore()
  const readSession = () => { try { return JSON.parse(localStorage.getItem('session') || 'null') } catch { return null } }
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
    getSession: async () => readSession(),
    peekSession: () => readSession(),
    setSession: async value => { if (value) localStorage.setItem('session', JSON.stringify(value)); else localStorage.removeItem('session') },
  }
}
