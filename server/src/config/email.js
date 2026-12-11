import { randomBytes } from 'node:crypto'
import { google } from 'googleapis'

const gmailVariableNames = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REFRESH_TOKEN',
  'GMAIL_USER',
]
const emailPattern = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/

function requiredValue(env, name) {
  const value = typeof env[name] === 'string' ? env[name].trim() : ''
  if (!value || /[\r\n]/.test(value)) {
    throw new Error(`Configure a valid ${name}.`)
  }
  return value
}

export function getGmailConfig(env = process.env) {
  const missing = gmailVariableNames.filter((name) => {
    const value = typeof env[name] === 'string' ? env[name].trim() : ''
    return !value || /[\r\n]/.test(value)
  })
  if (missing.length) {
    throw new Error(`Configure the email settings: ${missing.join(', ')}.`)
  }

  const config = {
    clientId: requiredValue(env, 'GOOGLE_CLIENT_ID'),
    clientSecret: requiredValue(env, 'GOOGLE_CLIENT_SECRET'),
    refreshToken: requiredValue(env, 'GOOGLE_REFRESH_TOKEN'),
    user: requiredValue(env, 'GMAIL_USER'),
  }
  if (config.user.length > 254 || !emailPattern.test(config.user)) {
    throw new Error('GMAIL_USER must be a valid email address.')
  }
  return config
}

function encodeMimeBody(value) {
  return Buffer.from(value, 'utf8')
    .toString('base64')
    .match(/.{1,76}/g)
    .join('\r\n')
}

function createRawEmail({ from, to, subject, text, html }) {
  if (!emailPattern.test(to)) {
    throw new Error('Verification recipient is invalid.')
  }

  const boundary = `campusconnect_${randomBytes(18).toString('hex')}`
  const message = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    encodeMimeBody(text),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    encodeMimeBody(html),
    `--${boundary}--`,
    '',
  ].join('\r\n')

  return Buffer.from(message, 'utf8').toString('base64url')
}

function sanitizeDiagnosticText(value, sensitiveValues) {
  if (typeof value !== 'string' || !value) return undefined

  let safeText = value.replace(/[\r\n\t]+/g, ' ').slice(0, 200)
  for (const sensitiveValue of sensitiveValues) {
    if (typeof sensitiveValue === 'string' && sensitiveValue) {
      safeText = safeText.split(sensitiveValue).join('[redacted]')
    }
  }

  return safeText
    .replace(/\b\d{6}\b/g, '[redacted]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted-email]')
    .replace(/\b(password|pass|token|otp|secret|api[-_ ]?key)\s*[:=]\s*["']?[^,\s;"']+/gi, '$1=[redacted]')
}

export function logEmailDeliveryFailure(error, {
  env = process.env,
  sensitiveValues = [],
} = {}) {
  const secrets = [
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REFRESH_TOKEN,
    env.GMAIL_USER,
    env.JWT_SECRET,
    ...sensitiveValues,
  ]
  const safeText = (value) => sanitizeDiagnosticText(value, secrets)
  const statusCode = error?.response?.status ?? error?.statusCode ?? error?.code
  const diagnostics = {
    name: safeText(error?.name),
    code: typeof error?.code === 'string' ? safeText(error.code) : undefined,
    statusCode: Number.isInteger(statusCode) ? statusCode : safeText(statusCode),
  }

  console.error('CampusConnect Gmail API delivery failed.', diagnostics)
}

export function createVerificationMailer({
  env = process.env,
  oauth2ClientFactory = (clientId, clientSecret) => (
    new google.auth.OAuth2(clientId, clientSecret)
  ),
  gmailFactory = (auth) => google.gmail({ version: 'v1', auth }),
} = {}) {
  let gmail

  return async function sendVerificationCode(to, code) {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
      throw new Error('Verification code must contain six digits.')
    }
    const config = getGmailConfig(env)
    const sensitiveValues = [to, code]

    console.info('CampusConnect Gmail API request started.')
    let result
    try {
      if (!gmail) {
        const oauth2Client = oauth2ClientFactory(config.clientId, config.clientSecret)
        oauth2Client.setCredentials({ refresh_token: config.refreshToken })
        gmail = gmailFactory(oauth2Client)
      }

      const html = `
          <div style="margin:0;padding:32px 16px;background:#f7f4fb;font-family:Arial,sans-serif;color:#30253d">
            <div style="max-width:520px;margin:0 auto;padding:32px;background:#ffffff;border:1px solid #ece5f4;border-radius:16px">
              <p style="margin:0 0 8px;color:#7045b5;font-size:13px;font-weight:700;letter-spacing:1px">CAMPUSCONNECT</p>
              <h1 style="margin:0 0 16px;font-size:24px">Verify your email</h1>
              <p style="margin:0 0 20px;line-height:1.6">Use this one-time code to continue creating your CampusConnect account:</p>
              <p style="margin:0 0 20px;padding:16px;border-radius:10px;background:#f7f2fd;color:#5a348b;font-size:30px;font-weight:700;letter-spacing:8px;text-align:center">${code}</p>
              <p style="margin:0 0 12px;line-height:1.6"><strong>This code expires in 5 minutes.</strong> CampusConnect will never ask you to share it.</p>
              <p style="margin:0;color:#706779;font-size:13px;line-height:1.6">If you did not request this code, you can safely ignore this email.</p>
            </div>
          </div>`
      const text = `Your CampusConnect verification code is ${code}. It expires in 5 minutes. Never share this code with anyone. If you did not request it, you can ignore this email.`
      const raw = createRawEmail({
        from: config.user,
        to,
        subject: 'Verify your CampusConnect email',
        text,
        html,
      })

      result = await gmail.users.messages.send({
        userId: 'me',
        requestBody: { raw },
      })
    } catch (error) {
      logEmailDeliveryFailure(error, { env, sensitiveValues })
      throw new Error('Verification email delivery failed.')
    }

    const messageId = result?.data?.id
    if (typeof messageId !== 'string' || !messageId.trim()) {
      logEmailDeliveryFailure(new Error('Gmail API response omitted a message ID.'), {
        env,
        sensitiveValues,
      })
      throw new Error('Verification email delivery failed.')
    }

    console.info('CampusConnect Gmail API request accepted.', {
      messageId: sanitizeDiagnosticText(messageId, [
        env.GOOGLE_CLIENT_ID,
        env.GOOGLE_CLIENT_SECRET,
        env.GOOGLE_REFRESH_TOKEN,
        env.GMAIL_USER,
        env.JWT_SECRET,
        ...sensitiveValues,
      ]),
    })
    return messageId
  }
}

export function verifyEmailProviderConfiguration({ env = process.env } = {}) {
  getGmailConfig(env)
}
