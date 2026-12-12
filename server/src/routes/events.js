import { Router } from 'express'
import { authenticate, requireRole } from '../middleware/auth.js'
import { Event } from '../models/Event.js'
import { Registration } from '../models/Registration.js'

const eventsRouter = Router()
const allowedStatuses = new Set(['draft', 'published', 'cancelled', 'completed'])
const editableFields = [
  'title',
  'description',
  'category',
  'location',
  'organizer',
  'imageUrl',
  'startAt',
  'registrationDeadline',
  'capacity',
  'status',
]
const datePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function parseDate(value, label) {
  if (typeof value !== 'string' || !datePattern.test(value)) {
    throw new Error(`${label} must be an ISO 8601 date with a timezone.`)
  }
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`${label} must be a valid date.`)
  }
  return date
}

function validateEventInput(body, { partial = false } = {}) {
  if (!isObject(body)) {
    return { error: 'A JSON object is required.' }
  }

  const fields = Object.keys(body)
  if (fields.some((field) => !editableFields.includes(field))) {
    return { error: 'Event contains unsupported fields.' }
  }
  if (!partial && !['title', 'description', 'category', 'location', 'startAt', 'registrationDeadline', 'capacity']
    .every((field) => Object.hasOwn(body, field))) {
    return { error: 'Provide title, description, category, location, startAt, registrationDeadline, and capacity.' }
  }
  if (partial && fields.length === 0) {
    return { error: 'Provide at least one event field to update.' }
  }

  const values = {}
  const stringFields = ['title', 'description', 'category', 'location', 'organizer', 'imageUrl']
  const requiredStringFields = new Set(['title', 'description', 'category', 'location'])
  const maxLengths = {
    title: 160,
    description: 5000,
    category: 80,
    location: 200,
    organizer: 120,
    imageUrl: 2048,
  }
  for (const field of stringFields) {
    if (!Object.hasOwn(body, field)) continue
    if (typeof body[field] !== 'string'
      || (requiredStringFields.has(field) && !body[field].trim())) {
      return { error: `${field} must be a ${requiredStringFields.has(field) ? 'non-empty ' : ''}string.` }
    }
    const value = body[field].trim()
    const maxLength = maxLengths[field]
    if (value.length > maxLength) {
      return { error: `${field} must be no more than ${maxLength} characters.` }
    }
    if (field === 'imageUrl' && value) {
      let parsedUrl
      try {
        parsedUrl = new URL(value)
      } catch {
        return { error: 'imageUrl must be an absolute HTTP or HTTPS URL.' }
      }
      if (!['http:', 'https:'].includes(parsedUrl.protocol)
        || !parsedUrl.hostname
        || parsedUrl.username
        || parsedUrl.password) {
        return { error: 'imageUrl must be an absolute HTTP or HTTPS URL without credentials.' }
      }
    }
    values[field] = value
  }

  for (const field of ['startAt', 'registrationDeadline']) {
    if (!Object.hasOwn(body, field)) continue
    try {
      values[field] = parseDate(body[field], field)
    } catch (error) {
      return { error: error.message }
    }
  }

  if (Object.hasOwn(body, 'capacity')) {
    if (!Number.isInteger(body.capacity) || body.capacity < 1) {
      return { error: 'capacity must be a positive integer.' }
    }
    values.capacity = body.capacity
  }

  if (Object.hasOwn(body, 'status')) {
    if (!allowedStatuses.has(body.status)) {
      return { error: 'status must be draft, published, cancelled, or completed.' }
    }
    values.status = body.status
  }

  if (Object.hasOwn(values, 'startAt') && Object.hasOwn(values, 'registrationDeadline')
    && values.registrationDeadline > values.startAt) {
    return { error: 'registrationDeadline cannot be after startAt.' }
  }

  return { values }
}

function sendEventError(response, error) {
  if (error && error.code === 11000) {
    return response.status(409).json({ error: { message: 'An event with conflicting details already exists.' } })
  }
  if (error && error.name === 'ValidationError') {
    return response.status(400).json({ error: { message: 'Event details failed validation.' } })
  }
  throw error
}

const requireAdmin = [authenticate(), requireRole('admin')]

