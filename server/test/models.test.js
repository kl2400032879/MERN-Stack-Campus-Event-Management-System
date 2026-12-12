import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifyMongoConnectionError,
  getMongoUri,
  inspectMongoUri,
} from '../src/config/database.js'
import { Event } from '../src/models/Event.js'
import { EmailOtp } from '../src/models/EmailOtp.js'
import { Registration } from '../src/models/Registration.js'
import { User } from '../src/models/User.js'

test('database configuration requires a MongoDB URI without exposing its value', () => {
  assert.throws(() => getMongoUri(''), /MONGODB_URI is required/)
  assert.throws(() => getMongoUri('https://example.test/secret'), /mongodb or mongodb\+srv/)
  assert.equal(getMongoUri('mongodb://localhost:27017/campusconnect'), 'mongodb://localhost:27017/campusconnect')
})

test('MongoDB URI preflight reports only safe Atlas, database, and credential checks', () => {
  const diagnostics = inspectMongoUri(
    'mongodb+srv://campus-user:sample%40password@cluster0.example.mongodb.net/campus?retryWrites=true',
  )

  assert.deepEqual(diagnostics, {
    formatValid: true,
    atlasHostname: true,
    databaseNamePresent: true,
    credentialsPresent: true,
    passwordEncodingValid: true,
  })
  assert.equal(JSON.stringify(diagnostics).includes('sample'), false)

  const malformedCredentials = inspectMongoUri(
    'mongodb+srv://campus-user:sample@password@cluster0.example.mongodb.net/campus',
  )
  assert.equal(malformedCredentials.passwordEncodingValid, false)

  const missingDatabase = inspectMongoUri('mongodb+srv://campus-user:sample%40password@cluster0.example.mongodb.net/')
  assert.equal(missingDatabase.databaseNamePresent, false)
})

test('MongoDB connection errors are categorized without returning original details', () => {
  const dnsCause = Object.assign(new Error('hostname details are not for logs'), { code: 'ENOTFOUND' })
  const selectionError = Object.assign(new Error('server selection failed'), {
    name: 'MongoServerSelectionError',
    cause: dnsCause,
  })

  assert.equal(classifyMongoConnectionError(selectionError), 'DNS')
  assert.equal(classifyMongoConnectionError(Object.assign(new Error('TLS handshake failed'), {
    code: 'ERR_TLS_CERT_ALTNAME_INVALID',
  })), 'TLS')
  assert.equal(classifyMongoConnectionError(Object.assign(new Error('Authentication failed'), {
    code: 18,
  })), 'authentication')
  assert.equal(classifyMongoConnectionError(Object.assign(new Error('no matching server'), {
    name: 'MongooseServerSelectionError',
  })), 'server selection')
})

test('user schema requires identity and a hashed password and has a unique email index', async () => {
  const missingFields = new User({})
  const error = await missingFields.validate().catch((validationError) => validationError)
  assert.ok(error.errors.name)
  assert.ok(error.errors.email)
  assert.ok(error.errors.passwordHash)
  assert.ok(User.schema.indexes().some(([index, options]) => index.email === 1 && options.unique))

  const user = new User({ name: ' Student ', email: 'STUDENT@example.edu', passwordHash: 'hash' })
  await user.validate()
  assert.equal(user.name, 'Student')
  assert.equal(user.email, 'student@example.edu')
  assert.equal(user.role, 'student')
  assert.equal(user.emailVerified, true)
  assert.equal(user.emailVerificationAttempts, 0)
  assert.equal(User.schema.path('passwordHash').options.select, false)
  assert.equal(User.schema.path('emailVerificationCodeHash').options.select, false)
})

test('email OTP schema stores scoped hashes with unique and TTL indexes', () => {
  assert.equal(EmailOtp.schema.path('otpHash').options.select, false)
  assert.equal(EmailOtp.schema.path('registrationTokenHash').options.select, false)
  assert.ok(EmailOtp.schema.indexes().some(([index, options]) =>
    index.email === 1 && index.purpose === 1 && options.unique))
  assert.ok(EmailOtp.schema.indexes().some(([index, options]) =>
    index.cleanupAt === 1 && options.expireAfterSeconds === 0))
})

test('event schema validates capacity and exposes event list indexes', async () => {
  const event = new Event({
    title: 'Campus event',
    description: 'A campus event description',
    category: 'Community',
    location: 'Campus green',
    organizer: 'Student Association',
    imageUrl: 'https://example.edu/event.jpg',
    startAt: new Date('2027-01-01T10:00:00Z'),
    registrationDeadline: new Date('2026-12-31T10:00:00Z'),
    capacity: 20,
  })
  await event.validate()
  assert.equal(event.status, 'draft')
  assert.equal(event.organizer, 'Student Association')
  assert.equal(event.imageUrl, 'https://example.edu/event.jpg')
  assert.ok(Event.schema.indexes().some(([index]) => index.status === 1 && index.startAt === 1))

  event.capacity = 0
  await assert.rejects(event.validate(), /capacity/)
})

test('registration schema stores student identity and uniquely indexes an event and user pair', async () => {
  const missingIdentity = new Registration({
    event: '507f1f77bcf86cd799439011',
    user: '507f1f77bcf86cd799439013',
  })
  const validationError = await missingIdentity.validate().catch((error) => error)
  assert.ok(validationError.errors.studentName)
  assert.ok(validationError.errors.studentEmail)

  const registration = new Registration({
    event: '507f1f77bcf86cd799439011',
    user: '507f1f77bcf86cd799439013',
    studentName: ' Student Name ',
    studentEmail: 'STUDENT@example.edu',
  })
  await registration.validate()
  assert.equal(registration.studentName, 'Student Name')
  assert.equal(registration.studentEmail, 'student@example.edu')
  assert.equal(registration.attendance, 'unmarked')
  registration.attendance = 'late'
  await assert.rejects(registration.validate(), /attendance/)
  assert.ok(Registration.schema.options.timestamps)
  assert.ok(Registration.schema.indexes().some(([index, options]) =>
    index.event === 1 && index.user === 1 && options.unique))
})
