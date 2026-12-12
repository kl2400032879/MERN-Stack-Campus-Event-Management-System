import assert from 'node:assert/strict'
import test from 'node:test'
import { isExpiredSessionResponse } from '../src/auth/sessionErrors.js'

test('protected API 401 responses invalidate a session but login failures do not', () => {
  assert.equal(isExpiredSessionResponse({
    response: { status: 401 },
    config: { url: '/registrations' },
  }), true)
  assert.equal(isExpiredSessionResponse({
    response: { status: 401 },
    config: { url: '/auth/login' },
  }), false)
  assert.equal(isExpiredSessionResponse({
    response: { status: 401 },
    config: { url: '/auth/logout' },
  }), false)
  assert.equal(isExpiredSessionResponse({
    response: { status: 403 },
    config: { url: '/events/manage' },
  }), false)
})