eventsRouter.get('/', async (request, response) => {
  const filter = { status: 'published' }
  const startAtFilter = { $gt: new Date() }
  if (request.query.category !== undefined) {
    if (typeof request.query.category !== 'string' || !request.query.category.trim()) {
      return response.status(400).json({ error: { message: 'category must be a non-empty string.' } })
    }
    filter.category = request.query.category.trim()
  }

  if (request.query.search !== undefined) {
    if (typeof request.query.search !== 'string' || request.query.search.trim().length > 120) {
      return response.status(400).json({ error: { message: 'search must be a string no longer than 120 characters.' } })
    }
    const search = request.query.search.trim()
    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      filter.$or = ['title', 'description', 'location', 'organizer'].map((field) => ({
        [field]: { $regex: escapedSearch, $options: 'i' },
      }))
    }
  }

  if (request.query.from !== undefined || request.query.to !== undefined) {
    for (const [parameter, operator] of [['from', '$gte'], ['to', '$lte']]) {
      if (request.query[parameter] === undefined) continue
      try {
        startAtFilter[operator] = parseDate(request.query[parameter], parameter)
      } catch (error) {
        return response.status(400).json({ error: { message: error.message } })
      }
    }
    if (startAtFilter.$gte && startAtFilter.$lte && startAtFilter.$gte > startAtFilter.$lte) {
      return response.status(400).json({ error: { message: 'from cannot be after to.' } })
    }
  }
  filter.startAt = startAtFilter

  const events = await Event.find(filter).sort({ startAt: 1 })
  return response.json({ events })
})

eventsRouter.get('/manage', ...requireAdmin, async (_request, response) => {
  const events = await Event.find({}).sort({ startAt: 1 })
  return response.json({ events })
})

eventsRouter.get('/:eventId', async (request, response) => {
  if (!/^[\da-f]{24}$/i.test(request.params.eventId)) {
    return response.status(400).json({ error: { message: 'eventId must be a valid identifier.' } })
  }

  const event = await Event.findOne({
    _id: request.params.eventId,
    status: 'published',
    startAt: { $gt: new Date() },
  })
  if (!event) {
    return response.status(404).json({ error: { message: 'Event not found.' } })
  }
  return response.json({ event })
})

eventsRouter.post('/', ...requireAdmin, async (request, response) => {
  const result = validateEventInput(request.body)
  if (result.error) {
    return response.status(400).json({ error: { message: result.error } })
  }

  try {
    const event = await Event.create(result.values)
    return response.status(201).json({ event })
  } catch (error) {
    return sendEventError(response, error)
  }
})

eventsRouter.patch('/:eventId', ...requireAdmin, async (request, response) => {
  if (!/^[\da-f]{24}$/i.test(request.params.eventId)) {
    return response.status(400).json({ error: { message: 'eventId must be a valid identifier.' } })
  }
  const result = validateEventInput(request.body, { partial: true })
  if (result.error) {
    return response.status(400).json({ error: { message: result.error } })
  }

  const existing = await Event.findById(request.params.eventId)
  if (!existing) {
    return response.status(404).json({ error: { message: 'Event not found.' } })
  }

  const updatedStartAt = result.values.startAt || existing.startAt
  const updatedDeadline = result.values.registrationDeadline || existing.registrationDeadline
  if (updatedDeadline > updatedStartAt) {
    return response.status(400).json({ error: { message: 'registrationDeadline cannot be after startAt.' } })
  }
  if (Object.hasOwn(result.values, 'capacity') && result.values.capacity < existing.registeredCount) {
    return response.status(400).json({
      error: { message: 'capacity cannot be less than the number of registered participants.' },
    })
  }

  try {
    if (Object.hasOwn(result.values, 'capacity')) {
      const updated = await Event.findOneAndUpdate({
        _id: request.params.eventId,
        $expr: { $lte: ['$registeredCount', result.values.capacity] },
      }, { $set: result.values }, { new: true, runValidators: true })
      if (!updated) {
        const latest = await Event.findById(request.params.eventId)
        if (!latest) {
          return response.status(404).json({ error: { message: 'Event not found.' } })
        }
        return response.status(409).json({
          error: { message: 'Event registrations changed; capacity was not updated.' },
        })
      }
      return response.json({ event: updated })
    }

    for (const [field, value] of Object.entries(result.values)) {
      existing[field] = value
    }
    await existing.save()
    return response.json({ event: existing })
  } catch (error) {
    return sendEventError(response, error)
  }
})

