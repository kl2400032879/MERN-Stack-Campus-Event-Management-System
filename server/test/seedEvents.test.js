import assert from 'node:assert/strict'
import test from 'node:test'
import { seedEvents } from '../src/scripts/seedEvents.js'

test('event seed inserts five published upcoming events and is idempotent', async () => {
  const records = new Map()
  const fixedNow = new Date('2026-12-11T12:00:00.000Z')
  let connectCalls = 0
  let disconnectCalls = 0
  const eventModel = {
    updateOne: async (filter, update, options) => {
      assert.deepEqual(options, { upsert: true, runValidators: true, timestamps: false })
      assert.ok(update.$setOnInsert)
      const key = String(filter._id)
      if (records.has(key)) {
        return { matchedCount: 1, upsertedCount: 0 }
      }
      records.set(key, { _id: filter._id, ...update.$setOnInsert })
      return { matchedCount: 0, upsertedCount: 1 }
    },
  }
  const options = {
    eventModel,
    clock: () => fixedNow,
    connect: async () => { connectCalls += 1 },
    disconnect: async () => { disconnectCalls += 1 },
  }

  const firstRun = await seedEvents(options)
  const storedEvents = [...records.values()]
  const secondRun = await seedEvents({
    ...options,
    clock: () => new Date('2027-01-15T12:00:00.000Z'),
  })

  assert.deepEqual(firstRun, { created: 5, unchanged: 0 })
  assert.deepEqual(secondRun, { created: 0, unchanged: 5 })
  assert.equal(records.size, 5)
  assert.equal(connectCalls, 2)
  assert.equal(disconnectCalls, 2)
  assert.deepEqual([...records.values()], storedEvents)
  for (const event of records.values()) {
    assert.equal(event.status, 'published')
    assert.equal(event.registeredCount, 0)
    assert.ok(event.startAt > fixedNow)
    assert.ok(event.registrationDeadline < event.startAt)
    assert.equal(event.createdAt.getTime(), fixedNow.getTime())
    assert.equal(event.updatedAt.getTime(), fixedNow.getTime())
    assert.equal(event.capacity > 0, true)
    assert.ok(event.title)
    assert.ok(event.description)
    assert.ok(event.category)
    assert.ok(event.location)
  }
})

test('event seed disconnects after a database write failure', async () => {
  let disconnected = false
  await assert.rejects(seedEvents({
    clock: () => new Date('2026-12-11T12:00:00.000Z'),
    connect: async () => {},
    disconnect: async () => { disconnected = true },
    eventModel: {
      updateOne: async () => { throw new Error('seed write failed') },
    },
  }), /seed write failed/)
  assert.equal(disconnected, true)
})
