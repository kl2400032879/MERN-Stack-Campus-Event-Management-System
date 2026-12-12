import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createVerificationMailer,
  getGmailConfig,
  verifyEmailProviderConfiguration,
} from '../src/config/email.js'

const gmailEnv = {
  GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
  GOOGLE_REFRESH_TOKEN: 'test-google-refresh-token',
  GMAIL_USER: 'campusconnect@example.test',
  JWT_SECRET: 'test-only-jwt-secret',
}

function decodeMimePart(message, contentType) {
  const boundary = message.match(/boundary="([^"]+)"/)?.[1]
  assert.ok(boundary)
  const part = message
    .split(`--${boundary}`)
    .find((section) => section.includes(`Content-Type: ${contentType}`))
  assert.ok(part)
  const body = part.slice(part.indexOf('\r\n\r\n') + 4).trim().replace(/\s/g, '')
  return Buffer.from(body, 'base64').toString('utf8')
}

test('Gmail OAuth configuration requires all credentials and a valid mailbox', () => {
  assert.throws(
    () => getGmailConfig({}),
    /GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, GMAIL_USER/,
  )
  assert.deepEqual(getGmailConfig(gmailEnv), {
    clientId: gmailEnv.GOOGLE_CLIENT_ID,
    clientSecret: gmailEnv.GOOGLE_CLIENT_SECRET,
    refreshToken: gmailEnv.GOOGLE_REFRESH_TOKEN,
    user: gmailEnv.GMAIL_USER,
  })
  assert.throws(
    () => getGmailConfig({ ...gmailEnv, GMAIL_USER: 'invalid-mailbox' }),
    /GMAIL_USER must be a valid email address/,
  )
  assert.throws(
    () => getGmailConfig({ ...gmailEnv, GOOGLE_REFRESH_TOKEN: 'bad\r\ntoken' }),
    /GOOGLE_REFRESH_TOKEN/,
  )
  assert.equal(verifyEmailProviderConfiguration({ env: gmailEnv }), undefined)
})

test('verification email is sent through Gmail API as a base64url RFC 2822 message', async () => {
  let credentials
  let sendRequest
  let apiCreationCount = 0
  let oauthClient
  const mailer = createVerificationMailer({
    env: gmailEnv,
    oauth2ClientFactory: (clientId, clientSecret) => {
      assert.equal(clientId, gmailEnv.GOOGLE_CLIENT_ID)
      assert.equal(clientSecret, gmailEnv.GOOGLE_CLIENT_SECRET)
      oauthClient = {
        setCredentials: (value) => {
          credentials = value
        },
      }
      return oauthClient
    },
    gmailFactory: (auth) => {
      assert.equal(auth, oauthClient)
      apiCreationCount += 1
      return {
        users: {
          messages: {
            send: async (request) => {
              sendRequest = request
              return { data: { id: 'gmail-message-id' } }
            },
          },
        },
      }
    },
  })

  const messageId = await mailer('student@example.test', '482615')
  await mailer('student@example.test', '193704')

  assert.equal(apiCreationCount, 1)
  assert.deepEqual(credentials, { refresh_token: gmailEnv.GOOGLE_REFRESH_TOKEN })
  assert.equal(messageId, 'gmail-message-id')
  assert.equal(sendRequest.userId, 'me')
  assert.match(sendRequest.requestBody.raw, /^[A-Za-z0-9_-]+$/)

  const rawMessage = Buffer.from(sendRequest.requestBody.raw, 'base64url').toString('utf8')
  assert.match(rawMessage, new RegExp(`From: ${gmailEnv.GMAIL_USER}`))
  assert.match(rawMessage, /To: student@example\.test/)
  assert.match(rawMessage, /Subject: Verify your CampusConnect email/)
  assert.match(rawMessage, /MIME-Version: 1\.0/)
  assert.match(rawMessage, /Content-Type: multipart\/alternative/)
  assert.equal(
    decodeMimePart(rawMessage, 'text/plain; charset="UTF-8"'),
    'Your CampusConnect verification code is 193704. It expires in 5 minutes. Never share this code with anyone. If you did not request it, you can ignore this email.',
  )
  const html = decodeMimePart(rawMessage, 'text/html; charset="UTF-8"')
  assert.match(html, /CAMPUSCONNECT/)
  assert.match(html, /Verify your email/)
  assert.match(html, /193704/)
  assert.match(html, /5 minutes/)
})

