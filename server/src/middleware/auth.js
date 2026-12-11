import { authCookieName, verifySessionToken } from '../config/auth.js'
import { User } from '../models/User.js'

export function authenticate(UserModel = User) {
  return async (request, response, next) => {
    const token = request.cookies[authCookieName]
    if (!token) {
      return response.status(401).json({ error: { message: 'Authentication required.' } })
    }

    let payload
    try {
      payload = verifySessionToken(token)
    } catch {
      return response.status(401).json({ error: { message: 'Invalid or expired session.' } })
    }

    const user = await UserModel.findById(payload.sub)
    if (!user) {
      return response.status(401).json({ error: { message: 'Invalid or expired session.' } })
    }

    request.user = user
    return next()
  }
}

export function requireRole(...roles) {
  return (request, response, next) => {
    if (!request.user || !roles.includes(request.user.role)) {
      return response.status(403).json({ error: { message: 'Access denied.' } })
    }
    return next()
  }
}
