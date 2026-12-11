import mongoose from 'mongoose'
import { Router } from 'express'
import { authenticate, requireRole } from '../middleware/auth.js'
import { Event } from '../models/Event.js'
import { Registration } from '../models/Registration.js'

const registrationsRouter = Router()
const objectIdPattern = /^[\da-f]{24}$/i
const requireStudent = [authenticate(), requireRole('student')]

function requestError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

function supportsTransactions() {
  if (mongoose.connection.readyState !== 1) {
    return false
  }
  const topologyType = mongoose.connection.getClient().topology?.description?.type
  return topologyType === 'ReplicaSetWithPrimary' || topologyType === 'Sharded'
}

function withSession(query, session) {
  return session ? query.session(session) : query
}

async function findEvent(eventId, session) {
  return withSession(Event.findById(eventId), session)
}

function assertEventCanRegister(event, now) {
  if (!event) {
    throw requestError(404, 'Event not found.')
  }
  if (event.status !== 'published') {
    throw requestError(409, 'This event is not open for registration.')
  }
  if (event.registrationDeadline <= now || event.startAt <= now) {
    throw requestError(409, 'The registration deadline has passed.')
  }
}

function assertEventCanCancel(event, now) {
  if (!event) {
    throw requestError(404, 'Event not found.')
  }
  if (event.startAt <= now) {
    throw requestError(409, 'Registration can no longer be cancelled after the event starts.')
  }
}

async function reserveSeat(eventId, now, session) {
  const options = { new: true }
  if (session) options.session = session

  const event = await Event.findOneAndUpdate({
    _id: eventId,
    status: 'published',
    registrationDeadline: { $gt: now },
    startAt: { $gt: now },
    $expr: { $lt: ['$registeredCount', '$capacity'] },
  }, { $inc: { registeredCount: 1 } }, options)

  if (!event) {
    assertEventCanRegister(await findEvent(eventId, session), now)
    throw requestError(409, 'This event is full.')
  }
  return event
}

async function registerWithTransaction(eventId, student, now) {
  const session = await mongoose.startSession()
  let registration
  let reactivated = false
  try {
    await session.withTransaction(async () => {
      const event = await findEvent(eventId, session)
      assertEventCanRegister(event, now)

      const existing = await withSession(Registration.findOne({ event: eventId, user: student._id }), session)
      if (existing?.status === 'registered') {
        throw requestError(409, 'You are already registered for this event.')
      }

      await reserveSeat(eventId, now, session)
      if (existing) {
        reactivated = true
        registration = await Registration.findOneAndUpdate(
          { _id: existing._id, status: 'cancelled' },
          { $set: {
            status: 'registered',
            studentName: student.name,
            studentEmail: student.email,
          } },
          { new: true, session },
        )
        if (!registration) {
          throw requestError(409, 'Your registration changed; please try again.')
        }
      } else {
        [registration] = await Registration.create([{
          event: eventId,
          user: student._id,
          studentName: student.name,
          studentEmail: student.email,
          status: 'registered',
        }], { session })
      }
    })
    return { registration, reactivated }
  } finally {
    await session.endSession()
  }
}

async function releaseSeat(eventId) {
  const result = await Event.updateOne(
    { _id: eventId, registeredCount: { $gt: 0 } },
    { $inc: { registeredCount: -1 } },
  )
  if (result.modifiedCount !== 1) {
    throw new Error('The reserved event capacity could not be restored.')
  }
}

async function registerWithCompensation(eventId, student, now) {
  const event = await findEvent(eventId)
  assertEventCanRegister(event, now)

  const existing = await Registration.findOne({ event: eventId, user: student._id })
  if (existing?.status === 'registered') {
    throw requestError(409, 'You are already registered for this event.')
  }

  await reserveSeat(eventId, now)
  try {
    if (existing) {
      const registration = await Registration.findOneAndUpdate(
        { _id: existing._id, status: 'cancelled' },
        { $set: {
          status: 'registered',
          studentName: student.name,
          studentEmail: student.email,
        } },
        { new: true },
      )
      if (!registration) {
        throw requestError(409, 'Your registration changed; please try again.')
      }
      return { registration, reactivated: true }
    }

    const registration = await Registration.create({
      event: eventId,
      user: student._id,
      studentName: student.name,
      studentEmail: student.email,
      status: 'registered',
    })
    return { registration, reactivated: false }
  } catch (error) {
    try {
      await releaseSeat(eventId)
    } catch (compensationError) {
      console.error('Registration seat compensation failed.', compensationError)
      throw new Error('Registration failed and event capacity could not be safely restored.', {
        cause: error,
      })
    }
    throw error
  }
}

