import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import app from '../src/app.js'
import { seedAdmin, getAdminSeedConfig } from '../src/scripts/seedAdmin.js'
import { User } from '../src/models/User.js'

const validEnv = {
  ADMIN_NAME: ' Campus Admin ',
  ADMIN_EMAIL: 'ADMIN@example.edu',
  ADMIN_PASSWORD: 'a-strong-admin-password',
}

async function listen(context) {
  const server = createServer(app)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  const address = server.address()
  return `http://127.0.0.1:${address.port}`
}

test('admin seed validates configuration before connecting', async () => {
  let connectCalled = false

  await assert.rejects(seedAdmin({
    env: { ...validEnv, ADMIN_PASSWORD: '' },
    connect: async () => { connectCalled = true },
    disconnect: async () => {},
  }), /ADMIN_PASSWORD/)

  assert.equal(connectCalled, false)
})

test('admin name is optional while email and password remain required', () => {
  assert.deepEqual(getAdminSeedConfig({
    ADMIN_EMAIL: 'ADMIN@example.edu',
    ADMIN_PASSWORD: 'a-strong-admin-password',
  }), {
    name: 'Campus Administrator',
    email: 'admin@example.edu',
    password: 'a-strong-admin-password',
  })
})

test('admin seed hashes credentials, assigns admin role, and is safe to rerun', async () => {
  let created
  let createCalls = 0
  let disconnectCalls = 0
  const accounts = []
  const options = {
    env: validEnv,
    connect: async () => {},
    disconnect: async () => { disconnectCalls += 1 },
    userModel: {
      findOne: async ({ email }) => accounts.find((account) => account.email === email) || null,
      create: async (account) => {
        createCalls += 1
        created = { ...account, _id: 'admin-seeded' }
        accounts.push(created)
        return created
      },
    },
  }
  const firstRun = await seedAdmin(options)
  const secondRun = await seedAdmin(options)

  assert.deepEqual(firstRun, { created: true })
  assert.deepEqual(secondRun, { created: false })
  assert.equal(createCalls, 1)
  assert.deepEqual({ name: created.name, email: created.email, role: created.role }, {
    name: 'Campus Admin',
    email: 'admin@example.edu',
    role: 'admin',
  })
  assert.equal(await bcrypt.compare(validEnv.ADMIN_PASSWORD, created.passwordHash), true)
  assert.equal(created.emailVerified, true)
  assert.equal(disconnectCalls, 2)
})

test('admin seed refuses to promote an existing student account', async () => {
  let createCalled = false
  let disconnected = false

  await assert.rejects(seedAdmin({
    env: validEnv,
    connect: async () => {},
    disconnect: async () => { disconnected = true },
    userModel: {
      findOne: async () => ({ _id: 'existing-student', role: 'student' }),
      create: async () => { createCalled = true },
    },
  }), /refusing to promote/)

  assert.equal(createCalled, false)
  assert.equal(disconnected, true)
})

test('seeded admin credentials work through the existing login route', async (context) => {
  const originalSecret = process.env.JWT_SECRET
  process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters'
  context.after(() => {
    if (originalSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = originalSecret
  })

  const accounts = []
  await seedAdmin({
    env: {
      ADMIN_EMAIL: 'admin@example.edu',
      ADMIN_PASSWORD: 'a-strong-admin-password',
    },
    connect: async () => {},
    disconnect: async () => {},
    userModel: {
      findOne: async ({ email }) => accounts.find((account) => account.email === email) || null,
      create: async (account) => {
        accounts.push({ ...account, _id: 'admin-login-test' })
      },
    },
  })

  const originalFindOne = User.findOne
  User.findOne = (filter) => ({
    select: async () => accounts.find((account) => account.email === filter.email) || null,
  })
  context.after(() => { User.findOne = originalFindOne })
  const baseUrl = await listen(context)

  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@example.edu',
      password: 'a-strong-admin-password',
      expectedRole: 'admin',
    }),
  })
  const body = await response.json()

  assert.equal(response.status, 200)
  assert.equal(body.user.role, 'admin')
  assert.match(response.headers.get('set-cookie'), /HttpOnly/i)
})
