import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createVerificationMailer,
  getSmtpConfig,
  logSmtpFailure,
  verifySmtpConnection,
} from '../src/config/email.js'

const smtpEnv = {
  SMTP_HOST: 'smtp.example.test',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
  SMTP_USER: 'campusconnect-test',
  SMTP_PASSWORD: 'test-only-password',
  SMTP_FROM: 'CampusConnect <no-reply@example.test>',
}

test('SMTP configuration requires complete, valid settings', () => {
  assert.throws(() => getSmtpConfig({}), /SMTP_HOST.*SMTP_PASSWORD/)
  assert.throws(() => getSmtpConfig({ ...smtpEnv, SMTP_PORT: 'not-a-port' }), /SMTP_HOST/)
  assert.deepEqual(getSmtpConfig(smtpEnv), {
    host: 'smtp.example.test',
    port: 587,
    secure: false,
    user: 'campusconnect-test',
    password: 'test-only-password',
    from: 'CampusConnect <no-reply@example.test>',
  })
})

test('verification email is sent through SMTP with the generated code', async () => {
  let transportOptions
  let message
  const mailer = createVerificationMailer({
    env: smtpEnv,
    transportFactory: (options) => {
      transportOptions = options
      return {
        sendMail: async (value) => {
          message = value
          return { accepted: [value.to] }
        },
      }
    },
  })

  await mailer('student@example.test', '482615')

  assert.equal(transportOptions.host, 'smtp.example.test')
  assert.equal(transportOptions.port, 587)
  assert.equal(transportOptions.secure, false)
  assert.equal(transportOptions.requireTLS, true)
  assert.deepEqual(transportOptions.auth, {
    user: 'campusconnect-test',
    pass: 'test-only-password',
  })
  assert.equal(message.to, 'student@example.test')
  assert.equal(message.from, smtpEnv.SMTP_FROM)
  assert.match(message.text, /482615/)
  assert.match(message.text, /5 minutes/)
  assert.match(message.text, /Never share/)
  assert.match(message.html, /CampusConnect/)
  assert.match(message.html, /5 minutes/)
  assert.match(message.html, /482615/)
})

test('successful SMTP sends log only message id and accepted recipient count', async (context) => {
  const originalInfo = console.info
  const logged = []
  console.info = (...values) => logged.push(values)
  context.after(() => {
    console.info = originalInfo
  })

  const mailer = createVerificationMailer({
    env: smtpEnv,
    transportFactory: () => ({
      sendMail: async () => ({
        messageId: '<opaque-message-id>',
        accepted: ['student@example.test'],
      }),
    }),
  })

  await mailer('student@example.test', '482615')

  assert.equal(logged.length, 2)
  assert.equal(logged[0][0], 'CampusConnect SMTP transporter created.')
  assert.deepEqual(logged[0][1], {
    host: 'smtp.example.test',
    port: 587,
    secure: false,
  })
  assert.equal(logged[1][0], 'CampusConnect SMTP sendMail resolved.')
  assert.deepEqual(logged[1][1], {
    messageId: '<opaque-message-id>',
    acceptedCount: 1,
  })
  const output = JSON.stringify(logged)
  assert.equal(output.includes('student@example.test'), false)
  assert.equal(output.includes('482615'), false)
  assert.equal(output.includes(smtpEnv.SMTP_PASSWORD), false)
})

test('transporter diagnostics expose safe settings and sendMail uses that transporter', async (context) => {
  const originalInfo = console.info
  const logged = []
  console.info = (...values) => logged.push(values)
  context.after(() => {
    console.info = originalInfo
  })

  let transportOptions
  let createdTransport
  let sendMailThis
  const mailer = createVerificationMailer({
    env: smtpEnv,
    transportFactory: (options) => {
      transportOptions = options
      createdTransport = {
        async sendMail(message) {
          sendMailThis = this
          return {
            messageId: '<opaque-message-id>',
            accepted: [message.to],
          }
        },
      }
      return createdTransport
    },
  })

  await mailer('student@example.test', '482615')

  assert.equal(transportOptions.host, 'smtp.example.test')
  assert.equal(transportOptions.port, 587)
  assert.equal(transportOptions.secure, false)
  assert.equal(transportOptions.auth.user, smtpEnv.SMTP_USER)
  assert.equal(transportOptions.auth.pass, smtpEnv.SMTP_PASSWORD)
  assert.equal(sendMailThis, createdTransport)

  const transportLog = logged.find(([message]) => message === 'CampusConnect SMTP transporter created.')
  assert.deepEqual(transportLog[1], {
    host: 'smtp.example.test',
    port: 587,
    secure: false,
  })
  const logs = JSON.stringify(logged)
  for (const sensitiveValue of [
    smtpEnv.SMTP_USER,
    smtpEnv.SMTP_PASSWORD,
    smtpEnv.SMTP_FROM,
    'student@example.test',
    '482615',
  ]) {
    assert.equal(logs.includes(sensitiveValue), false)
  }
})

test('verification email fails when SMTP does not accept the recipient', async () => {
  const mailer = createVerificationMailer({
    env: smtpEnv,
    transportFactory: () => ({
      sendMail: async () => ({ accepted: [], rejected: ['student@example.test'] }),
    }),
  })

  await assert.rejects(mailer('student@example.test', '482615'), /did not accept/)
})

test('SMTP verification uses the configured transport without exposing credentials', async () => {
  let verified = false
  const host = await verifySmtpConnection({
    env: { ...smtpEnv, SMTP_PORT: '465', SMTP_SECURE: 'true' },
    transportFactory: (options) => ({
      verify: async () => {
        assert.equal(options.secure, true)
        assert.equal(options.requireTLS, false)
        assert.equal(options.auth.pass, 'test-only-password')
        verified = true
      },
    }),
  })

  assert.equal(host, 'smtp.example.test')
  assert.equal(verified, true)
})

test('SMTP diagnostics include Nodemailer details while redacting credentials and OTP data', (context) => {
  const originalError = console.error
  const logged = []
  console.error = (...values) => logged.push(values)
  context.after(() => {
    console.error = originalError
  })

  logSmtpFailure(Object.assign(new Error('Authentication failed'), {
    name: 'Error',
    code: 'EAUTH',
    command: 'AUTH PLAIN',
    responseCode: 535,
    response: `535 Authentication failed for ${smtpEnv.SMTP_USER}; password=${smtpEnv.SMTP_PASSWORD}; otp=482615; token=private-token`,
  }), {
    env: smtpEnv,
    sensitiveValues: ['482615'],
  })

  assert.equal(logged.length, 1)
  const output = JSON.stringify(logged[0])
  assert.match(output, /EAUTH/)
  assert.match(output, /AUTH PLAIN/)
  assert.match(output, /535/)
  assert.equal(Object.hasOwn(logged[0][1], 'response'), false)
  for (const sensitiveValue of [
    smtpEnv.SMTP_USER,
    smtpEnv.SMTP_PASSWORD,
    '482615',
    'private-token',
  ]) {
    assert.equal(output.includes(sensitiveValue), false)
  }
})