async function registerForEvent(eventId, student, now = new Date()) {
  return supportsTransactions()
    ? registerWithTransaction(eventId, student, now)
    : registerWithCompensation(eventId, student, now)
}

async function cancelWithTransaction(eventId, userId, now) {
  const session = await mongoose.startSession()
  let registration
  try {
    await session.withTransaction(async () => {
      const event = await findEvent(eventId, session)
      assertEventCanCancel(event, now)

      registration = await Registration.findOneAndUpdate(
        { event: eventId, user: userId, status: 'registered' },
        { $set: { status: 'cancelled' } },
        { new: true, session },
      )
      if (!registration) {
        throw requestError(404, 'Active registration not found.')
      }

      const result = await Event.updateOne(
        { _id: eventId, registeredCount: { $gt: 0 } },
        { $inc: { registeredCount: -1 } },
        { session },
      )
      if (result.modifiedCount !== 1) {
        throw new Error('Event capacity could not be updated for the cancellation.')
      }
    })
    return registration
  } finally {
    await session.endSession()
  }
}

async function cancelWithCompensation(eventId, userId, now) {
  const event = await findEvent(eventId)
  assertEventCanCancel(event, now)

  const registration = await Registration.findOneAndUpdate(
    { event: eventId, user: userId, status: 'registered' },
    { $set: { status: 'cancelled' } },
    { new: true },
  )
  if (!registration) {
    throw requestError(404, 'Active registration not found.')
  }

  try {
    const result = await Event.updateOne(
      { _id: eventId, registeredCount: { $gt: 0 } },
      { $inc: { registeredCount: -1 } },
    )
    if (result.modifiedCount !== 1) {
      throw new Error('Event capacity could not be updated for the cancellation.')
    }
  } catch (error) {
    try {
      const restored = await Registration.findOneAndUpdate(
        { _id: registration._id, status: 'cancelled' },
        { $set: { status: 'registered' } },
        { new: true },
      )
      if (!restored) {
        throw new Error('The cancelled registration could not be restored.')
      }
    } catch (compensationError) {
      console.error('Cancellation compensation failed.', compensationError)
      throw new Error('Cancellation failed and the registration could not be safely restored.', {
        cause: error,
      })
    }
    throw error
  }
  return registration
}

async function cancelRegistration(eventId, userId, now = new Date()) {
  return supportsTransactions()
    ? cancelWithTransaction(eventId, userId, now)
    : cancelWithCompensation(eventId, userId, now)
}

function serializeRegistration(registration) {
  const event = registration.event
  return {
    id: String(registration._id),
    event: event && typeof event === 'object'
      ? event
      : String(event),
    studentName: registration.studentName,
    studentEmail: registration.studentEmail,
    status: registration.status,
    createdAt: registration.createdAt,
    updatedAt: registration.updatedAt,
  }
}

function sendRegistrationError(response, error) {
  if (error?.code === 11000) {
    return response.status(409).json({
      error: { message: 'You are already registered for this event.' },
    })
  }
  if ([400, 404, 409].includes(error?.status)) {
    return response.status(error.status).json({ error: { message: error.message } })
  }
  throw error
}

registrationsRouter.get('/', ...requireStudent, async (request, response) => {
  const filter = { user: request.user._id }
  if (request.query.status !== undefined) {
    if (!['registered', 'cancelled'].includes(request.query.status)) {
      return response.status(400).json({
        error: { message: 'status must be registered or cancelled.' },
      })
    }
    filter.status = request.query.status
  }

  const registrations = await Registration.find(filter)
    .populate('event')
    .sort({ createdAt: -1 })
  return response.json({ registrations: registrations.map(serializeRegistration) })
})

registrationsRouter.post('/:eventId', ...requireStudent, async (request, response) => {
  if (!objectIdPattern.test(request.params.eventId)) {
    return response.status(400).json({ error: { message: 'eventId must be a valid identifier.' } })
  }

  try {
    const result = await registerForEvent(request.params.eventId, request.user)
    return response.status(result.reactivated ? 200 : 201)
      .json({ registration: serializeRegistration(result.registration) })
  } catch (error) {
    return sendRegistrationError(response, error)
  }
})

registrationsRouter.delete('/:eventId', ...requireStudent, async (request, response) => {
  if (!objectIdPattern.test(request.params.eventId)) {
    return response.status(400).json({ error: { message: 'eventId must be a valid identifier.' } })
  }

  try {
    const registration = await cancelRegistration(request.params.eventId, request.user._id)
    return response.json({ registration: serializeRegistration(registration) })
  } catch (error) {
    return sendRegistrationError(response, error)
  }
})

export { registrationsRouter }
