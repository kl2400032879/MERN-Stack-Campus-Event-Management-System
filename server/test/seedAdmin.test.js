import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import test from 'node:test'
import { seedAdmin } from '../src/scripts/seedAdmin.js'

const validEnv = {
  ADMIN_NAME: ' Campus Admin ',
  ADMIN_EMAIL: 'ADMIN@example.edu',
  ADMIN_PASSWORD: 'a-strong-admin-password',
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

test('admin seed hashes configured credentials and creates an admin account', async () => {
  let created
  let disconnected = false
  const email = await seedAdmin({
    env: validEnv,
    connect: async () => {},
    disconnect: async () => { disconnected = true },
    userModel: {
      findOne: async () => null,
      create: async (account) => { created = account },
    },
  })

  assert.equal(email, 'admin@example.edu')
  assert.deepEqual({ name: created.name, email: created.email, role: created.role }, {
    name: 'Campus Admin',
    email: 'admin@example.edu',
    role: 'admin',
  })
  assert.equal(await bcrypt.compare(validEnv.ADMIN_PASSWORD, created.passwordHash), true)
  assert.equal(created.emailVerified, true)
  assert.equal(disconnected, true)
})

test('admin seed refuses to overwrite an existing account and disconnects', async () => {
  let createCalled = false
  let disconnected = false

  await assert.rejects(seedAdmin({
    env: validEnv,
    connect: async () => {},
    disconnect: async () => { disconnected = true },
    userModel: {
      findOne: async () => ({ _id: 'existing-admin' }),
      create: async () => { createCalled = true },
    },
  }), /already exists/)

  assert.equal(createCalled, false)
  assert.equal(disconnected, true)
})
