import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import cookieParser from 'cookie-parser'
import express from 'express'
import jwt from 'jsonwebtoken'
import { createServer } from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import app from '../src/app.js'
import { authCookieOptions, createSessionToken, getJwtSecret } from '../src/config/auth.js'
import { authenticate, requireRole } from '../src/middleware/auth.js'
import { User } from '../src/models/User.js'
import { createAuthRouter, hashVerificationCode } from '../src/routes/auth.js'

const testSecret = 'test-secret-with-more-than-thirty-two-characters'

test('JWT configuration rejects the long placeholder from the environment example', () => {
  assert.throws(() => getJwtSecret('REPLACE_WITH_A_RANDOM_SECRET_AT_LEAST_32_CHARACTERS_LONG'), /non-placeholder/)
  assert.equal(getJwtSecret(testSecret), testSecret)
})

test('production auth cookies are secure and support the configured site arrangement', (context) => {
  const originalNodeEnv = process.env.NODE_ENV
  const originalSameSite = process.env.AUTH_COOKIE_SAME_SITE
  context.after(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv
    if (originalSameSite === undefined) delete process.env.AUTH_COOKIE_SAME_SITE
    else process.env.AUTH_COOKIE_SAME_SITE = originalSameSite
  })

  process.env.NODE_ENV = 'production'
  delete process.env.AUTH_COOKIE_SAME_SITE
  assert.deepEqual(authCookieOptions(), {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    path: '/api',
  })

  process.env.AUTH_COOKIE_SAME_SITE = 'lax'
  assert.equal(authCookieOptions().sameSite, 'lax')
  process.env.AUTH_COOKIE_SAME_SITE = 'invalid'
  assert.throws(authCookieOptions, /AUTH_COOKIE_SAME_SITE/)
})

async function listen(context, targetApp = app) {
  const server = createServer(targetApp)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  const address = server.address()
  return `http://127.0.0.1:${address.port}`
}

function authTestApp(options) {
  const testApp = express()
  testApp.use(express.json(), cookieParser())
  testApp.use('/api/auth', createAuthRouter(options))
  return testApp
}

function setSecret(context) {
  const originalSecret = process.env.JWT_SECRET
  process.env.JWT_SECRET = testSecret
  context.after(() => {
    if (originalSecret === undefined) {
      delete process.env.JWT_SECRET
    } else {
      process.env.JWT_SECRET = originalSecret
    }
  })
}

function restoreMethod(context, methodName) {
  const original = User[methodName]
  context.after(() => {
    User[methodName] = original
  })
}

