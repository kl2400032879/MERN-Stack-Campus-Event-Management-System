import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import cookieParser from 'cookie-parser'
import express from 'express'
import { createServer } from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import { createAuthRouter } from '../src/routes/auth.js'

const testSecret = 'test-secret-with-more-than-thirty-two-characters'
const testRegistrationToken = 'test-registration-capability-token'
const startTime = new Date('2026-12-10T10:00:00Z')

function matches(document, filter) {
  if (!document) return false
  return Object.entries(filter).every(([key, expected]) => {
    const actual = document[key]
    if (expected && typeof expected === 'object' && !(expected instanceof Date)) {
      return Object.entries(expected).every(([operator, value]) => {
        if (operator === '$exists') return value ? actual !== undefined : actual === undefined
        if (operator === '$gt') return actual > value
        if (operator === '$lt') return actual < value
        return false
      })
    }
    if (actual instanceof Date && expected instanceof Date) {
      return actual.getTime() === expected.getTime()
    }
    return actual === expected
  })
}

function createMemoryModels() {
  const users = []
  let challenge
  let nextId = 0

  const userModel = {
    users,
    exists: async ({ email }) => users.some((user) => user.email === email) || null,
    create: async (value) => {
      if (users.some((user) => user.email === value.email)) {
        throw Object.assign(new Error('duplicate key'), { code: 11000 })
      }
      const user = { _id: `user-${users.length + 1}`, ...value }
      users.push(user)
      return user
    },
    findOne: (filter) => ({
      select: async () => users.find((user) => matches(user, filter)) || null,
    }),
  }

  const emailOtpModel = {
    get challenge() {
      return challenge
    },
    findOne: (filter) => ({
      select: async () => matches(challenge, filter) ? challenge : null,
    }),
    findOneAndUpdate: async (filter, update, options = {}) => {
      if (!matches(challenge, filter)) {
        if (!options.upsert || challenge) return null
        challenge = {
          _id: `challenge-${++nextId}`,
          email: filter.email,
          purpose: filter.purpose,
        }
        Object.assign(challenge, update.$setOnInsert || {})
      }
      Object.assign(challenge, update.$set || {})
      for (const field of Object.keys(update.$unset || {})) delete challenge[field]
      return challenge
    },
    updateOne: async (filter, update) => {
      if (!matches(challenge, filter)) return { modifiedCount: 0 }
      for (const [field, amount] of Object.entries(update.$inc || {})) {
        challenge[field] = (challenge[field] || 0) + amount
      }
      Object.assign(challenge, update.$set || {})
      for (const field of Object.keys(update.$unset || {})) delete challenge[field]
      return { modifiedCount: 1 }
    },
  }

  return { userModel, emailOtpModel }
}

async function listen(context, options) {
  const testApp = express()
  testApp.use(express.json(), cookieParser())
  testApp.use('/api/auth', createAuthRouter(options))
  const server = createServer(testApp)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  return `http://127.0.0.1:${server.address().port}/api/auth`
}

