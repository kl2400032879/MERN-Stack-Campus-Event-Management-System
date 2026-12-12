import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import app from '../src/app.js'

async function listen(context) {
  const server = createServer(app)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  const address = server.address()
  return `http://127.0.0.1:${address.port}`
}

test('health endpoint reports API status and allows the configured client origin', async (context) => {
  const server = createServer(app)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  const address = server.address()
  const response = await fetch(`http://127.0.0.1:${address.port}/api/health`, {
    headers: { Origin: 'http://localhost:5173' },
  })

  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { status: 'ok' })
  assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173')
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true')
})

test('production and Vercel preview origins are allowed with credentialed CORS', async (context) => {
  const originalNodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  context.after(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv
  })

  const baseUrl = await listen(context)
  const allowedOrigins = [
    'https://client-xi-six-84.vercel.app',
    'https://client-9vuq48byp-pallavis-projects-376ef7bd.vercel.app',
    'https://client-feature-branch-pallavis-projects-376ef7bd.vercel.app',
  ]

  for (const origin of allowedOrigins) {
    const response = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: origin },
    })

    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), origin)
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true')
  }

  const previewResponse = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Origin: allowedOrigins[1] },
  })
  assert.equal(previewResponse.status, 200)
})

test('Vercel preview preflight allows supported methods and request headers', async (context) => {
  const baseUrl = await listen(context)
  const origin = 'https://client-9vuq48byp-pallavis-projects-376ef7bd.vercel.app'
  const response = await fetch(`${baseUrl}/api/auth/send-otp`, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,authorization',
    },
  })

  assert.equal(response.status, 204)
  assert.equal(response.headers.get('access-control-allow-origin'), origin)
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true')
  const allowedMethods = response.headers.get('access-control-allow-methods')
    .split(',')
    .map((method) => method.trim())
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.ok(allowedMethods.includes(method))
  }
  assert.equal(response.headers.get('access-control-allow-headers'), 'Content-Type,Authorization')
})

test('unrelated origins do not receive CORS permission and cannot make production writes', async (context) => {
  const originalNodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  context.after(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv
  })

  const baseUrl = await listen(context)
  const origin = 'https://unrelated.example'
  const getResponse = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: origin },
  })
  const postResponse = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Origin: origin },
  })

  assert.equal(getResponse.headers.get('access-control-allow-origin'), null)
  assert.equal(postResponse.status, 403)
  assert.equal(postResponse.headers.get('access-control-allow-origin'), null)
})

test('unknown routes return a structured not-found response', async (context) => {
  const server = createServer(app)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  const address = server.address()
  const response = await fetch(`http://127.0.0.1:${address.port}/missing`)

  assert.equal(response.status, 404)
  assert.deepEqual(await response.json(), { error: { message: 'Not found' } })
})

test('production API rejects state-changing requests without the configured origin', async (context) => {
  const originalNodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  context.after(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv
  })

  const server = createServer(app)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  const address = server.address()
  const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/logout`, {
    method: 'POST',
  })

  assert.equal(response.status, 403)
  assert.deepEqual(await response.json(), { error: { message: 'Origin not allowed.' } })
})