test('legacy email-change verification continues to reject invalid and reused codes', async (context) => {
  setSecret(context)
  for (const method of ['findOne', 'findOneAndUpdate', 'updateOne']) {
    restoreMethod(context, method)
  }
  const now = new Date('2026-12-10T10:00:00Z')
  const email = 'student@example.edu'
  const code = '482615'
  const user = {
    _id: 'user-otp',
    name: 'Student',
    email,
    role: 'student',
    emailVerified: false,
    emailVerificationCodeHash: hashVerificationCode(email, code),
    emailVerificationExpiresAt: new Date(now.getTime() + 5 * 60 * 1000),
    emailVerificationAttempts: 0,
  }
  User.findOne = () => ({ select: async () => user })
  User.updateOne = async (_filter, update) => {
    user.emailVerificationAttempts += update.$inc.emailVerificationAttempts
    return { modifiedCount: 1 }
  }
  User.findOneAndUpdate = async (_filter, update) => {
    Object.assign(user, update.$set)
    for (const field of Object.keys(update.$unset)) delete user[field]
    return user
  }
  const baseUrl = await listen(context, authTestApp({ clock: () => now }))
  const post = (path, body) => fetch(`${baseUrl}/api/auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  const invalid = await post('verify-email', { email, code: '000000' })
  assert.equal(invalid.status, 400)
  assert.equal(user.emailVerificationAttempts, 1)
  const verified = await post('verify-email', { email, code })
  assert.equal(verified.status, 200)
  assert.equal(user.emailVerified, true)
  assert.equal(user.emailVerificationCodeHash, undefined)
  assert.match(verified.headers.get('set-cookie'), /HttpOnly/i)
  const reused = await post('verify-email', { email, code })
  assert.equal(reused.status, 400)
})

test('public registration rejects role selection and invalid credentials before database access', async (context) => {
  setSecret(context)
  restoreMethod(context, 'create')
  let createCalled = false
  User.create = async () => {
    createCalled = true
  }
  const baseUrl = await listen(context)

  const elevated = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Admin',
      email: 'admin@example.edu',
      password: 'a-safe-password',
      role: 'admin',
    }),
  })
  const invalid = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Student', email: 'not-an-email', password: 'short' }),
  })

  assert.equal(elevated.status, 400)
  assert.equal(invalid.status, 400)
  assert.equal(createCalled, false)
})

test('registration rejects an existing account before creating a user', async (context) => {
  setSecret(context)
  restoreMethod(context, 'exists')
  let createCalled = false
  restoreMethod(context, 'create')
  User.exists = async () => ({ _id: 'existing-user' })
  User.create = async () => { createCalled = true }
  const baseUrl = await listen(context)

  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Student',
      email: 'student@example.edu',
      password: 'a-safe-password',
      registrationToken: 'untrusted-token',
    }),
  })

  assert.equal(response.status, 409)
  assert.deepEqual(await response.json(), {
    error: { message: 'An account with this email already exists.' },
  })
  assert.equal(createCalled, false)
})

test('login checks the stored password hash and uses a generic credential failure', async (context) => {
  setSecret(context)
  restoreMethod(context, 'findOne')
  const passwordHash = await bcrypt.hash('a-safe-password', 4)
  User.findOne = () => ({
    select: async () => ({
      _id: 'user-2',
      name: 'Student',
      email: 'student@example.edu',
      role: 'student',
      passwordHash,
    }),
  })
  const baseUrl = await listen(context)

  const success = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'STUDENT@example.edu', password: 'a-safe-password' }),
  })
  const failure = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'student@example.edu', password: 'wrong-password' }),
  })

  assert.equal(success.status, 200)
  assert.match(success.headers.get('set-cookie'), /HttpOnly/i)
  assert.equal(failure.status, 401)
  assert.deepEqual(await failure.json(), { error: { message: 'Email or password is incorrect.' } })
})

test('login enforces the requested student or admin login type', async (context) => {
  setSecret(context)
  restoreMethod(context, 'findOne')
  const passwordHash = await bcrypt.hash('an-admin-password', 4)
  User.findOne = () => ({
    select: async () => ({
      _id: 'admin-1',
      name: 'Admin',
      email: 'admin@example.edu',
      role: 'admin',
      passwordHash,
    }),
  })
  const baseUrl = await listen(context)

  const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@example.edu',
      password: 'an-admin-password',
      expectedRole: 'admin',
    }),
  })
  const wrongLoginType = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@example.edu',
      password: 'an-admin-password',
      expectedRole: 'student',
    }),
  })

  assert.equal(adminLogin.status, 200)
  assert.equal((await adminLogin.json()).user.role, 'admin')
  assert.equal(wrongLoginType.status, 401)
  assert.equal(wrongLoginType.headers.get('set-cookie'), null)
  assert.deepEqual(await wrongLoginType.json(), {
    error: { message: 'Email or password is incorrect.' },
  })
})

test('authenticated profile routes return safe user fields and logout clears the cookie', async (context) => {
  setSecret(context)
  restoreMethod(context, 'findById')
  const user = {
    _id: 'user-3',
    name: 'Student',
    email: 'student@example.edu',
    role: 'student',
    save: async function save() {},
  }
  User.findById = async () => user
  const baseUrl = await listen(context)
  const token = createSessionToken(user)
  const cookie = `campusconnect_session=${token}`

  const unauthorized = await fetch(`${baseUrl}/api/auth/me`)
  const currentUser = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } })
  const update = await fetch(`${baseUrl}/api/auth/profile`, {
    method: 'PATCH',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Updated Student' }),
  })
  const logout = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST' })

  assert.equal(unauthorized.status, 401)
  assert.deepEqual(await currentUser.json(), {
    user: { id: 'user-3', name: 'Student', email: 'student@example.edu', role: 'student' },
  })
  assert.equal(update.status, 200)
  assert.deepEqual(await update.json(), {
    user: { id: 'user-3', name: 'Updated Student', email: 'student@example.edu', role: 'student' },
  })
  assert.equal(logout.status, 200)
  assert.match(logout.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/i)
})

test('role middleware rejects a student on an admin-only route', async (context) => {
  setSecret(context)
  restoreMethod(context, 'findById')
  const user = { _id: 'user-4', name: 'Student', email: 'student@example.edu', role: 'student' }
  User.findById = async () => user
  const roleApp = express()
  roleApp.use(express.json(), cookieParser())
  roleApp.get('/admin', authenticate(), requireRole('admin'), (_request, response) => {
    response.json({ access: 'granted' })
  })
  const baseUrl = await listen(context, roleApp)
  const token = createSessionToken(user)

  const response = await fetch(`${baseUrl}/admin`, {
    headers: { Cookie: `campusconnect_session=${token}` },
  })
  const expiredToken = jwt.sign(
    { sub: user._id, role: user.role },
    testSecret,
    { algorithm: 'HS256', expiresIn: -1 },
  )
  const expiredResponse = await fetch(`${baseUrl}/admin`, {
    headers: { Cookie: `campusconnect_session=${expiredToken}` },
  })

  assert.equal(response.status, 403)
  assert.deepEqual(await response.json(), { error: { message: 'Access denied.' } })
  assert.equal(expiredResponse.status, 401)
  assert.match(expiredResponse.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/i)
  assert.deepEqual(await expiredResponse.json(), { error: { message: 'Invalid or expired session.' } })
})
