import { Resend } from 'resend'

export function getResendConfig(env = process.env) {
  const apiKey = typeof env.RESEND_API_KEY === 'string' ? env.RESEND_API_KEY.trim() : ''
  const from = typeof env.RESEND_FROM === 'string' ? env.RESEND_FROM.trim() : ''

  if (!apiKey || !from) {
    throw new Error('Configure RESEND_API_KEY and RESEND_FROM.')
  }

  return { apiKey, from }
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
    env.RESEND_API_KEY,
    env.RESEND_FROM,
    env.JWT_SECRET,
    ...sensitiveValues,
  ]
  const safeText = (value) => sanitizeDiagnosticText(value, secrets)
  const diagnostics = {
    name: safeText(error?.name),
    code: safeText(error?.code),
    statusCode: Number.isInteger(error?.statusCode)
      ? error.statusCode
      : safeText(error?.statusCode),
  }

  console.error('CampusConnect Resend request failed.', diagnostics)
}

export function createVerificationMailer({
  env = process.env,
  resendFactory = (apiKey) => new Resend(apiKey),
} = {}) {
  let resendClient

  return async function sendVerificationCode(to, code) {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
      throw new Error('Verification code must contain six digits.')
    }
    const config = getResendConfig(env)
    const sensitiveValues = [to, code]

    console.info('CampusConnect Resend request started.')
    let result
    try {
      if (!resendClient) {
        resendClient = resendFactory(config.apiKey)
      }
      result = await resendClient.emails.send({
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
    } catch (error) {
      logEmailDeliveryFailure(error, { env, sensitiveValues })
      throw new Error('Verification email delivery failed.')
    }

    if (result?.error) {
      logEmailDeliveryFailure(result.error, { env, sensitiveValues })
      throw new Error('Verification email delivery failed.')
    }

    const messageId = result?.data?.id
    if (typeof messageId !== 'string' || !messageId.trim()) {
      logEmailDeliveryFailure(new Error('Resend response omitted a message ID.'), {
        env,
        sensitiveValues,
      })
      throw new Error('Verification email delivery failed.')
    }

    console.info('CampusConnect Resend request accepted.', {
      messageId: sanitizeDiagnosticText(messageId, [
        env.RESEND_API_KEY,
        env.RESEND_FROM,
        env.JWT_SECRET,
        ...sensitiveValues,
      ]),
    })
    return messageId
  }
}

export function verifyEmailProviderConfiguration({ env = process.env } = {}) {
  getResendConfig(env)
}