test('Gmail API success logs omit credentials, recipient addresses, and OTPs', async (context) => {
  const originalInfo = console.info
  const logged = []
  console.info = (...values) => logged.push(values)
  context.after(() => {
    console.info = originalInfo
  })

  const mailer = createVerificationMailer({
    env: gmailEnv,
    oauth2ClientFactory: () => ({ setCredentials() {} }),
    gmailFactory: () => ({
      users: { messages: { send: async () => ({ data: { id: 'gmail-message-id' } }) } },
    }),
  })

  await mailer('student@example.test', '482615')

  const output = JSON.stringify(logged)
  assert.match(output, /CampusConnect Gmail API request started/)
  assert.match(output, /CampusConnect Gmail API request accepted/)
  for (const sensitiveValue of [
    gmailEnv.GOOGLE_CLIENT_ID,
    gmailEnv.GOOGLE_CLIENT_SECRET,
    gmailEnv.GOOGLE_REFRESH_TOKEN,
    gmailEnv.GMAIL_USER,
    'student@example.test',
    '482615',
  ]) {
    assert.equal(output.includes(sensitiveValue), false)
  }
})

test('Gmail API errors throw a sanitized error and log safe diagnostics', async (context) => {
  const originalError = console.error
  const logged = []
  console.error = (...values) => logged.push(values)
  context.after(() => {
    console.error = originalError
  })

  const mailer = createVerificationMailer({
    env: gmailEnv,
    oauth2ClientFactory: () => ({ setCredentials() {} }),
    gmailFactory: () => ({
      users: {
        messages: {
          send: async () => {
            throw Object.assign(new Error(
              `Rejected student@example.test; token=${gmailEnv.GOOGLE_REFRESH_TOKEN}; otp=482615`,
            ), {
              name: 'GoogleApiError',
              code: 'GMAIL_API_ERROR',
              response: { status: 403, data: { error: { message: 'private API details' } } },
            })
          },
        },
      },
    }),
  })

  await assert.rejects(
    mailer('student@example.test', '482615'),
    (error) => error.message === 'Verification email delivery failed.',
  )

  const output = JSON.stringify(logged)
  assert.match(output, /GoogleApiError/)
  assert.match(output, /GMAIL_API_ERROR/)
  assert.match(output, /403/)
  for (const sensitiveValue of [
    gmailEnv.GOOGLE_CLIENT_ID,
    gmailEnv.GOOGLE_CLIENT_SECRET,
    gmailEnv.GOOGLE_REFRESH_TOKEN,
    gmailEnv.GMAIL_USER,
    'student@example.test',
    '482615',
    'private API details',
  ]) {
    assert.equal(output.includes(sensitiveValue), false)
  }
})

test('missing Gmail OAuth configuration is rejected before API initialization', async () => {
  let apiCalls = 0
  const mailer = createVerificationMailer({
    env: {},
    oauth2ClientFactory: () => {
      apiCalls += 1
      return { setCredentials() {} }
    },
    gmailFactory: () => {
      apiCalls += 1
      return {}
    },
  })

  await assert.rejects(
    mailer('student@example.test', '482615'),
    /GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, GMAIL_USER/,
  )
  assert.equal(apiCalls, 0)
})

test('invalid OTP values are rejected before creating a Gmail API client', async () => {
  let apiCalls = 0
  const mailer = createVerificationMailer({
    env: gmailEnv,
    oauth2ClientFactory: () => {
      apiCalls += 1
      return { setCredentials() {} }
    },
  })

  await assert.rejects(mailer('student@example.test', 'not-an-otp'), /six digits/)
  assert.equal(apiCalls, 0)
})
