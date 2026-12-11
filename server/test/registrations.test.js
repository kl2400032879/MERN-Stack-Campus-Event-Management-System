import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import app from '../src/app.js'
import { createSessionToken } from '../src/config/auth.js'
import { Event } from '../src/models/Event.js'
import { Registration } from '../src/models/Registration.js'
import { User } from '../src/models/User.js'

const testSecret = 'test-secret-with-more-than-thirty-two-characters'
const eventId = '507f1f77bcf86cd799439011'
const student = { _id: '507f1f77bcf86cd799439013', name: 'Student', email: 'student@example.edu', role: 'student' }
const secondStudent = { _id: '507f1f77bcf86cd799439014', name: 'Second Student', email: 'second@example.edu', role: 'student' }

function eventDocument(values = {}) {
  return {
    _id: eventId,
    title: 'Campus meetup',
    description: 'Meet fellow students',
    category: 'Community',
    location: 'Student center',
    startAt: new Date('2030-01-02T10:00:00Z'),
    registrationDeadline: new Date('2030-01-01T10:00:00Z'),
    capacity: 10,
    registeredCount: 0,
    status: 'published',
    ...values,
  }
}

function setup(context, replacements = {}) {
  const originalSecret = process.env.JWT_SECRET
  process.env.JWT_SECRET = testSecret
  context.after(() => {
    if (originalSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = originalSecret
  })

  for (const [model, methods] of [
    [Event, replacements.event],
    [Registration, replacements.registration],
    [User, replacements.user],
  ]) {
    for (const [method, replacement] of Object.entries(methods || {})) {
      const original = model[method]
      model[method] = replacement
      context.after(() => { model[method] = original })
    }
  }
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

function cookieFor(user) {
  return `campusconnect_session=${createSessionToken(user)}`
}

function atomicEventMethods(event) {
  return {
    findById: async () => event,
    findOneAndUpdate: async (_filter, update) => {
      if (event.status !== 'published' || event.registrationDeadline <= new Date()
        || event.startAt <= new Date() || event.registeredCount >= event.capacity) {
        return null
      }
      event.registeredCount += update.$inc.registeredCount
      return event
    },
    updateOne: async (_filter, update) => {
      event.registeredCount += update.$inc.registeredCount
      return { modifiedCount: 1 }
    },
  }
}

test('registration list is private and can filter active or cancelled records', async (context) => {
  const event = eventDocument()
  const rows = [
    { _id: 'reg-1', event, status: 'registered', createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01') },
  ]
  let filter
  setup(context, {
    event: {},
    registration: {
      find: (query) => {
        filter = query
        return { populate: () => ({ sort: async () => rows }) }
      },
    },
    user: { findById: async () => student },
  })
  const baseUrl = await listen(context)

  const unauthorized = await fetch(`${baseUrl}/api/registrations`)
  const active = await fetch(`${baseUrl}/api/registrations?status=registered`, {
    headers: { Cookie: cookieFor(student) },
  })
  const invalid = await fetch(`${baseUrl}/api/registrations?status=pending`, {
    headers: { Cookie: cookieFor(student) },
  })

  assert.equal(unauthorized.status, 401)
  assert.equal(active.status, 200)
  assert.deepEqual(filter, { user: student._id, status: 'registered' })
  assert.equal((await active.json()).registrations[0].event.title, 'Campus meetup')
  assert.equal(invalid.status, 400)
})

test('registration reserves one seat, rejects duplicates, and cancellation releases it', async (context) => {
  const event = eventDocument({ capacity: 1 })
  const records = []
  setup(context, {
    event: atomicEventMethods(event),
    registration: {
      findOne: async (filter) => records.find((row) =>
        row.event === filter.event && row.user === filter.user) || null,
      create: async (values) => {
        const row = { ...values, _id: 'reg-1', createdAt: new Date(), updatedAt: new Date() }
        records.push(row)
        return row
      },
      findOneAndUpdate: async (filter, update) => {
        const row = records.find((candidate) =>
          candidate.event === filter.event
          && candidate.user === filter.user
          && candidate.status === filter.status)
        if (!row) return null
        row.status = update.$set.status
        row.updatedAt = new Date()
        return row
      },
    },
    user: { findById: async () => student },
  })
  const baseUrl = await listen(context)
  const options = { method: 'POST', headers: { Cookie: cookieFor(student) } }

  const registered = await fetch(`${baseUrl}/api/registrations/${eventId}`, options)
  const duplicate = await fetch(`${baseUrl}/api/registrations/${eventId}`, options)
  const cancelled = await fetch(`${baseUrl}/api/registrations/${eventId}`, {
    method: 'DELETE',
    headers: { Cookie: cookieFor(student) },
  })

  assert.equal(registered.status, 201)
  assert.equal(duplicate.status, 409)
  assert.equal(cancelled.status, 200)
  assert.equal(records[0].status, 'cancelled')
  assert.equal(event.registeredCount, 0)
})

test('registration rejects unpublished and past-deadline events', async (context) => {
  const event = eventDocument({ status: 'draft' })
  setup(context, {
    event: {
      findById: async () => event,
      findOneAndUpdate: async () => {
        throw new Error('Unavailable events must not reserve capacity.')
      },
    },
    registration: { findOne: async () => null },
    user: { findById: async () => student },
  })
  const baseUrl = await listen(context)

  const unpublished = await fetch(`${baseUrl}/api/registrations/${eventId}`, {
    method: 'POST',
    headers: { Cookie: cookieFor(student) },
  })
  event.status = 'published'
  event.registrationDeadline = new Date('2020-01-01T00:00:00Z')
  const deadlinePassed = await fetch(`${baseUrl}/api/registrations/${eventId}`, {
    method: 'POST',
    headers: { Cookie: cookieFor(student) },
  })

  assert.equal(unpublished.status, 409)
  assert.equal(deadlinePassed.status, 409)
})

test('cancelled registration can be reactivated before the event starts', async (context) => {
  const event = eventDocument({ capacity: 2 })
  const registration = {
    _id: 'reg-1',
    event: eventId,
    user: student._id,
    status: 'cancelled',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
  }
  setup(context, {
    event: atomicEventMethods(event),
    registration: {
      findOne: async () => registration,
      findOneAndUpdate: async (_filter, update) => {
        registration.status = update.$set.status
        return registration
      },
    },
    user: { findById: async () => student },
  })
  const baseUrl = await listen(context)

  const response = await fetch(`${baseUrl}/api/registrations/${eventId}`, {
    method: 'POST',
    headers: { Cookie: cookieFor(student) },
  })

  assert.equal(response.status, 200)
  assert.equal(registration.status, 'registered')
  assert.equal(event.registeredCount, 1)
})

test('atomic capacity reservation prevents concurrent overbooking', async (context) => {
  const event = eventDocument({ capacity: 1 })
  const records = []
  setup(context, {
    event: atomicEventMethods(event),
    registration: {
      findOne: async (filter) => records.find((row) =>
        row.event === filter.event && row.user === filter.user) || null,
      create: async (values) => {
        if (records.some((row) => row.event === values.event && row.user === values.user)) {
          throw Object.assign(new Error('duplicate key'), { code: 11000 })
        }
        const row = { ...values, _id: `reg-${records.length + 1}` }
        records.push(row)
        return row
      },
    },
    user: {
      findById: async (id) => id === student._id ? student : secondStudent,
    },
  })
  const baseUrl = await listen(context)
  const register = (user) => fetch(`${baseUrl}/api/registrations/${eventId}`, {
    method: 'POST',
    headers: { Cookie: cookieFor(user) },
  })

  const responses = await Promise.all([register(student), register(secondStudent)])
  const statuses = responses.map((response) => response.status).sort()

  assert.deepEqual(statuses, [201, 409])
  assert.equal(event.registeredCount, 1)
  assert.equal(records.length, 1)
})

test('concurrent duplicate requests for one student compensate the losing seat reservation', async (context) => {
  const event = eventDocument({ capacity: 2 })
  const records = []
  setup(context, {
    event: atomicEventMethods(event),
    registration: {
      findOne: async () => null,
      create: async (values) => {
        if (records.some((row) => row.event === values.event && row.user === values.user)) {
          throw Object.assign(new Error('duplicate key'), { code: 11000 })
        }
        const row = { ...values, _id: 'reg-1' }
        records.push(row)
        return row
      },
    },
    user: { findById: async () => student },
  })
  const baseUrl = await listen(context)
  const register = () => fetch(`${baseUrl}/api/registrations/${eventId}`, {
    method: 'POST',
    headers: { Cookie: cookieFor(student) },
  })

  const responses = await Promise.all([register(), register()])
  const statuses = responses.map((response) => response.status).sort()

  assert.deepEqual(statuses, [201, 409])
  assert.equal(event.registeredCount, 1)
  assert.equal(records.length, 1)
})

test('cancellation is rejected after the event starts', async (context) => {
  const event = eventDocument({ startAt: new Date('2020-01-02T10:00:00Z'), registeredCount: 1 })
  let updateCalled = false
  setup(context, {
    event: { findById: async () => event },
    registration: {
      findOneAndUpdate: async () => {
        updateCalled = true
      },
    },
    user: { findById: async () => student },
  })
  const baseUrl = await listen(context)

  const response = await fetch(`${baseUrl}/api/registrations/${eventId}`, {
    method: 'DELETE',
    headers: { Cookie: cookieFor(student) },
  })

  assert.equal(response.status, 409)
  assert.equal(updateCalled, false)
  assert.equal(event.registeredCount, 1)
})
