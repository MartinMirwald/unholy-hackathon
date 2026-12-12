import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AuthError, DEMO_ACCOUNTS, DEMO_PASSWORD, ITERATIONS, createAuth, hashPassword, memoryStore } from '../public/auth.mjs'

const fresh = () => { const store = memoryStore(); return { store, auth: createAuth(store) } }
const consultant = { email: 'Weber@Example.test ', password: 'correct horse', name: 'Eva Weber', role: 'consultant', company: 'Sonnen GmbH' }

test('passwords are hashed with PBKDF2 (200k, SHA-256, random salt), never stored in clear', async () => {
  const { store, auth } = fresh()
  await auth.signUp(consultant)
  const row = await store.getAccount('weber@example.test')
  assert.equal(row.iterations, ITERATIONS)
  assert.equal(ITERATIONS, 200_000)
  assert.ok(!JSON.stringify(row).includes('correct horse'), 'no clear password in the stored row')
  assert.equal(Buffer.from(row.salt, 'base64').length, 16)
  assert.equal(Buffer.from(row.hash, 'base64').length, 32)
  // The same password with another salt gives another hash; the same salt gives the same hash.
  const salt = Buffer.from(row.salt, 'base64')
  assert.equal(await hashPassword('correct horse', salt), row.hash)
  assert.notEqual(await hashPassword('correct horse', new Uint8Array(16)), row.hash)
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
  assert.deepEqual(await store.getSession(), { id: user.id, email: 'weber@example.test' })
  await store.setSession({ id: 'someone-else', email: 'weber@example.test' })
  assert.equal(await auth.currentUser(), null)
  await store.setSession({ id: user.id, email: 'weber@example.test' })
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