function setSecret(context) {
  const originalSecret = process.env.JWT_SECRET
  process.env.JWT_SECRET = testSecret
  context.after(() => {
    if (originalSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = originalSecret
  })
}

function post(baseUrl, path, body) {
  return fetch(`${baseUrl}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function createOptions(models, overrides = {}) {
  return {
    ...models,
    clock: () => startTime,
    generateCode: () => '482615',
    generateRegistrationToken: () => testRegistrationToken,
    sendVerificationCode: async () => {},
    verifyEmailTransport: async () => {},
    ...overrides,
  }
}

test('send-otp validates email, sends only for eligible addresses, and stores only a scoped hash', async (context) => {
  setSecret(context)
  const models = createMemoryModels()
  const sent = []
  const baseUrl = await listen(context, createOptions(models, {
    sendVerificationCode: async (email, code) => sent.push({ email, code }),
  }))

  const invalid = await post(baseUrl, 'send-otp', { email: 'not-an-email' })
  assert.equal(invalid.status, 400)
  assert.equal(sent.length, 0)

  const response = await post(baseUrl, 'send-otp', { email: 'STUDENT@example.edu' })
  const body = await response.json()
  assert.equal(response.status, 202)
  assert.equal(body.expiresInSeconds, 300)
  assert.equal(body.resendAfterSeconds, 60)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0], { email: 'student@example.edu', code: '482615' })
  assert.equal(JSON.stringify(body).includes('482615'), false)
  assert.match(models.emailOtpModel.challenge.otpHash, /^[a-f\d]{64}$/)
  assert.notEqual(models.emailOtpModel.challenge.otpHash, '482615')
  assert.equal(models.emailOtpModel.challenge.otpExpiresAt.getTime() - startTime.getTime(), 300000)

  models.userModel.users.push({ _id: 'existing', email: 'existing@example.edu' })
  const existingResponse = await post(baseUrl, 'send-otp', { email: 'existing@example.edu' })
  assert.equal(existingResponse.status, response.status)
  assert.deepEqual(await existingResponse.json(), body)
  assert.equal(sent.length, 1)
})

test('send-otp logs accepted and skipped outcomes without sensitive request data', async (context) => {
  setSecret(context)
  const originalInfo = console.info
  const logged = []
  console.info = (...values) => logged.push(values)
  context.after(() => {
    console.info = originalInfo
  })

  const newUserModels = createMemoryModels()
  let sendCalls = 0
  const newUserUrl = await listen(context, createOptions(newUserModels, {
    sendVerificationCode: async () => {
      sendCalls += 1
    },
  }))
  const acceptedResponse = await post(newUserUrl, 'send-otp', { email: 'new-student@example.edu' })
  assert.equal(acceptedResponse.status, 202)

  const existingUserModels = createMemoryModels()
  existingUserModels.userModel.users.push({ _id: 'existing', email: 'existing@example.edu' })
  let verifyCalls = 0
  const existingUserUrl = await listen(context, createOptions(existingUserModels, {
    verifyEmailTransport: async () => {
      verifyCalls += 1
    },
    sendVerificationCode: async () => {
      sendCalls += 1
    },
  }))
  const skippedResponse = await post(existingUserUrl, 'send-otp', { email: 'existing@example.edu' })
  assert.equal(skippedResponse.status, 202)
  assert.equal(sendCalls, 1)
  assert.equal(verifyCalls, 1)

  const events = logged
    .filter(([message]) => message === 'CampusConnect OTP request.')
    .map(([, fields]) => fields)
  assert.deepEqual(events.map(({ event, outcome }) => [event, outcome]), [
    ['request_started', undefined],
    ['send_verification_code_reached', undefined],
    ['final_outcome', 'accepted'],
    ['request_started', undefined],
    ['final_outcome', 'skipped'],
  ])
  const output = JSON.stringify(logged)
  for (const sensitiveValue of [
    'new-student@example.edu',
    'existing@example.edu',
    '482615',
    testRegistrationToken,
  ]) {
    assert.equal(output.includes(sensitiveValue), false)
  }
})

test('verify-otp rejects wrong, expired, repeated and over-attempt codes', async (context) => {
  setSecret(context)
  const models = createMemoryModels()
  let now = new Date(startTime)
  const baseUrl = await listen(context, createOptions(models, {
    clock: () => now,
  }))

  await post(baseUrl, 'send-otp', { email: 'student@example.edu' })
  const wrong = await post(baseUrl, 'verify-otp', { email: 'student@example.edu', code: '000000' })
  assert.equal(wrong.status, 400)
  assert.equal(models.emailOtpModel.challenge.attempts, 1)

  const correct = await post(baseUrl, 'verify-otp', { email: 'student@example.edu', code: '482615' })
  assert.equal(correct.status, 200)
  const verifiedBody = await correct.json()
  assert.equal(verifiedBody.registrationToken, testRegistrationToken)
  assert.equal(verifiedBody.expiresInSeconds, 600)
  assert.equal(models.emailOtpModel.challenge.otpHash, undefined)
  assert.notEqual(models.emailOtpModel.challenge.registrationTokenHash, testRegistrationToken)
  assert.equal(JSON.stringify(verifiedBody).includes('482615'), false)

  const reused = await post(baseUrl, 'verify-otp', { email: 'student@example.edu', code: '482615' })
  assert.equal(reused.status, 400)

  const expiredModels = createMemoryModels()
  const expiredUrl = await listen(context, createOptions(expiredModels, {
    clock: () => now,
  }))
  await post(expiredUrl, 'send-otp', { email: 'expired@example.edu' })
  now = new Date(startTime.getTime() + 5 * 60 * 1000)
  const expired = await post(expiredUrl, 'verify-otp', { email: 'expired@example.edu', code: '482615' })
  assert.equal(expired.status, 400)

  const attemptsModels = createMemoryModels()
  now = new Date(startTime)
  const attemptsUrl = await listen(context, createOptions(attemptsModels, {
    clock: () => now,
  }))
  await post(attemptsUrl, 'send-otp', { email: 'attempts@example.edu' })
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const invalid = await post(attemptsUrl, 'verify-otp', {
      email: 'attempts@example.edu',
      code: '000000',
    })
    assert.equal(invalid.status, 400)
  }
  const overLimit = await post(attemptsUrl, 'verify-otp', {
    email: 'attempts@example.edu',
    code: '482615',
  })
  assert.equal(overLimit.status, 400)
  assert.equal(attemptsModels.emailOtpModel.challenge.attempts, 5)
})

test('resending invalidates the previous OTP and enforces cooldown and hourly limits', async (context) => {
  setSecret(context)
  const models = createMemoryModels()
  let now = new Date(startTime)
  let nextCode = 482615
  const sentCodes = []
  const baseUrl = await listen(context, createOptions(models, {
    clock: () => now,
    generateCode: () => String(nextCode++),
    sendVerificationCode: async (_email, code) => sentCodes.push(code),
  }))

  await post(baseUrl, 'send-otp', { email: 'student@example.edu' })
  const cooldown = await post(baseUrl, 'send-otp', { email: 'student@example.edu' })
  assert.equal(cooldown.status, 429)
  assert.equal((await cooldown.json()).retryAfterSeconds, 60)
  assert.equal(cooldown.headers.get('retry-after'), '60')
  assert.equal(sentCodes.length, 1)

  now = new Date(startTime.getTime() + 60 * 1000)
  await post(baseUrl, 'send-otp', { email: 'student@example.edu' })
  assert.equal(sentCodes.length, 2)
  const oldCode = await post(baseUrl, 'verify-otp', { email: 'student@example.edu', code: '482615' })
  assert.equal(oldCode.status, 400)
  const newCode = await post(baseUrl, 'verify-otp', { email: 'student@example.edu', code: '482616' })
  assert.equal(newCode.status, 200)

  const limitedModels = createMemoryModels()
  let limitedNow = new Date(startTime)
  const limitedUrl = await listen(context, createOptions(limitedModels, {
    clock: () => limitedNow,
  }))
  for (let sentCount = 0; sentCount < 5; sentCount += 1) {
    const response = await post(limitedUrl, 'send-otp', { email: 'limited@example.edu' })
    assert.equal(response.status, 202)
    limitedNow = new Date(limitedNow.getTime() + 60 * 1000)
  }
  const hourlyLimit = await post(limitedUrl, 'send-otp', { email: 'limited@example.edu' })
  assert.equal(hourlyLimit.status, 429)
  assert.equal((await hourlyLimit.json()).retryAfterSeconds, 55 * 60)
  limitedNow = new Date(startTime.getTime() + 60 * 60 * 1000)
  const hourlyWindowExpired = await post(limitedUrl, 'send-otp', { email: 'limited@example.edu' })
  assert.equal(hourlyWindowExpired.status, 202)
  assert.equal(limitedModels.emailOtpModel.challenge.sendCount, 1)
})

test('SMTP failures use bounded backoff and do not consume successful-send quota', async (context) => {
  setSecret(context)
  const models = createMemoryModels()
  let now = new Date(startTime)
  let nextCode = 482615
  let failDelivery = true
  let registrationTokenGenerations = 0
  const baseUrl = await listen(context, createOptions(models, {
    clock: () => now,
    generateCode: () => String(nextCode++),
    generateRegistrationToken: () => {
      registrationTokenGenerations += 1
      return testRegistrationToken
    },
    sendVerificationCode: async () => {
      if (failDelivery) throw new Error('SMTP delivery rejected')
    },
  }))

  const backoffs = [30, 60, 120, 240, 300]
  for (const retryAfterSeconds of backoffs) {
    const failed = await post(baseUrl, 'send-otp', { email: 'retry@example.edu' })
    assert.equal(failed.status, 503)
    assert.equal((await failed.json()).retryAfterSeconds, retryAfterSeconds)
    assert.equal(models.emailOtpModel.challenge.sendCount, 0)
    assert.equal(models.emailOtpModel.challenge.otpHash, undefined)
    assert.equal(registrationTokenGenerations, 0)

    const earlyRetry = await post(baseUrl, 'send-otp', { email: 'retry@example.edu' })
    assert.equal(earlyRetry.status, 429)
    assert.equal((await earlyRetry.json()).retryAfterSeconds, retryAfterSeconds)
    now = new Date(now.getTime() + retryAfterSeconds * 1000)
  }

  failDelivery = false
  const delivered = await post(baseUrl, 'send-otp', { email: 'retry@example.edu' })
  assert.equal(delivered.status, 202)
  assert.equal(models.emailOtpModel.challenge.sendCount, 1)
  assert.equal(models.emailOtpModel.challenge.deliveryFailureCount, 0)
  assert.equal(registrationTokenGenerations, 0)

  const verified = await post(baseUrl, 'verify-otp', {
    email: 'retry@example.edu',
    code: '482620',
  })
  assert.equal(verified.status, 200)
  assert.equal(registrationTokenGenerations, 1)
})

test('legacy and future-dated OTP counters cannot cause an indefinite cooldown', async (context) => {
  setSecret(context)
  const models = createMemoryModels()
  let now = new Date(startTime)
  let nextCode = 482615
  const baseUrl = await listen(context, createOptions(models, {
    clock: () => now,
    generateCode: () => String(nextCode++),
  }))

  await post(baseUrl, 'send-otp', { email: 'legacy@example.edu' })
  models.emailOtpModel.challenge.sendWindowVersion = undefined
  models.emailOtpModel.challenge.sendCount = 5
  now = new Date(startTime.getTime() + 5 * 60 * 1000)
  const legacyRetry = await post(baseUrl, 'send-otp', { email: 'legacy@example.edu' })
  assert.equal(legacyRetry.status, 202)
  assert.equal(models.emailOtpModel.challenge.sendCount, 1)
  assert.equal(models.emailOtpModel.challenge.sendWindowVersion, 2)

  models.emailOtpModel.challenge.sendCount = 5
  models.emailOtpModel.challenge.lastSentAt = new Date(now.getTime() + 5 * 60 * 60 * 1000)
  models.emailOtpModel.challenge.sendWindowStartedAt = new Date(now.getTime() + 5 * 60 * 60 * 1000)
  now = new Date(now.getTime() + 60 * 1000)
  const futureTimestampRetry = await post(baseUrl, 'send-otp', { email: 'legacy@example.edu' })
  assert.equal(futureTimestampRetry.status, 202)
  assert.equal(models.emailOtpModel.challenge.sendCount, 1)
})

test('registration requires a one-use verified token, hashes passwords, and creates a student session', async (context) => {
  setSecret(context)
  const models = createMemoryModels()
  const baseUrl = await listen(context, createOptions(models))

  const missingProof = await post(baseUrl, 'register', {
    name: 'Student',
    email: 'student@example.edu',
    password: 'a-safe-password',
  })
  assert.equal(missingProof.status, 400)
  assert.equal(models.userModel.users.length, 0)

  const bypass = await post(baseUrl, 'register', {
    name: 'Student',
    email: 'student@example.edu',
    password: 'a-safe-password',
    registrationToken: testRegistrationToken,
  })
  assert.equal(bypass.status, 403)
  assert.equal(models.userModel.users.length, 0)

  await post(baseUrl, 'send-otp', { email: 'student@example.edu' })
  const verified = await post(baseUrl, 'verify-otp', { email: 'student@example.edu', code: '482615' })
  const { registrationToken } = await verified.json()
  const wrongEmail = await post(baseUrl, 'register', {
    name: 'Student',
    email: 'another@example.edu',
    password: 'a-safe-password',
    registrationToken,
  })
  assert.equal(wrongEmail.status, 403)

  const registration = await post(baseUrl, 'register', {
    name: ' Student ',
    email: 'STUDENT@example.edu',
    password: 'a-safe-password',
    registrationToken,
  })
  const registrationBody = await registration.json()
  assert.equal(registration.status, 201)
  assert.equal(registrationBody.user.name, 'Student')
  assert.equal(registrationBody.user.email, 'student@example.edu')
  assert.equal(registrationBody.user.role, 'student')
  assert.equal(models.userModel.users[0].emailVerified, true)
  assert.notEqual(models.userModel.users[0].passwordHash, 'a-safe-password')
  assert.equal(await bcrypt.compare('a-safe-password', models.userModel.users[0].passwordHash), true)
  assert.equal(JSON.stringify(registrationBody).includes('passwordHash'), false)
  assert.match(registration.headers.get('set-cookie'), /HttpOnly/i)
  assert.equal(models.emailOtpModel.challenge.consumedAt.getTime(), startTime.getTime())

  const replay = await post(baseUrl, 'register', {
    name: 'Student',
    email: 'student@example.edu',
    password: 'a-safe-password',
    registrationToken,
  })
  assert.equal(replay.status, 409)

  const login = await post(baseUrl, 'login', {
    email: 'student@example.edu',
    password: 'a-safe-password',
    expectedRole: 'student',
  })
  assert.equal(login.status, 200)
  assert.equal((await login.json()).user.role, 'student')
})

test('SMTP delivery failures invalidate the stored code and never return it', async (context) => {
  setSecret(context)
  const models = createMemoryModels()
  const originalError = console.error
  const originalInfo = console.info
  const logged = []
  const infoLogged = []
  console.error = (...values) => logged.push(values)
  console.info = (...values) => infoLogged.push(values)
  context.after(() => {
    console.error = originalError
    console.info = originalInfo
  })
  const baseUrl = await listen(context, createOptions(models, {
    sendVerificationCode: async () => {
      throw Object.assign(new Error('test SMTP failure with private details'), {
        code: 'EAUTH',
        command: 'AUTH PLAIN',
        responseCode: 535,
        response: '535 Authentication failed; otp=482615; token=private-token',
      })
    },
  }))

  const response = await post(baseUrl, 'send-otp', { email: 'student@example.edu' })
  const body = await response.json()
  assert.equal(response.status, 503)
  assert.equal(JSON.stringify(body).includes('482615'), false)
  assert.equal(models.emailOtpModel.challenge.otpHash, undefined)
  const diagnosticOutput = JSON.stringify(logged)
  assert.match(diagnosticOutput, /EAUTH/)
  assert.match(diagnosticOutput, /AUTH PLAIN/)
  assert.match(diagnosticOutput, /535/)
  assert.equal(diagnosticOutput.includes('482615'), false)
  assert.equal(diagnosticOutput.includes('private-token'), false)
  assert.deepEqual(
    infoLogged
      .filter(([message]) => message === 'CampusConnect OTP request.')
      .map(([, fields]) => fields),
    [
      { event: 'request_started' },
      { event: 'send_verification_code_reached' },
      { event: 'final_outcome', outcome: 'failed' },
    ],
  )

  const existingModels = createMemoryModels()
  existingModels.userModel.users.push({ _id: 'existing', email: 'existing@example.edu' })
  const existingUrl = await listen(context, createOptions(existingModels, {
    verifyEmailTransport: async () => {
      throw new Error('test SMTP verification failure with private details')
    },
  }))
  const existingResponse = await post(existingUrl, 'send-otp', { email: 'existing@example.edu' })
  assert.equal(existingResponse.status, response.status)
  assert.equal((await existingResponse.json()).error.message, body.error.message)
})
