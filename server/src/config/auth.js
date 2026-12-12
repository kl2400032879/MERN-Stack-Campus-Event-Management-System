import jwt from 'jsonwebtoken'

export const authCookieName = 'campusconnect_session'
export const authTokenLifetimeSeconds = 7 * 24 * 60 * 60

export function getJwtSecret(value = process.env.JWT_SECRET) {
  if (!value || Buffer.byteLength(value) < 32 || /^REPLACE_WITH_/i.test(value)) {
    throw new Error('JWT_SECRET must be a non-placeholder value of at least 32 bytes.')
  }
  return value
}

export function authCookieOptions() {
  const secure = process.env.NODE_ENV === 'production'
  const configuredSameSite = process.env.AUTH_COOKIE_SAME_SITE?.toLowerCase()
  const sameSite = configuredSameSite || (secure ? 'none' : 'lax')

  if (!['strict', 'lax', 'none'].includes(sameSite)) {
    throw new Error('AUTH_COOKIE_SAME_SITE must be Strict, Lax, or None.')
  }
  if (sameSite === 'none' && !secure) {
    throw new Error('AUTH_COOKIE_SAME_SITE=None requires production HTTPS.')
  }

  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/api',
  }
}

export function createSessionToken(user) {
  return jwt.sign(
    { sub: String(user._id), role: user.role },
    getJwtSecret(),
    { algorithm: 'HS256', expiresIn: authTokenLifetimeSeconds },
  )
}

export function verifySessionToken(token) {
  const payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] })
  if (!payload || typeof payload !== 'object' || typeof payload.sub !== 'string') {
    throw new Error('Invalid session token.')
  }
  return payload
}
