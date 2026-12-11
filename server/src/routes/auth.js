import bcrypt from 'bcryptjs'
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto'
import { Router } from 'express'
import {
  authCookieName,
  authCookieOptions,
  authTokenLifetimeSeconds,
  createSessionToken,
  getJwtSecret,
} from '../config/auth.js'
import {
  createVerificationMailer,
  logEmailDeliveryFailure,
  verifyEmailProviderConfiguration,
} from '../config/email.js'
import { authenticate } from '../middleware/auth.js'
import { EmailOtp } from '../models/EmailOtp.js'
import { User } from '../models/User.js'

const passwordRounds = 12
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const verificationCodeLifetimeMs = 5 * 60 * 1000
const verificationResendCooldownMs = 60 * 1000
const maxVerificationAttempts = 5
const verificationSendWindowMs = 60 * 60 * 1000
const maxVerificationSendsPerWindow = 5
const emailFailureBackoffBaseMs = 30 * 1000
const emailFailureBackoffMaxMs = 5 * 60 * 1000
const sendWindowVersion = 2
const registrationTokenLifetimeMs = 10 * 60 * 1000
const otpCleanupDelayMs = 24 * 60 * 60 * 1000
const registrationPurpose = 'registration'

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function serializeUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  }
}

function setSessionCookie(response, user) {
  response.cookie(authCookieName, createSessionToken(user), {
    ...authCookieOptions(),
    maxAge: authTokenLifetimeSeconds * 1000,
  })
}

