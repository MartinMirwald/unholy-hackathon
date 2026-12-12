import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AuthError, DEMO_ACCOUNTS, DEMO_PASSWORD, ITERATIONS, SESSION_DAYS, createAuth, hashPassword, memoryStore } from '../public/auth.mjs'

// Tests run PBKDF2 with a low count (injected); the app uses ITERATIONS.
const FAST = 1000
const fresh = (options = {}) => { const store = memoryStore(); return { store, auth: createAuth(store, { iterations: FAST, ...options }) } }
const DAY = 24 * 60 * 60 * 1000
const consultant = { email: 'Weber@Example.test ', password: 'correct horse', name: 'Eva Weber', role: 'consultant', company: 'Sonnen GmbH' }

test('passwords are hashed with PBKDF2 (600k in the app, SHA-256, random salt), never stored in clear', async () => {
  assert.equal(ITERATIONS, 600_000)
  const { store, auth } = fresh()
  await auth.signUp(consultant)
  const row = await store.getAccount('weber@example.test')
  assert.equal(row.iterations, FAST, 'the row records the count it was hashed with')
  assert.ok(!JSON.stringify(row).includes('correct horse'), 'no clear password in the stored row')
  assert.equal(Buffer.from(row.salt, 'base64').length, 16)
  assert.equal(Buffer.from(row.hash, 'base64').length, 32)
  // The same password with another salt gives another hash; the same salt gives the same hash.
  const salt = Buffer.from(row.salt, 'base64')
  assert.equal(await hashPassword('correct horse', salt, FAST), row.hash)
  assert.notEqual(await hashPassword('correct horse', new Uint8Array(16), FAST), row.hash)
  const second = fresh()
  await second.auth.signUp(consultant)
  assert.notEqual((await second.store.getAccount('weber@example.test')).salt, row.salt)
})

test('sign in works with the right password only, and does not say which part was wrong', async () => {
  const { auth } = fresh()
  await auth.signUp(consultant)
  await auth.signOut()
  const user = await auth.signIn({ email: 'weber@example.test', password: 'correct horse' })
  assert.deepEqual(user, { id: user.id, email: 'weber@example.test', name: 'Eva Weber', role: 'consultant', company: 'Sonnen GmbH' })
  assert.ok(!('hash' in user) && !('salt' in user))
  await auth.signOut()
  await assert.rejects(auth.signIn({ email: 'weber@example.test', password: 'wrong horse' }), error => error instanceof AuthError && error.code === 'credentials')
  await assert.rejects(auth.signIn({ email: 'nobody@example.test', password: 'correct horse' }), error => error.code === 'credentials')
  assert.equal(await auth.currentUser(), null)
})

test('one account per email, and sign-up checks its fields', async () => {
  const { auth } = fresh()
  await auth.signUp(consultant)
  await assert.rejects(auth.signUp({ ...consultant, email: 'WEBER@example.test', role: 'homeowner' }), error => error.code === 'exists')
  await assert.rejects(auth.signUp({ ...consultant, email: 'not-an-email' }), error => error.code === 'email')
  await assert.rejects(auth.signUp({ ...consultant, email: 'a@b.test', password: 'short' }), error => error.code === 'password')
  await assert.rejects(auth.signUp({ ...consultant, email: 'a@b.test', name: ' ' }), error => error.code === 'name')
  await assert.rejects(auth.signUp({ ...consultant, email: 'a@b.test', role: 'admin' }), error => error.code === 'role')
})

test('the session: sign-up signs in, sign-out ends it, a tampered session is no session', async () => {
  const { store, auth } = fresh()
  const user = await auth.signUp({ ...consultant, role: 'homeowner' })
  assert.equal(user.company, '', 'only consultants have a company')
  assert.deepEqual(await auth.currentUser(), user)
  const session = await store.getSession()
  assert.deepEqual({ id: session.id, email: session.email }, { id: user.id, email: 'weber@example.test' })
  await store.setSession({ ...session, id: 'someone-else' })
  assert.equal(await auth.currentUser(), null)
  assert.equal(await store.getSession(), null, 'a session for no account is dropped')
  await store.setSession(session)
  await auth.signOut()
  assert.equal(await auth.currentUser(), null)
  assert.equal(await store.getSession(), null)
})

test('demo accounts are created on first use and reused after', async () => {
  const { auth } = fresh()
  const first = await auth.useDemo('consultant')
  assert.equal(first.email, DEMO_ACCOUNTS.consultant.email)
  assert.equal(first.role, 'consultant')
  await auth.signOut()
  const again = await auth.useDemo('consultant')
  assert.equal(again.id, first.id)
  const homeowner = await auth.useDemo('homeowner')
  assert.equal(homeowner.role, 'homeowner')
  assert.notEqual(homeowner.id, first.id)
  await auth.signOut()
  assert.equal((await auth.signIn({ email: DEMO_ACCOUNTS.homeowner.email, password: DEMO_PASSWORD })).id, homeowner.id)
})

test('sign-up checks the fields in the order of the form: name first', async () => {
  const { auth } = fresh()
  await assert.rejects(auth.signUp({ ...consultant, name: '', email: 'bad', password: 'x' }), error => error.code === 'name')
  await assert.rejects(auth.signUp({ ...consultant, email: 'bad', password: 'x' }), error => error.code === 'email')
  await assert.rejects(auth.signUp({ ...consultant, email: 'a@b.test', password: 'x' }), error => error.code === 'password')
})

