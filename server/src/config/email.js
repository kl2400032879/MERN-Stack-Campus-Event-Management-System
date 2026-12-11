import nodemailer from 'nodemailer'

export function getSmtpConfig(env = process.env) {
  const host = typeof env.SMTP_HOST === 'string' ? env.SMTP_HOST.trim() : ''
  const port = Number(env.SMTP_PORT || 587)
  const secureValue = typeof env.SMTP_SECURE === 'string'
    ? env.SMTP_SECURE.trim().toLowerCase()
    : (port === 465 ? 'true' : 'false')
  const user = typeof env.SMTP_USER === 'string' ? env.SMTP_USER.trim() : ''
  const password = typeof env.SMTP_PASSWORD === 'string' ? env.SMTP_PASSWORD : ''
  const from = typeof env.SMTP_FROM === 'string' ? env.SMTP_FROM.trim() : ''

  if (!host || !Number.isInteger(port) || port < 1 || port > 65535
    || !['true', 'false'].includes(secureValue)
    || !user || !password || !from) {
    throw new Error(
      'Configure SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM.',
    )
  }

  return { host, port, secure: secureValue === 'true', user, password, from }
}

function buildTransport(config, transportFactory) {
  const transporter = transportFactory({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  })
  const smtpHostname = /^[a-z\d.-]+$/i.test(config.host)
    ? config.host
    : '[invalid-host]'
  console.info('CampusConnect SMTP transporter created.', {
    host: smtpHostname,
    port: config.port,
    secure: config.secure,
  })
  return transporter
}

function sanitizeDiagnosticText(value, sensitiveValues) {
  if (typeof value !== 'string' || !value) return undefined

  let safeText = value.replace(/[\r\n\t]+/g, ' ').slice(0, 500)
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

export function logSmtpFailure(error, {
  env = process.env,
  sensitiveValues = [],
} = {}) {
  const secrets = [
    env.SMTP_USER,
    env.SMTP_PASSWORD,
    env.SMTP_FROM,
    env.JWT_SECRET,
    ...sensitiveValues,
  ]
  const safeText = (value) => sanitizeDiagnosticText(value, secrets)
  const diagnostics = {
    name: safeText(error?.name),
    code: safeText(error?.code),
    command: safeText(error?.command),
    responseCode: Number.isInteger(error?.responseCode)
      ? error.responseCode
      : safeText(error?.responseCode),
  }

  console.error('CampusConnect verification email delivery failed.', diagnostics)
}

export function createVerificationMailer({
  env = process.env,
  transportFactory = nodemailer.createTransport,
} = {}) {
  return async function sendVerificationCode(to, code) {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
      throw new Error('Verification code must contain six digits.')
    }
    const config = getSmtpConfig(env)
    const transporter = buildTransport(config, transportFactory)
    const result = await transporter.sendMail({
      from: config.from,
      to,
      subject: 'Verify your CampusConnect email',
      text: `Your CampusConnect verification code is ${code}. It expires in 5 minutes. Never share this code with anyone. If you did not request it, you can ignore this email.`,
      html: `
        <div style="margin:0;padding:32px 16px;background:#f7f4fb;font-family:Arial,sans-serif;color:#30253d">
          <div style="max-width:520px;margin:0 auto;padding:32px;background:#ffffff;border:1px solid #ece5f4;border-radius:16px">
            <p style="margin:0 0 8px;color:#7045b5;font-size:13px;font-weight:700;letter-spacing:1px">CAMPUSCONNECT</p>
            <h1 style="margin:0 0 16px;font-size:24px">Verify your email</h1>
            <p style="margin:0 0 20px;line-height:1.6">Use this one-time code to continue creating your CampusConnect account:</p>
            <p style="margin:0 0 20px;padding:16px;border-radius:10px;background:#f7f2fd;color:#5a348b;font-size:30px;font-weight:700;letter-spacing:8px;text-align:center">${code}</p>
            <p style="margin:0 0 12px;line-height:1.6"><strong>This code expires in 5 minutes.</strong> CampusConnect will never ask you to share it.</p>
            <p style="margin:0;color:#706779;font-size:13px;line-height:1.6">If you did not request this code, you can safely ignore this email.</p>
          </div>
        </div>`,
    })
    console.info('CampusConnect SMTP sendMail resolved.', {
      messageId: result?.messageId ?? null,
      acceptedCount: Array.isArray(result?.accepted) ? result.accepted.length : 0,
    })
    const accepted = Array.isArray(result?.accepted)
      && result.accepted.some((recipient) => String(recipient).toLowerCase() === to.toLowerCase())
    if (!accepted) {
      throw new Error('SMTP did not accept the verification email recipient.')
    }
  }
}

export async function verifySmtpConnection({
  env = process.env,
  transportFactory = nodemailer.createTransport,
} = {}) {
  const config = getSmtpConfig(env)
  const transporter = buildTransport(config, transportFactory)
  await transporter.verify()
  return config.host
}