function isDuplicateKeyError(error) {
  return error && error.code === 11000
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function isValidEmail(email) {
  return email.length <= 254 && emailPattern.test(email)
}

function validPassword(password) {
  return typeof password === 'string'
    && Buffer.byteLength(password, 'utf8') >= 8
    && Buffer.byteLength(password, 'utf8') <= 72
}

function hashVerificationCode(email, code) {
  return createHmac('sha256', getJwtSecret())
    .update(`${email}:${code}`)
    .digest('hex')
}

function hashRegistrationOtp(email, purpose, code) {
  return createHmac('sha256', getJwtSecret())
    .update(`${purpose}:${email}:${code}`)
    .digest('hex')
}

function hashRegistrationToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function matchesVerificationCode(expectedHash, actualHash) {
  if (typeof expectedHash !== 'string' || typeof actualHash !== 'string') {
    return false
  }
  const expected = Buffer.from(expectedHash, 'hex')
  const actual = Buffer.from(actualHash, 'hex')
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

function verificationPendingResponse(response, status = 202) {
  return response.status(status).json({
    message: 'If an unverified account exists and a new code is available, we will email it.',
  })
}

function logOtpRequestEvent(event, outcome) {
  console.info('CampusConnect OTP request.', {
    event,
    ...(outcome ? { outcome } : {}),
  })
}

function dateTime(value) {
  const timestamp = value instanceof Date ? value.getTime() : Date.parse(value)
  return Number.isFinite(timestamp) ? timestamp : null
}

function getOtpRetryAfterSeconds(challenge, now) {
  const nowTime = now.getTime()
  let retryUntil = nowTime

  if (challenge?.lastDeliveryFailedAt) {
    const retryAfter = dateTime(challenge.retryAfterAt)
    if (retryAfter !== null
      && retryAfter > nowTime
      && retryAfter - nowTime <= emailFailureBackoffMaxMs) {
      retryUntil = Math.max(retryUntil, retryAfter)
    }
  } else {
    const lastSentAt = dateTime(challenge?.lastSentAt)
    if (lastSentAt !== null && lastSentAt <= nowTime + verificationResendCooldownMs) {
      const cooldownUntil = lastSentAt + verificationResendCooldownMs
      if (cooldownUntil > nowTime) retryUntil = Math.max(retryUntil, cooldownUntil)
    }
  }

  const windowStartedAt = dateTime(challenge?.sendWindowStartedAt)
  if (Number(challenge?.sendCount) >= maxVerificationSendsPerWindow
    && windowStartedAt !== null
    && windowStartedAt <= nowTime
    && nowTime < windowStartedAt + verificationSendWindowMs) {
    retryUntil = Math.max(retryUntil, windowStartedAt + verificationSendWindowMs)
  }

  return retryUntil > nowTime
    ? Math.max(1, Math.ceil((retryUntil - nowTime) / 1000))
    : 0
}

function otpRateLimitResponse(response, retryAfterSeconds) {
  response.set('Retry-After', String(retryAfterSeconds))
  return response.status(429).json({
    error: { message: 'Please wait before requesting another verification code.' },
    retryAfterSeconds,
  })
}

async function findCurrentOtpChallenge(emailOtpModel, email) {
  return emailOtpModel.findOne({
    email,
    purpose: registrationPurpose,
  }).select('lastSentAt sendWindowStartedAt sendCount sendWindowVersion deliveryFailureCount lastDeliveryFailedAt retryAfterAt')
}

export function createAuthRouter({
  userModel = User,
  emailOtpModel = EmailOtp,
  sendVerificationCode = createVerificationMailer(),
  verifyEmailProvider = verifyEmailProviderConfiguration,
  clock = () => new Date(),
  generateCode = () => String(randomInt(100000, 1000000)),
  generateRegistrationToken = () => randomBytes(32).toString('base64url'),
} = {}) {
  const authRouter = Router()
  const requireAuthentication = authenticate(userModel)

  authRouter.post('/register', async (request, response) => {
    const body = request.body
    if (!isObject(body)) {
      return response.status(400).json({ error: { message: 'A JSON object is required.' } })
    }
    if (Object.hasOwn(body, 'role')) {
      return response.status(400).json({ error: { message: 'Role cannot be set during registration.' } })
    }

    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const email = normalizeEmail(body.email)
    const password = body.password
    const registrationToken = body.registrationToken
    if (!name || name.length > 100 || !isValidEmail(email) || !validPassword(password)
      || typeof registrationToken !== 'string' || registrationToken.length > 200) {
      return response.status(400).json({
        error: { message: 'Provide a name, valid email, password between 8 and 72 bytes, and a valid email verification token.' },
      })
    }

    const now = clock()
    const tokenHash = hashRegistrationToken(registrationToken)
    const existingUser = await userModel.exists({ email })
    if (existingUser) {
      return response.status(409).json({ error: { message: 'An account with this email already exists.' } })
    }

    const verifiedChallenge = await emailOtpModel.findOneAndUpdate({
      email,
      purpose: registrationPurpose,
      registrationTokenHash: tokenHash,
      registrationTokenExpiresAt: { $gt: now },
      verifiedAt: { $exists: true },
      consumedAt: { $exists: false },
    }, {
      $set: { consumedAt: now },
      $unset: { registrationTokenHash: 1 },
    }, { new: true })

    if (!verifiedChallenge) {
      return response.status(403).json({ error: { message: 'Verify this email before creating an account.' } })
    }

    let user
    try {
      user = await userModel.create({
        name,
        email,
        passwordHash: await bcrypt.hash(password, passwordRounds),
        emailVerified: true,
        role: 'student',
      })
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return response.status(409).json({ error: { message: 'An account with this email already exists.' } })
      }
      try {
        await emailOtpModel.updateOne({
          _id: verifiedChallenge._id,
          consumedAt: now,
        }, {
          $unset: { consumedAt: 1 },
          $set: { registrationTokenHash: tokenHash },
        })
      } catch {
        console.error('Could not restore the registration verification token after account creation failed.')
      }
      throw error
    }
    setSessionCookie(response, user)
    return response.status(201).json({ user: serializeUser(user) })
  })

  async function handleSendOtp(request, response) {
    const email = isObject(request.body) ? normalizeEmail(request.body.email) : ''
    if (!isValidEmail(email)) {
      logOtpRequestEvent('final_outcome', 'failed')
      return response.status(400).json({ error: { message: 'Provide a valid email address.' } })
    }

    const genericResponse = () => response.status(202).json({
      message: 'If this address can be registered, check the inbox for a verification code.',
      expiresInSeconds: verificationCodeLifetimeMs / 1000,
      resendAfterSeconds: verificationResendCooldownMs / 1000,
    })
    if (await userModel.exists({ email })) {
      try {
        await verifyEmailProvider()
      } catch (error) {
        logEmailDeliveryFailure(error, { sensitiveValues: [email] })
        logOtpRequestEvent('final_outcome', 'failed')
        return response.status(503).json({
          error: { message: 'Verification email could not be sent. Check email provider configuration and try again later.' },
        })
      }
      logOtpRequestEvent('final_outcome', 'skipped')
      return genericResponse()
    }

    const now = clock()
    const existingChallenge = await emailOtpModel.findOne({
      email,
      purpose: registrationPurpose,
    }).select('+otpHash +registrationTokenHash')
    const legacyChallenge = existingChallenge
      && existingChallenge.sendWindowVersion !== sendWindowVersion
    const previousWindowStart = dateTime(existingChallenge?.sendWindowStartedAt)
    const sendWindowExpired = !existingChallenge
      || legacyChallenge
      || previousWindowStart === null
      || previousWindowStart > now.getTime()
      || now.getTime() - previousWindowStart >= verificationSendWindowMs

    if (existingChallenge && !legacyChallenge) {
      const retryAfterSeconds = getOtpRetryAfterSeconds(existingChallenge, now)
      if (retryAfterSeconds > 0) {
        logOtpRequestEvent('final_outcome', 'skipped')
        return otpRateLimitResponse(response, retryAfterSeconds)
      }
    }

    const code = generateCode()
    const currentWindowStart = sendWindowExpired
      ? now
      : existingChallenge.sendWindowStartedAt
    const previousSendCount = sendWindowExpired
      ? 0
      : Number(existingChallenge.sendCount || 0)
    const sendCount = previousSendCount + 1
    const previousFailureCount = legacyChallenge
      ? 0
      : Number(existingChallenge?.deliveryFailureCount || 0)
    const update = {
      $set: {
        otpHash: hashRegistrationOtp(email, registrationPurpose, code),
        otpExpiresAt: new Date(now.getTime() + verificationCodeLifetimeMs),
        attempts: 0,
        lastSentAt: now,
        sendWindowStartedAt: currentWindowStart,
        sendCount,
        sendWindowVersion,
        cleanupAt: new Date(now.getTime() + otpCleanupDelayMs),
      },
      $unset: {
        verifiedAt: 1,
        registrationTokenHash: 1,
        registrationTokenExpiresAt: 1,
        consumedAt: 1,
        lastDeliveryFailedAt: 1,
        retryAfterAt: 1,
      },
      $setOnInsert: { email, purpose: registrationPurpose },
    }
    const filter = { email, purpose: registrationPurpose }
    if (existingChallenge) {
      Object.assign(filter, {
        _id: existingChallenge._id,
        lastSentAt: existingChallenge.lastSentAt,
      })
      for (const field of [
        'sendCount',
        'sendWindowVersion',
        'deliveryFailureCount',
        'retryAfterAt',
        'lastDeliveryFailedAt',
      ]) {
        filter[field] = existingChallenge[field] === undefined
          ? { $exists: false }
          : existingChallenge[field]
      }
    }
    let challenge
    try {
      challenge = await emailOtpModel.findOneAndUpdate(filter, update, {
        new: true,
        upsert: !existingChallenge,
        setDefaultsOnInsert: true,
      })
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const currentChallenge = await findCurrentOtpChallenge(emailOtpModel, email)
        const retryAfterSeconds = getOtpRetryAfterSeconds(currentChallenge, now) || 1
        logOtpRequestEvent('final_outcome', 'skipped')
        return otpRateLimitResponse(response, retryAfterSeconds)
      }
      throw error
    }
    if (!challenge) {
      const currentChallenge = await findCurrentOtpChallenge(emailOtpModel, email)
      const retryAfterSeconds = getOtpRetryAfterSeconds(currentChallenge, now) || 1
      logOtpRequestEvent('final_outcome', 'skipped')
      return otpRateLimitResponse(response, retryAfterSeconds)
    }

    try {
      logOtpRequestEvent('send_verification_code_reached')
      await sendVerificationCode(email, code)
    } catch (error) {
      const failureCount = Math.min(previousFailureCount + 1, 16)
      const failureBackoffMs = Math.min(
        emailFailureBackoffMaxMs,
        emailFailureBackoffBaseMs * (2 ** (failureCount - 1)),
      )
      const retryAfterAt = new Date(now.getTime() + failureBackoffMs)
      try {
        await emailOtpModel.updateOne({
          _id: challenge._id,
          lastSentAt: now,
          sendWindowVersion,
        }, {
          $set: {
            sendCount: previousSendCount,
            deliveryFailureCount: failureCount,
            lastDeliveryFailedAt: now,
            retryAfterAt,
          },
          $unset: {
            otpHash: 1,
            otpExpiresAt: 1,
            verifiedAt: 1,
            registrationTokenHash: 1,
            registrationTokenExpiresAt: 1,
            consumedAt: 1,
          },
        })
      } catch {
        console.error('Could not invalidate an OTP or apply email failure backoff.')
      }
      logEmailDeliveryFailure(error, { sensitiveValues: [email, code] })
      logOtpRequestEvent('final_outcome', 'failed')
      const retryAfterSeconds = Math.ceil(failureBackoffMs / 1000)
      response.set('Retry-After', String(retryAfterSeconds))
      return response.status(503).json({
        error: { message: 'Verification email could not be sent. Check email provider configuration and try again later.' },
        retryAfterSeconds,
      })
    }

    try {
      await emailOtpModel.updateOne({
        _id: challenge._id,
        lastSentAt: now,
        sendWindowVersion,
      }, {
        $set: { deliveryFailureCount: 0 },
        $unset: { lastDeliveryFailedAt: 1, retryAfterAt: 1 },
      })
    } catch {
      console.error('Could not reset the OTP email failure backoff after delivery.')
    }

    logOtpRequestEvent('final_outcome', 'accepted')
    return genericResponse()
  }

  authRouter.post('/send-otp', async (request, response) => {
    logOtpRequestEvent('request_started')
    try {
      return await handleSendOtp(request, response)
    } catch (error) {
      logOtpRequestEvent('final_outcome', 'failed')
      throw error
    }
  })

  authRouter.post('/verify-otp', async (request, response) => {
    const body = request.body
    const email = isObject(body) ? normalizeEmail(body.email) : ''
    const code = isObject(body) ? body.code : ''
    if (!isValidEmail(email) || typeof code !== 'string' || !/^\d{6}$/.test(code)) {
      return response.status(400).json({
        error: { message: 'Provide a valid email address and six-digit verification code.' },
      })
    }

    const now = clock()
    const challenge = await emailOtpModel.findOne({
      email,
      purpose: registrationPurpose,
    }).select('+otpHash')
    if (!challenge || !challenge.otpHash || challenge.otpExpiresAt <= now
      || challenge.attempts >= maxVerificationAttempts || challenge.verifiedAt || challenge.consumedAt) {
      return response.status(400).json({ error: { message: 'Verification code is invalid or expired.' } })
    }

    const candidateHash = hashRegistrationOtp(email, registrationPurpose, code)
    if (!matchesVerificationCode(challenge.otpHash, candidateHash)) {
      await emailOtpModel.updateOne({
        _id: challenge._id,
        otpHash: challenge.otpHash,
        otpExpiresAt: { $gt: now },
        attempts: { $lt: maxVerificationAttempts },
        verifiedAt: { $exists: false },
        consumedAt: { $exists: false },
      }, { $inc: { attempts: 1 } })
      return response.status(400).json({ error: { message: 'Verification code is invalid or expired.' } })
    }

    const registrationToken = generateRegistrationToken()
    const verifiedChallenge = await emailOtpModel.findOneAndUpdate({
      _id: challenge._id,
      otpHash: candidateHash,
      otpExpiresAt: { $gt: now },
      attempts: { $lt: maxVerificationAttempts },
      verifiedAt: { $exists: false },
      consumedAt: { $exists: false },
    }, {
      $set: {
        verifiedAt: now,
        registrationTokenHash: hashRegistrationToken(registrationToken),
        registrationTokenExpiresAt: new Date(now.getTime() + registrationTokenLifetimeMs),
        cleanupAt: new Date(now.getTime() + otpCleanupDelayMs),
      },
      $unset: { otpHash: 1 },
    }, { new: true })

    if (!verifiedChallenge) {
      return response.status(400).json({ error: { message: 'Verification code is invalid or expired.' } })
    }

    return response.json({
      message: 'Email verified successfully.',
      registrationToken,
      expiresInSeconds: registrationTokenLifetimeMs / 1000,
    })
  })

  authRouter.post('/verify-email', async (request, response) => {
    const body = request.body
    const email = isObject(body) ? normalizeEmail(body.email) : ''
    const code = isObject(body) ? body.code : ''
    if (!isValidEmail(email) || typeof code !== 'string' || !/^\d{6}$/.test(code)) {
      return response.status(400).json({
        error: { message: 'Provide a valid email address and six-digit verification code.' },
      })
    }

    const user = await userModel.findOne({ email, emailVerified: false }).select(
      '+emailVerificationCodeHash +emailVerificationExpiresAt +emailVerificationAttempts',
    )
    const now = clock()
    if (!user
      || !user.emailVerificationCodeHash
      || !user.emailVerificationExpiresAt
      || user.emailVerificationExpiresAt <= now
      || user.emailVerificationAttempts >= maxVerificationAttempts) {
      return response.status(400).json({ error: { message: 'Verification code is invalid or expired.' } })
    }

    const candidateHash = hashVerificationCode(email, code)
    if (!matchesVerificationCode(user.emailVerificationCodeHash, candidateHash)) {
      await userModel.updateOne({
        _id: user._id,
        emailVerified: false,
        emailVerificationAttempts: { $lt: maxVerificationAttempts },
      }, { $inc: { emailVerificationAttempts: 1 } })
      return response.status(400).json({ error: { message: 'Verification code is invalid or expired.' } })
    }

    const verifiedUser = await userModel.findOneAndUpdate({
      _id: user._id,
      emailVerified: false,
      emailVerificationCodeHash: candidateHash,
      emailVerificationExpiresAt: { $gt: now },
      emailVerificationAttempts: { $lt: maxVerificationAttempts },
    }, {
      $set: { emailVerified: true },
      $unset: {
        emailVerificationCodeHash: 1,
        emailVerificationExpiresAt: 1,
        emailVerificationAttempts: 1,
        emailVerificationLastSentAt: 1,
      },
    }, { new: true })

    if (!verifiedUser) {
      return response.status(400).json({ error: { message: 'Verification code is invalid or expired.' } })
    }

    setSessionCookie(response, verifiedUser)
    return response.json({ user: serializeUser(verifiedUser) })
  })

  authRouter.post('/resend-verification', async (request, response) => {
    const email = isObject(request.body) ? normalizeEmail(request.body.email) : ''
    if (!isValidEmail(email)) {
      return response.status(400).json({ error: { message: 'Provide a valid email address.' } })
    }

    const user = await userModel.findOne({ email, emailVerified: false })
      .select('+emailVerificationLastSentAt')
    if (!user) {
      return verificationPendingResponse(response)
    }

    const now = clock()
    const resendBefore = new Date(now.getTime() - verificationResendCooldownMs)
    if (user.emailVerificationLastSentAt && user.emailVerificationLastSentAt > resendBefore) {
      return verificationPendingResponse(response)
    }

    const code = generateCode()
    const updatedUser = await userModel.findOneAndUpdate({
      _id: user._id,
      emailVerified: false,
      $or: [
        { emailVerificationLastSentAt: { $exists: false } },
        { emailVerificationLastSentAt: { $lte: resendBefore } },
      ],
    }, {
      $set: {
        emailVerificationCodeHash: hashVerificationCode(email, code),
        emailVerificationExpiresAt: new Date(now.getTime() + verificationCodeLifetimeMs),
        emailVerificationAttempts: 0,
        emailVerificationLastSentAt: now,
      },
    }, { new: true })

    if (!updatedUser) {
      return verificationPendingResponse(response)
    }

    try {
      await sendVerificationCode(email, code)
    } catch (error) {
      try {
        await userModel.updateOne(
          { _id: updatedUser._id, emailVerified: false },
          { $unset: { emailVerificationLastSentAt: 1 } },
        )
      } catch {
        console.error('Could not reset the email verification resend timer.')
      }
      logEmailDeliveryFailure(error, { sensitiveValues: [email, code] })
      return response.status(503).json({
        error: { message: 'Verification email could not be sent. Check email provider configuration and retry.' },
        verificationRequired: true,
        email,
      })
    }

    return verificationPendingResponse(response)
  })

  authRouter.post('/login', async (request, response) => {
    const body = request.body
    const email = isObject(body) ? normalizeEmail(body.email) : ''
    const password = isObject(body) ? body.password : ''
    const expectedRole = isObject(body) ? body.expectedRole : undefined
    if (!isValidEmail(email) || !validPassword(password)) {
      return response.status(400).json({
        error: { message: 'Provide a valid email and a password between 8 and 72 bytes.' },
      })
    }
    if (expectedRole !== undefined && !['student', 'admin'].includes(expectedRole)) {
      return response.status(400).json({ error: { message: 'Choose a valid login type.' } })
    }

    const user = await userModel.findOne({ email }).select('+passwordHash')
    if (!user
      || !await bcrypt.compare(password, user.passwordHash)
      || (expectedRole !== undefined && user.role !== expectedRole)) {
      return response.status(401).json({ error: { message: 'Email or password is incorrect.' } })
    }
    if (user.emailVerified === false) {
      return response.status(403).json({ error: { message: 'Verify your email before signing in.' } })
    }

    setSessionCookie(response, user)
    return response.json({ user: serializeUser(user) })
  })

  const currentUser = (request, response) => response.json({ user: serializeUser(request.user) })
  authRouter.get('/me', requireAuthentication, currentUser)
  authRouter.get('/profile', requireAuthentication, currentUser)

  authRouter.patch('/profile', requireAuthentication, async (request, response) => {
    const body = request.body
    if (!isObject(body)) {
      return response.status(400).json({ error: { message: 'A JSON object is required.' } })
    }

    const fields = Object.keys(body)
    if (!fields.length || fields.some((field) => !['name', 'email'].includes(field))) {
      return response.status(400).json({ error: { message: 'Only name and email can be updated.' } })
    }

    if (Object.hasOwn(body, 'name')) {
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      if (!name || name.length > 100) {
        return response.status(400).json({ error: { message: 'Name must be between 1 and 100 characters.' } })
      }
      request.user.name = name
    }

    let verificationCode
    if (Object.hasOwn(body, 'email')) {
      const email = normalizeEmail(body.email)
      if (!isValidEmail(email)) {
        return response.status(400).json({ error: { message: 'Provide a valid email address.' } })
      }
      if (email !== request.user.email) {
        const now = clock()
        verificationCode = generateCode()
        request.user.email = email
        request.user.emailVerified = false
        request.user.emailVerificationCodeHash = hashVerificationCode(email, verificationCode)
        request.user.emailVerificationExpiresAt = new Date(now.getTime() + verificationCodeLifetimeMs)
        request.user.emailVerificationAttempts = 0
        request.user.emailVerificationLastSentAt = now
      }
    }

    try {
      await request.user.save()
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return response.status(409).json({ error: { message: 'An account with this email already exists.' } })
      }
      throw error
    }

    if (verificationCode) {
      response.clearCookie(authCookieName, authCookieOptions())
      try {
        await sendVerificationCode(request.user.email, verificationCode)
      } catch (error) {
        try {
          await userModel.updateOne(
            { _id: request.user._id, emailVerified: false },
            { $unset: { emailVerificationLastSentAt: 1 } },
          )
        } catch {
          console.error('Could not reset the email verification resend timer.')
        }
        logEmailDeliveryFailure(error, {
          sensitiveValues: [request.user.email, verificationCode],
        })
        return response.status(503).json({
          error: { message: 'Verification email could not be sent. Check email provider configuration and retry.' },
          verificationRequired: true,
          email: request.user.email,
        })
      }
      return response.json({ verificationRequired: true, email: request.user.email })
    }

    return response.json({ user: serializeUser(request.user) })
  })

  authRouter.post('/logout', (_request, response) => {
    response.clearCookie(authCookieName, authCookieOptions())
    return response.json({ message: 'Logged out.' })
  })

  return authRouter
}

const authRouter = createAuthRouter()

export { authRouter, hashVerificationCode, serializeUser }
