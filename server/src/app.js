import cookieParser from 'cookie-parser'
import cors from 'cors'
import express from 'express'
import { authRouter } from './routes/auth.js'
import { eventsRouter } from './routes/events.js'
import { registrationsRouter } from './routes/registrations.js'

const clientOrigin = process.env.CLIENT_URL || process.env.CLIENT_ORIGIN
  || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173')
const writeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const productionClientOrigin = 'https://client-xi-six-84.vercel.app'
const previewOriginPattern = /^https:\/\/client-[a-z0-9-]+-pallavis-projects-376ef7bd\.vercel\.app$/i

if (!clientOrigin) {
  throw new Error('CLIENT_URL must be configured with the frontend origin in production.')
}

function isAllowedOrigin(origin) {
  return origin === clientOrigin
    || origin === productionClientOrigin
    || previewOriginPattern.test(origin)
}

const app = express()

app.use(cors({
  origin(origin, callback) {
    if (!origin || isAllowedOrigin(origin)) {
      return callback(null, true)
    }
    return callback(null, false)
  },
  credentials: true,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}))
app.use((request, response, next) => {
  if (process.env.NODE_ENV === 'production'
    && writeMethods.has(request.method)
    && (!request.get('origin') || !isAllowedOrigin(request.get('origin')))) {
    return response.status(403).json({ error: { message: 'Origin not allowed.' } })
  }
  return next()
})
app.use(express.json())
app.use(cookieParser())

const apiRouter = express.Router()

apiRouter.get('/health', (_request, response) => {
  response.json({ status: 'ok' })
})

apiRouter.use('/auth', authRouter)
apiRouter.use('/events', eventsRouter)
apiRouter.use('/registrations', registrationsRouter)

app.use('/api', apiRouter)

app.use((_request, response) => {
  response.status(404).json({ error: { message: 'Not found' } })
})

app.use((error, _request, response, _next) => {
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
    ? error.status
    : 500
  const message = status === 500 ? 'Internal server error' : error.message

  response.status(status).json({ error: { message } })
})

export default app
