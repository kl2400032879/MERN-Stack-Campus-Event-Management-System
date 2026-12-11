import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import app from '../src/app.js'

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