test('an unknown email still costs a full PBKDF2 run, then fails like a wrong password', async () => {
  const { auth } = fresh()
  await auth.signUp(consultant)
  await auth.signOut()
  const subtle = globalThis.crypto.subtle
  const original = subtle.deriveBits
  const runs = []
  subtle.deriveBits = function (params, ...rest) { runs.push(params.iterations); return original.call(this, params, ...rest) }
  try {
    const unknown = await auth.signIn({ email: 'nobody@example.test', password: 'correct horse' }).catch(error => error)
    const wrong = await auth.signIn({ email: 'weber@example.test', password: 'wrong horse' }).catch(error => error)
    assert.deepEqual(runs, [FAST, FAST], 'one hash with the same cost in both cases')
    assert.equal(unknown.code, 'credentials')
    assert.equal(unknown.message, wrong.message)
  } finally { subtle.deriveBits = original }
})

test('the sign-in page of one role refuses an account of the other role, without signing in', async () => {
  const { store, auth } = fresh()
  await auth.signUp(consultant)
  await auth.signOut()
  const refused = await auth.signIn({ email: 'weber@example.test', password: 'correct horse', role: 'homeowner' }).catch(error => error)
  assert.equal(refused.code, 'wrongRole')
  assert.equal(refused.role, 'consultant')
  assert.equal(await store.getSession(), null)
  // A wrong password says nothing about the role.
  await assert.rejects(auth.signIn({ email: 'weber@example.test', password: 'wrong horse', role: 'homeowner' }), error => error.code === 'credentials')
  assert.equal((await auth.signIn({ email: 'weber@example.test', password: 'correct horse', role: 'consultant' })).role, 'consultant')
})

test('nobody can register a demo email; a demo row that no longer opens is replaced by useDemo', async () => {
  const { store, auth } = fresh()
  await assert.rejects(auth.signUp({ ...consultant, email: ' DEMO@consultant.test' }), error => error.code === 'reserved')
  await assert.rejects(auth.signUp({ ...consultant, role: 'homeowner', email: DEMO_ACCOUNTS.homeowner.email }), error => error.code === 'reserved')
  // A row with the demo email but another password (from an older version, or edited by hand).
  const salt = new Uint8Array(16).fill(3)
  await store.putAccount({ id: 'squatter', email: DEMO_ACCOUNTS.consultant.email, name: 'Someone', role: 'consultant', company: '', salt: Buffer.from(salt).toString('base64'), iterations: FAST, hash: await hashPassword('their own password', salt, FAST) })
  const demo = await auth.useDemo('consultant')
  assert.notEqual(demo.id, 'squatter')
  assert.equal(demo.name, DEMO_ACCOUNTS.consultant.name)
  await auth.signOut()
  assert.equal((await auth.signIn({ email: DEMO_ACCOUNTS.consultant.email, password: DEMO_PASSWORD })).id, demo.id)
  // A demo email held by the other role is replaced too.
  await store.putAccount({ ...(await store.getAccount(DEMO_ACCOUNTS.consultant.email)), role: 'homeowner' })
  assert.equal((await auth.useDemo('consultant')).role, 'consultant')
})

test('rows hashed with fewer iterations are re-hashed at the next sign-in', async () => {
  const store = memoryStore()
  const old = createAuth(store, { iterations: 500 })
  await old.signUp(consultant)
  const before = await store.getAccount('weber@example.test')
  assert.equal(before.iterations, 500)
  const auth = createAuth(store, { iterations: FAST })
  await auth.signIn({ email: 'weber@example.test', password: 'correct horse' })
  const after = await store.getAccount('weber@example.test')
  assert.equal(after.iterations, FAST)
  assert.notEqual(after.salt, before.salt)
  assert.notEqual(after.hash, before.hash)
  assert.equal(after.id, before.id)
  await auth.signOut()
  assert.equal((await auth.signIn({ email: 'weber@example.test', password: 'correct horse' })).id, before.id)
  // A wrong password never rewrites the row.
  await assert.rejects(createAuth(store, { iterations: 2000 }).signIn({ email: 'weber@example.test', password: 'nope nope' }))
  assert.equal((await store.getAccount('weber@example.test')).iterations, FAST)
  // Rows from before the count was stored were hashed with 200k.
  const legacySalt = new Uint8Array(16).fill(9)
  await store.putAccount({ ...after, salt: Buffer.from(legacySalt).toString('base64'), iterations: undefined, hash: await hashPassword('correct horse', legacySalt, 200_000) })
  await auth.signIn({ email: 'weber@example.test', password: 'correct horse' })
  assert.equal((await store.getAccount('weber@example.test')).iterations, undefined, 'already stronger than this test count')
  await createAuth(store, { iterations: 200_001 }).signIn({ email: 'weber@example.test', password: 'correct horse' })
  assert.equal((await store.getAccount('weber@example.test')).iterations, 200_001)
})

test('a session lasts 30 days; sessionId() tells the signed-in id synchronously', async () => {
  let clock = Date.UTC(2026, 0, 1)
  const { store, auth } = fresh({ now: () => clock })
  assert.equal(SESSION_DAYS, 30)
  assert.equal(auth.sessionId(), null)
  const user = await auth.signUp(consultant)
  assert.equal((await store.getSession()).expiresAt, clock + 30 * DAY)
  assert.equal(auth.sessionId(), user.id)
  clock += 29 * DAY
  assert.equal((await auth.currentUser()).id, user.id)
  clock += 2 * DAY
  assert.equal(auth.sessionId(), null, 'expired')
  assert.equal(await auth.currentUser(), null)
  assert.equal(await store.getSession(), null, 'an expired session is removed')
  // A session without an end date (older versions) is not accepted.
  await store.setSession({ id: user.id, email: user.email })
  assert.equal(await auth.currentUser(), null)
  // A store that cannot answer synchronously: unknown, not "signed out".
  const { peekSession, ...slow } = memoryStore()
  assert.equal(createAuth(slow).sessionId(), undefined)
})
