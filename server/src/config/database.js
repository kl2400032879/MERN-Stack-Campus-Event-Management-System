import mongoose from 'mongoose'

const mongoProtocols = new Set(['mongodb:', 'mongodb+srv:'])

export function inspectMongoUri(value = process.env.MONGODB_URI) {
  let uri
  try {
    uri = new URL(value)
  } catch {
    return {
      formatValid: false,
      atlasHostname: false,
      databaseNamePresent: false,
      credentialsPresent: false,
      passwordEncodingValid: false,
    }
  }

  const scheme = value.match(/^mongodb(?:\+srv)?:\/\//i)?.[0]
  const remainder = scheme ? value.slice(scheme.length) : ''
  const authorityEnd = remainder.search(/[/?#]/)
  const authority = authorityEnd === -1 ? remainder : remainder.slice(0, authorityEnd)
  const atCount = (authority.match(/@/g) || []).length
  const userInfo = authority.slice(0, authority.lastIndexOf('@'))
  const passwordSeparator = userInfo.indexOf(':')
  const rawPassword = passwordSeparator === -1 ? '' : userInfo.slice(passwordSeparator + 1)
  const validPercentEncoding = !/%(?![A-F\d]{2})/i.test(userInfo)
  const hasUnescapedReservedCharacters = /[$:/?#[\]@]/.test(rawPassword)

  return {
    formatValid: mongoProtocols.has(uri.protocol) && Boolean(uri.hostname),
    atlasHostname: uri.hostname.toLowerCase().endsWith('.mongodb.net'),
    databaseNamePresent: uri.pathname.length > 1,
    credentialsPresent: Boolean(uri.username && uri.password),
    passwordEncodingValid: atCount === 1
      && passwordSeparator !== -1
      && validPercentEncoding
      && !hasUnescapedReservedCharacters,
  }
}

export function getMongoUri(value = process.env.MONGODB_URI) {
  if (!value) {
    throw new Error('MONGODB_URI is required to start the server.')
  }

  let uri
  try {
    uri = new URL(value)
  } catch {
    throw new Error('MONGODB_URI must be a valid MongoDB connection URI.')
  }

  if (!mongoProtocols.has(uri.protocol)) {
    throw new Error('MONGODB_URI must use the mongodb or mongodb+srv protocol.')
  }

  return value
}

function collectCauses(error, seen = new Set()) {
  if (!error || (typeof error !== 'object' && typeof error !== 'function') || seen.has(error)) {
    return []
  }

  seen.add(error)
  const causes = [error]
  for (const key of ['cause', 'reason', 'originalError', 'error']) {
    causes.push(...collectCauses(error[key], seen))
  }
  if (error.servers instanceof Map) {
    for (const server of error.servers.values()) {
      causes.push(...collectCauses(server.error, seen))
    }
  }
  return causes
}

export function classifyMongoConnectionError(error) {
  const causes = collectCauses(error)
  const codes = causes.map((cause) => cause.code).filter(Boolean)
  const names = causes.map((cause) => cause.name || '').join(' ')
  const messages = causes.map((cause) => cause.message || '').join(' ')

  if (codes.some((code) => [18, '18', 'AuthenticationFailed'].includes(code))
    || /authentication failed|bad auth|sasl authentication/i.test(messages)) {
    return 'authentication'
  }
  if (codes.some((code) => typeof code === 'string' && /^(ERR_TLS|ERR_SSL|CERT_)/i.test(code))
    || /\b(tls|ssl|certificate)\b/i.test(messages)) {
    return 'TLS'
  }
  if (codes.some((code) => ['ENOTFOUND', 'EAI_AGAIN', 'ESERVFAIL', 'ECONNREFUSED'].includes(code))) {
    return codes.includes('ECONNREFUSED') ? 'network' : 'DNS'
  }
  if (/invalid.*uri|URI.*invalid|failed to parse/i.test(messages)) {
    return 'URI format'
  }
  if (/ServerSelection|TopologyDescription/i.test(names)) {
    return 'server selection'
  }
  return 'server selection/network'
}

function troubleshootingFor(category) {
  switch (category) {
    case 'authentication':
      return 'Check the Atlas database username/password and URL-encode reserved password characters.'
    case 'TLS':
      return 'Check system time, Node.js TLS support, and any network TLS inspection or certificate configuration.'
    case 'DNS':
      return 'Check internet access and that DNS SRV/TXT lookups for the Atlas hostname are permitted.'
    case 'network':
      return 'Check that the Atlas cluster is active and the current client IP is allowed in Network Access.'
    case 'URI format':
      return 'Check the MongoDB URI scheme, Atlas hostname, and database path.'
    default:
      return 'Check the Atlas cluster status, Network Access allowlist, and outbound connectivity.'
  }
}

export async function connectDatabase() {
  const uri = getMongoUri()
  const diagnostics = inspectMongoUri(uri)
  console.info(
    'MongoDB URI preflight:',
    `format=${diagnostics.formatValid ? 'valid' : 'invalid'},`,
    `Atlas-hostname=${diagnostics.atlasHostname ? 'yes' : 'no'},`,
    `database-path=${diagnostics.databaseNamePresent ? 'present' : 'missing'},`,
    `credentials=${diagnostics.credentialsPresent ? 'present' : 'missing'},`,
    `password-encoding=${diagnostics.passwordEncodingValid ? 'valid' : 'check'}.`,
  )

  if (!diagnostics.formatValid) {
    throw new Error(`MongoDB connection failed [URI format]. ${troubleshootingFor('URI format')}`)
  }

  try {
    await mongoose.connect(uri)
  } catch (error) {
    const category = classifyMongoConnectionError(error)
    throw new Error(`MongoDB connection failed [${category}]. ${troubleshootingFor(category)}`)
  }

  console.log(uri.startsWith('mongodb+srv://')
    ? 'Connected to MongoDB Atlas.'
    : 'Connected to MongoDB.')
}
