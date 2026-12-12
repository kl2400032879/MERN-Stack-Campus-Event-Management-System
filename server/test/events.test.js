import assert from 'node:assert/strict'
import cookieParser from 'cookie-parser'
import express from 'express'
import jwt from 'jsonwebtoken'
import { createServer } from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import app from '../src/app.js'
import { createSessionToken } from '../src/config/auth.js'
import { authenticate } from '../src/middleware/auth.js'
import { Event } from '../src/models/Event.js'
import { Registration } from '../src/models/Registration.js'
import { User } from '../src/models/User.js'
import { eventsRouter, validateEventInput } from '../src/routes/events.js'

const testSecret = 'test-secret-with-more-than-thirty-two-characters'
const admin = { _id: '507f1f77bcf86cd799439012', name: 'Admin', email: 'admin@example.edu', role: 'admin' }
const student = { _id: '507f1f77bcf86cd799439013', name: 'Student', email: 'student@example.edu', role: 'student' }
const secondStudent = { _id: '507f1f77bcf86cd799439014', name: 'Second Student', email: 'second@example.edu', role: 'student' }
const eventId = '507f1f77bcf86cd799439011'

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

function setup(context, modelMethods) {
  const originalSecret = process.env.JWT_SECRET
  process.env.JWT_SECRET = testSecret
  context.after(() => {
    if (originalSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = originalSecret
  })

  for (const [model, methods] of [
    [Event, modelMethods.event],
    [Registration, modelMethods.registration],
    [User, modelMethods.user],
  ]) {
    for (const [method, replacement] of Object.entries(methods || {})) {
      const original = model[method]
      model[method] = replacement
      context.after(() => { model[method] = original })
    }
  }
}

function eventDocument(values = {}) {
  return {
    _id: eventId,
    title: 'Campus meetup',
    description: 'Meet fellow students',
    category: 'Community',
    location: 'Student center',
    organizer: 'Campus Connect',
    imageUrl: 'https://example.edu/campus-event.jpg',
    startAt: new Date('2027-01-02T10:00:00Z'),
    registrationDeadline: new Date('2027-01-01T10:00:00Z'),
    capacity: 50,
    registeredCount: 0,
    status: 'published',
    ...values,
  }
}

function tokenFor(user) {
  return `campusconnect_session=${createSessionToken(user)}`
}

test('event input validation accepts valid create fields and rejects unsafe values', () => {
  const valid = validateEventInput({
    title: 'Campus meetup',
    description: 'Meet fellow students',
    category: 'Community',
    location: 'Student center',
    organizer: 'Campus Connect',
    imageUrl: 'https://example.edu/campus-event.jpg',
    startAt: '2027-01-02T10:00:00Z',
    registrationDeadline: '2027-01-01T10:00:00Z',
    capacity: 50,
    status: 'published',
  })
  assert.equal(valid.error, undefined)
  assert.ok(valid.values.startAt instanceof Date)
  assert.equal(valid.values.organizer, 'Campus Connect')
  assert.equal(valid.values.imageUrl, 'https://example.edu/campus-event.jpg')
  assert.match(validateEventInput({
    title: 'Meetup',
    description: 'Description',
    category: 'Community',
    location: 'Campus',
    imageUrl: 'javascript:alert(1)',
    startAt: '2027-01-02T10:00:00Z',
    registrationDeadline: '2027-01-01T10:00:00Z',
    capacity: 50,
  }).error, /HTTP or HTTPS/)

  assert.match(validateEventInput({
    title: 'Meetup',
    description: 'Description',
    category: 'Community',
    location: 'Campus',
    startAt: '2027-01-02T10:00:00',
    registrationDeadline: '2027-01-01T10:00:00Z',
    capacity: 50,
  }).error, /timezone/)
  assert.match(validateEventInput({
    title: 'Meetup',
    description: 'Description',
    category: 'Community',
    location: 'Campus',
    startAt: '2027-01-02T10:00:00Z',
    registrationDeadline: '2027-01-01T10:00:00Z',
    capacity: 0,
  }).error, /positive integer/)
  assert.match(validateEventInput({ ...valid.values, registeredCount: 99 }).error, /unsupported/)
})

test('public event list only returns published events and applies validated filters', async (context) => {
  let filter
  let sort
  setup(context, {
    event: {
      find: (query) => {
        filter = query
        return { sort: (order) => { sort = order; return Promise.resolve([eventDocument()]) } }
      },
    },
  })
  const baseUrl = await listen(context)

  const response = await fetch(`${baseUrl}/api/events?category=Community&from=2027-01-01T00:00:00Z`)
  const invalid = await fetch(`${baseUrl}/api/events?from=not-a-date`)

  assert.equal(response.status, 200)
  assert.equal((await response.json()).events.length, 1)
  assert.equal(filter.status, 'published')
  assert.equal(filter.category, 'Community')
  assert.ok(filter.startAt.$gt instanceof Date)
  assert.equal(filter.startAt.$gte.getTime(), new Date('2027-01-01T00:00:00Z').getTime())
  assert.equal(Object.hasOwn(filter, 'user'), false)
  assert.deepEqual(sort, { startAt: 1 })
  assert.equal(invalid.status, 400)
})

test('all student accounts receive the same upcoming published event list', async (context) => {
  const upcoming = eventDocument({ startAt: new Date(Date.now() + 24 * 60 * 60 * 1000) })
  const past = eventDocument({
    _id: '507f1f77bcf86cd799439015',
    title: 'Past event',
    startAt: new Date('2020-01-01T10:00:00Z'),
  })
  const unpublished = eventDocument({
    _id: '507f1f77bcf86cd799439016',
    title: 'Draft event',
    status: 'draft',
  })
  const events = [upcoming, past, unpublished]
  const queries = []
  setup(context, {
    event: {
      find: (query) => ({
        sort: async () => {
          queries.push(query)
          return events.filter((event) => event.status === query.status
            && event.startAt > query.startAt.$gt
            && (!query.startAt.$gte || event.startAt >= query.startAt.$gte)
            && (!query.startAt.$lte || event.startAt <= query.startAt.$lte))
        },
      }),
    },
  })
  const baseUrl = await listen(context)

  const [firstResponse, secondResponse] = await Promise.all([
    fetch(`${baseUrl}/api/events`, { headers: { Cookie: tokenFor(student) } }),
    fetch(`${baseUrl}/api/events`, { headers: { Cookie: tokenFor(secondStudent) } }),
  ])
  const firstBody = await firstResponse.json()
  const secondBody = await secondResponse.json()

  assert.equal(firstResponse.status, 200)
  assert.equal(secondResponse.status, 200)
  assert.deepEqual(firstBody, secondBody)
  assert.deepEqual(firstBody.events.map((event) => event.title), ['Campus meetup'])
  assert.equal(queries.length, 2)
  for (const query of queries) {
    assert.deepEqual(Object.keys(query).sort(), ['startAt', 'status'])
    assert.equal(query.status, 'published')
    assert.ok(query.startAt.$gt instanceof Date)
  }
})

test('public event list returns an empty array and a safe server error', async (context) => {
  setup(context, {
    event: {
      find: () => ({ sort: async () => [] }),
    },
  })
  const baseUrl = await listen(context)

  const empty = await fetch(`${baseUrl}/api/events`)
  assert.equal(empty.status, 200)
  assert.deepEqual(await empty.json(), { events: [] })

  Event.find = () => { throw new Error('database details must not be exposed') }
  const failed = await fetch(`${baseUrl}/api/events`)
  assert.equal(failed.status, 500)
  assert.deepEqual(await failed.json(), { error: { message: 'Internal server error' } })
})

test('event detail only exposes published events and validates ids', async (context) => {
  let currentEvent = eventDocument()
  const detailQueries = []
  setup(context, {
    event: {
      findOne: async (filter) => {
        detailQueries.push(filter)
        return filter._id === eventId
          && filter.status === 'published'
          && currentEvent.startAt > filter.startAt.$gt
          ? currentEvent
          : null
      },
    },
  })
  const baseUrl = await listen(context)

  const valid = await fetch(`${baseUrl}/api/events/${eventId}`)
  const expiredSession = await fetch(`${baseUrl}/api/events/${eventId}`, {
    headers: {
      Cookie: `campusconnect_session=${jwt.sign(
        { sub: student._id, role: 'student' },
        testSecret,
        { algorithm: 'HS256', expiresIn: -1 },
      )}`,
    },
  })
  currentEvent = eventDocument({ startAt: new Date('2020-01-01T10:00:00Z') })
  const past = await fetch(`${baseUrl}/api/events/${eventId}`)
  const invalid = await fetch(`${baseUrl}/api/events/nope`)

  assert.equal(valid.status, 200)
  assert.equal((await valid.json()).event.title, 'Campus meetup')
  assert.equal(expiredSession.status, 200)
  assert.equal((await expiredSession.json()).event.title, 'Campus meetup')
  assert.equal(past.status, 404)
  assert.equal(invalid.status, 400)
  assert.ok(detailQueries[0].startAt.$gt instanceof Date)
})

test('admin attendance updates are validated, scoped to an active registration, and role-protected', async (context) => {
  const registrationId = '507f1f77bcf86cd799439017'
  let registration = {
    _id: registrationId,
    event: eventId,
    status: 'registered',
    attendance: 'unmarked',
  }
  let updateFilter
  setup(context, {
    event: {},
    registration: {
      findOneAndUpdate: async (filter, update) => {
        updateFilter = filter
        if (registration.status !== 'registered' || filter.event !== eventId) return null
        registration.attendance = update.$set.attendance
        return registration
      },
    },
    user: { findById: async (id) => id === admin._id ? admin : student },
  })
  const baseUrl = await listen(context)

  const studentAttempt = await fetch(`${baseUrl}/api/events/${eventId}/participants/${registrationId}/attendance`, {
    method: 'PATCH',
    headers: { Cookie: tokenFor(student), 'Content-Type': 'application/json' },
    body: JSON.stringify({ attendance: 'present' }),
  })
  const invalid = await fetch(`${baseUrl}/api/events/${eventId}/participants/${registrationId}/attendance`, {
    method: 'PATCH',
    headers: { Cookie: tokenFor(admin), 'Content-Type': 'application/json' },
    body: JSON.stringify({ attendance: 'late' }),
  })
  const marked = await fetch(`${baseUrl}/api/events/${eventId}/participants/${registrationId}/attendance`, {
    method: 'PATCH',
    headers: { Cookie: tokenFor(admin), 'Content-Type': 'application/json' },
    body: JSON.stringify({ attendance: 'present' }),
  })
  const repeated = await fetch(`${baseUrl}/api/events/${eventId}/participants/${registrationId}/attendance`, {
    method: 'PATCH',
    headers: { Cookie: tokenFor(admin), 'Content-Type': 'application/json' },
    body: JSON.stringify({ attendance: 'present' }),
  })

  assert.equal(studentAttempt.status, 403)
  assert.equal(invalid.status, 400)
  assert.equal(marked.status, 200)
  assert.equal(repeated.status, 200)
  assert.deepEqual(await marked.json(), { participant: { id: registrationId, attendance: 'present' } })
  assert.deepEqual(updateFilter, { _id: registrationId, event: eventId, status: 'registered' })
  assert.equal(registration.attendance, 'present')
})

test('admin event write routes require an admin role and persist validated changes', async (context) => {
  let created
  let deleted = false
  const existing = eventDocument({
    save: async function save() {},
  })
  setup(context, {
    event: {
      create: async (values) => { created = { ...values, _id: eventId }; return created },
      findById: async () => existing,
      findOneAndUpdate: async (_filter, update) => {
        Object.assign(existing, update.$set)
        return existing
      },
      findOneAndDelete: async () => { deleted = true; return existing },
      exists: async () => false,
    },
    registration: { countDocuments: async () => 0 },
    user: {
      findById: async (id) => id === admin._id ? admin : student,
    },
  })
  const baseUrl = await listen(context)
  const payload = {
    title: 'Campus meetup',
    description: 'Meet fellow students',
    category: 'Community',
    location: 'Student center',
    organizer: 'Campus Connect',
    imageUrl: 'https://example.edu/campus-event.jpg',
    startAt: '2027-01-02T10:00:00Z',
    registrationDeadline: '2027-01-01T10:00:00Z',
    capacity: 50,
    status: 'published',
  }

  const studentWrite = await fetch(`${baseUrl}/api/events`, {
    method: 'POST',
    headers: { Cookie: tokenFor(student), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const adminCreate = await fetch(`${baseUrl}/api/events`, {
    method: 'POST',
    headers: { Cookie: tokenFor(admin), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const adminUpdate = await fetch(`${baseUrl}/api/events/${eventId}`, {
    method: 'PATCH',
    headers: { Cookie: tokenFor(admin), 'Content-Type': 'application/json' },
    body: JSON.stringify({ capacity: 60 }),
  })
  const adminDelete = await fetch(`${baseUrl}/api/events/${eventId}`, {
    method: 'DELETE',
    headers: { Cookie: tokenFor(admin) },
  })

  assert.equal(studentWrite.status, 403)
  assert.equal(adminCreate.status, 201)
  assert.equal(created.status, 'published')
  assert.equal(created.organizer, 'Campus Connect')
  assert.equal(created.imageUrl, 'https://example.edu/campus-event.jpg')
  assert.equal(adminUpdate.status, 200)
  assert.equal(existing.capacity, 60)
  assert.equal(adminDelete.status, 200)
  assert.equal(deleted, true)
})

test('event write routes reject unauthenticated access and invalid dates', async (context) => {
  setup(context, {
    event: {},
    user: { findById: async () => admin },
  })
  const baseUrl = await listen(context)

  const unauthorized = await fetch(`${baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  const invalid = await fetch(`${baseUrl}/api/events`, {
    method: 'POST',
    headers: { Cookie: tokenFor(admin), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Campus meetup',
      description: 'Meet fellow students',
      category: 'Community',
      location: 'Student center',
      startAt: '2027-01-02T10:00:00Z',
      registrationDeadline: '2027-01-03T10:00:00Z',
      capacity: 50,
    }),
  })

  assert.equal(unauthorized.status, 401)
  assert.equal(invalid.status, 400)
})

test('public event search escapes regex characters and validates its length', async (context) => {
  let filter
  setup(context, {
    event: {
      find: (query) => {
        filter = query
        return { sort: async () => [] }
      },
    },
  })
  const baseUrl = await listen(context)

  const searched = await fetch(`${baseUrl}/api/events?search=app.*`)
  const tooLong = await fetch(`${baseUrl}/api/events?search=${'x'.repeat(121)}`)

  assert.equal(searched.status, 200)
  assert.deepEqual(filter.$or, ['title', 'description', 'location', 'organizer'].map((field) => ({
    [field]: { $regex: 'app\\.\\*', $options: 'i' },
  })))
  assert.equal(tooLong.status, 400)
})

test('admin can list all events and view participant statistics; students are denied', async (context) => {
  const participants = [
    {
      _id: 'registration-1',
      studentName: 'Student',
      studentEmail: 'student@example.edu',
      status: 'registered',
      attendance: 'present',
      createdAt: new Date('2026-01-01T10:00:00Z'),
      updatedAt: new Date('2026-01-01T10:00:00Z'),
      user: { name: 'Student', email: 'student@example.edu' },
    },
    {
      _id: 'registration-2',
      studentName: 'Another Student',
      studentEmail: 'another@example.edu',
      status: 'cancelled',
      attendance: 'unmarked',
      createdAt: new Date('2026-01-02T10:00:00Z'),
      updatedAt: new Date('2026-01-02T10:00:00Z'),
      user: { name: 'Another Student', email: 'another@example.edu' },
    },
  ]
  let adminFilter
  let participantFilter
  setup(context, {
    event: {
      find: (filter) => {
        adminFilter = filter
        return { sort: async () => [eventDocument({ status: 'draft' })] }
      },
      findById: async () => eventDocument(),
    },
    registration: {
      find: (filter) => {
        participantFilter = filter
        return { populate: () => ({ sort: async () => participants }) }
      },
    },
    user: { findById: async (id) => id === admin._id ? admin : student },
  })
  const baseUrl = await listen(context)

  const manage = await fetch(`${baseUrl}/api/events/manage`, { headers: { Cookie: tokenFor(admin) } })
  const studentManage = await fetch(`${baseUrl}/api/events/manage`, { headers: { Cookie: tokenFor(student) } })
  const participantList = await fetch(
    `${baseUrl}/api/events/${eventId}/participants?status=registered&search=student%40example.edu`,
    {
    headers: { Cookie: tokenFor(admin) },
    },
  )
  const cancelledList = await fetch(
    `${baseUrl}/api/events/${eventId}/participants?status=cancelled&search=another`,
    { headers: { Cookie: tokenFor(admin) } },
  )
  const invalidFilter = await fetch(`${baseUrl}/api/events/${eventId}/participants?status=pending`, {
    headers: { Cookie: tokenFor(admin) },
  })
  const studentParticipants = await fetch(`${baseUrl}/api/events/${eventId}/participants`, {
    headers: { Cookie: tokenFor(student) },
  })
  const data = await participantList.json()
  const cancelledData = await cancelledList.json()

  assert.equal(manage.status, 200)
  assert.deepEqual(adminFilter, {})
  assert.equal((await manage.json()).events[0].status, 'draft')
  assert.equal(studentManage.status, 403)
  assert.equal(participantList.status, 200)
  assert.deepEqual(participantFilter, { event: eventId })
  assert.deepEqual(data.stats, { capacity: 50, registered: 1, cancelled: 1, remaining: 49 })
  assert.equal(data.participants.length, 1)
  assert.equal(data.participants[0].studentName, 'Student')
  assert.equal(data.participants[0].studentEmail, 'student@example.edu')
  assert.equal(data.participants[0].attendance, 'present')
  assert.equal(
    new Date(data.participants[0].registeredAt).toISOString(),
    participants[0].createdAt.toISOString(),
  )
  assert.equal(cancelledData.participants.length, 1)
  assert.equal(cancelledData.participants[0].status, 'cancelled')
  assert.equal(invalidFilter.status, 400)
  assert.equal(studentParticipants.status, 403)
})

test('admin cannot lower capacity below registrations or delete while a registration races', async (context) => {
  const existing = eventDocument({ registeredCount: 4 })
  let deleteFilter
  setup(context, {
    event: {
      findById: async () => existing,
      findOneAndUpdate: async () => {
        throw new Error('Capacity below registered count must be rejected before update.')
      },
      findOneAndDelete: async (filter) => {
        deleteFilter = filter
        return null
      },
      exists: async () => true,
    },
    registration: { countDocuments: async () => 0 },
    user: { findById: async () => admin },
  })
  const baseUrl = await listen(context)

  const capacity = await fetch(`${baseUrl}/api/events/${eventId}`, {
    method: 'PATCH',
    headers: { Cookie: tokenFor(admin), 'Content-Type': 'application/json' },
    body: JSON.stringify({ capacity: 3 }),
  })
  const deletion = await fetch(`${baseUrl}/api/events/${eventId}`, {
    method: 'DELETE',
    headers: { Cookie: tokenFor(admin) },
  })

  assert.equal(capacity.status, 400)
  assert.equal(deletion.status, 409)
  assert.deepEqual(deleteFilter, { _id: eventId, registeredCount: 0 })
})