eventsRouter.delete('/:eventId', ...requireAdmin, async (request, response) => {
  if (!/^[\da-f]{24}$/i.test(request.params.eventId)) {
    return response.status(400).json({ error: { message: 'eventId must be a valid identifier.' } })
  }

  const registrations = await Registration.countDocuments({ event: request.params.eventId })
  if (registrations > 0) {
    return response.status(409).json({
      error: { message: 'Events with registration history cannot be deleted; change the event status instead.' },
    })
  }

  const event = await Event.findOneAndDelete({
    _id: request.params.eventId,
    registeredCount: 0,
  })
  if (!event) {
    const stillExists = await Event.exists({ _id: request.params.eventId })
    if (!stillExists) {
      return response.status(404).json({ error: { message: 'Event not found.' } })
    }
    return response.status(409).json({
      error: { message: 'Event registrations changed; the event was not deleted.' },
    })
  }
  return response.json({ message: 'Event deleted.' })
})

eventsRouter.patch('/:eventId/participants/:registrationId/attendance', ...requireAdmin, async (request, response) => {
  const { eventId, registrationId } = request.params
  if (!/^[\da-f]{24}$/i.test(eventId) || !/^[\da-f]{24}$/i.test(registrationId)) {
    return response.status(400).json({ error: { message: 'Event and registration IDs must be valid identifiers.' } })
  }
  if (!isObject(request.body)
    || Object.keys(request.body).length !== 1
    || !['present', 'absent'].includes(request.body.attendance)) {
    return response.status(400).json({ error: { message: 'attendance must be present or absent.' } })
  }

  const registration = await Registration.findOneAndUpdate(
    { _id: registrationId, event: eventId, status: 'registered' },
    { $set: { attendance: request.body.attendance } },
    { new: true, runValidators: true },
  )
  if (!registration) {
    return response.status(404).json({ error: { message: 'Active event registration not found.' } })
  }
  return response.json({ participant: { id: String(registration._id), attendance: registration.attendance } })
})

eventsRouter.get('/:eventId/participants', ...requireAdmin, async (request, response) => {
  if (!/^[\da-f]{24}$/i.test(request.params.eventId)) {
    return response.status(400).json({ error: { message: 'eventId must be a valid identifier.' } })
  }
  const status = request.query.status === undefined ? 'all' : request.query.status
  if (typeof status !== 'string' || !['all', 'registered', 'cancelled'].includes(status)) {
    return response.status(400).json({
      error: { message: 'status must be all, registered, or cancelled.' },
    })
  }
  const search = request.query.search === undefined ? '' : request.query.search
  if (typeof search !== 'string' || search.trim().length > 120) {
    return response.status(400).json({
      error: { message: 'search must be a string no longer than 120 characters.' },
    })
  }

  const event = await Event.findById(request.params.eventId)
  if (!event) {
    return response.status(404).json({ error: { message: 'Event not found.' } })
  }

  const participants = await Registration.find({ event: event._id })
    .populate('user', 'name email')
    .sort({ createdAt: 1 })
  const activeCount = participants.filter((registration) => registration.status === 'registered').length
  const cancelledCount = participants.length - activeCount
  const searchValue = search.trim().toLowerCase()
  const filteredParticipants = participants
    .filter((registration) => status === 'all' || registration.status === status)
    .filter((registration) => {
      if (!searchValue) return true
      const name = registration.studentName || registration.user?.name || ''
      const email = registration.studentEmail || registration.user?.email || ''
      return `${name} ${email}`.toLowerCase().includes(searchValue)
    })
    .map((registration) => ({
      id: String(registration._id),
      studentName: registration.studentName || registration.user?.name || 'Unknown student',
      studentEmail: registration.studentEmail || registration.user?.email || '',
      status: registration.status,
      attendance: registration.attendance || 'unmarked',
      registeredAt: registration.createdAt,
      updatedAt: registration.updatedAt,
    }))
  return response.json({
    event,
    stats: {
      capacity: event.capacity,
      registered: activeCount,
      cancelled: cancelledCount,
      remaining: Math.max(0, event.capacity - activeCount),
    },
    participants: filteredParticipants,
  })
})
export { eventsRouter, validateEventInput }
