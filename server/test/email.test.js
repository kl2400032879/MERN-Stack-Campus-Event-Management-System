import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createVerificationMailer,
  getResendConfig,
  verifyEmailProviderConfiguration,
} from '../src/config/email.js'

const resendEnv = {
  RESEND_API_KEY: 're_test_only_key',
  RESEND_FROM: 'CampusConnect <onboarding@resend.dev>',
}

test('Resend configuration requires an API key and sender', () => {
  assert.throws(() => getResendConfig({}), /RESEND_API_KEY and RESEND_FROM/)
  assert.throws(() => getResendConfig({ ...resendEnv, RESEND_API_KEY: ' ' }), /RESEND_API_KEY/)
  assert.deepEqual(getResendConfig(resendEnv), {
    apiKey: resendEnv.RESEND_API_KEY,
    from: resendEnv.RESEND_FROM,
  })

  assert.equal(verifyEmailProviderConfiguration({ env: resendEnv }), undefined)
})

test('verification email is sent through Resend and returns its message ID', async () => {
  let request
  let factoryKey
  const mailer = createVerificationMailer({
    env: resendEnv,
    resendFactory: (apiKey) => {
      factoryKey = apiKey
      return {
        emails: {
          send: async (value) => {
            request = value
            return { data: { id: 'resend-message-id' }, error: null }
          },
        },
      }
    },
  })

  const messageId = await mailer('student@example.test', '482615')

  assert.equal(factoryKey, resendEnv.RESEND_API_KEY)
  assert.equal(messageId, 'resend-message-id')
  assert.equal(request.from, resendEnv.RESEND_FROM)
  assert.equal(request.to, 'student@example.test')
  assert.equal(request.subject, 'Verify your CampusConnect email')
  assert.match(request.text, /482615/)
  assert.match(request.text, /5 minutes/)
  assert.match(request.text, /Never share/)
  assert.match(request.html, /CampusConnect/)
  assert.match(request.html, /5 minutes/)
  assert.match(request.html, /482615/)
})

test('successful Resend logs contain only a request event and message ID', async (context) => {
  const originalInfo = console.info
  const logged = []
  console.info = (...values) => logged.push(values)
  context.after(() => {
    console.info = originalInfo
  })

  const mailer = createVerificationMailer({
    env: resendEnv,
    resendFactory: () => ({
      emails: {
        send: async () => ({ data: { id: 'resend-message-id' }, error: null }),
      },
    }),
  })

  await mailer('student@example.test', '482615')

  assert.deepEqual(logged, [
    ['CampusConnect Resend request started.'],
    ['CampusConnect Resend request accepted.', { messageId: 'resend-message-id' }],
  ])
  const output = JSON.stringify(logged)
  for (const sensitiveValue of [
    resendEnv.RESEND_API_KEY,
    resendEnv.RESEND_FROM,
    'student@example.test',
    '482615',
  ]) {
    assert.equal(output.includes(sensitiveValue), false)
  }
})

test('Resend rejected responses throw a sanitized error and log safe diagnostics', async (context) => {
  const originalError = console.error
  const logged = []
  console.error = (...values) => logged.push(values)
  context.after(() => {
    console.error = originalError
  })

  const mailer = createVerificationMailer({
    env: resendEnv,
    resendFactory: () => ({
      emails: {
        send: async () => ({
          data: null,
          error: Object.assign(new Error(
            `Rejected recipient student@example.test; key=${resendEnv.RESEND_API_KEY}; otp=482615`,
          ), {
            name: 'validation_error',
            code: 'invalid_email',
            statusCode: 422,
          }),
        }),
      },
    }),
  })

  await assert.rejects(
    mailer('student@example.test', '482615'),
    (error) => error.message === 'Verification email delivery failed.',
  )

  const output = JSON.stringify(logged)
  assert.match(output, /validation_error/)
  assert.match(output, /invalid_email/)
  assert.match(output, /422/)
  for (const sensitiveValue of [
    resendEnv.RESEND_API_KEY,
    resendEnv.RESEND_FROM,
    'student@example.test',
    '482615',
  ]) {
    assert.equal(output.includes(sensitiveValue), false)
  }
  assert.equal(output.includes('Rejected recipient'), false)
})

test('Resend API exceptions are logged safely and rethrown as sanitized errors', async (context) => {
  const originalError = console.error
  const logged = []
  console.error = (...values) => logged.push(values)
  context.after(() => {
    console.error = originalError
  })

  const mailer = createVerificationMailer({
    env: resendEnv,
    resendFactory: () => ({
      emails: {
        send: async () => {
          throw Object.assign(new Error(
            `Connection error for student@example.test; api_key=${resendEnv.RESEND_API_KEY}; code=482615`,
          ), {
            name: 'ResendError',
            code: 'api_error',
            statusCode: 503,
          })
        },
      },
    }),
  })

  await assert.rejects(
    mailer('student@example.test', '482615'),
    (error) => error.message === 'Verification email delivery failed.',
  )

  const output = JSON.stringify(logged)
  assert.match(output, /ResendError/)
  assert.match(output, /api_error/)
  assert.match(output, /503/)
  for (const sensitiveValue of [
    resendEnv.RESEND_API_KEY,
    resendEnv.RESEND_FROM,
    'student@example.test',
    '482615',
  ]) {
    assert.equal(output.includes(sensitiveValue), false)
  }
  assert.equal(output.includes('Connection error'), false)
})

test('Resend responses without a message ID fail safely', async (context) => {
  const originalError = console.error
  const logged = []
  console.error = (...values) => logged.push(values)
  context.after(() => {
    console.error = originalError
  })

  const mailer = createVerificationMailer({
    env: resendEnv,
    resendFactory: () => ({
      emails: { send: async () => ({ data: null, error: null }) },
    }),
  })

  await assert.rejects(
    mailer('student@example.test', '482615'),
    (error) => error.message === 'Verification email delivery failed.',
  )
  assert.equal(JSON.stringify(logged).includes('student@example.test'), false)
  assert.equal(JSON.stringify(logged).includes('482615'), false)
})

test('invalid OTP values are rejected before calling Resend', async () => {
  let sendCalls = 0
  const mailer = createVerificationMailer({
    env: resendEnv,
    resendFactory: () => ({
      emails: { send: async () => { sendCalls += 1 } },
    }),
  })

  await assert.rejects(mailer('student@example.test', 'not-an-otp'), /six digits/)
  assert.equal(sendCalls, 0)
})
