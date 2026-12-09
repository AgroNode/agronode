import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import {
  clearSession,
  getSessionToken,
  loadOrganizationScope,
  loadSession,
  onSessionChange,
  saveOrganizationScope,
  saveSession,
} from '../src/features/auth/session.ts'

let originalWindow

beforeEach(() => {
  originalWindow = globalThis.window
  const values = new Map()
  const events = new EventTarget()
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
  }
})

afterEach(() => { globalThis.window = originalWindow })

test('session and organization scope are saved and cleared together', () => {
  let changes = 0
  const unsubscribe = onSessionChange(() => { changes += 1 })
  const session = {
    token: 'token',
    email: 'user@example.test',
    organizationId: 7,
    role: 'organization',
    expiresAt: 123,
  }
  saveSession(session)
  assert.deepEqual(loadSession(), session)
  assert.equal(getSessionToken(), 'token')
  assert.equal(loadOrganizationScope(), 7)
  clearSession()
  assert.equal(loadSession(), null)
  assert.equal(loadOrganizationScope(), null)
  assert.equal(getSessionToken(), '')
  assert.ok(changes >= 2)
  unsubscribe()
  const previous = changes
  saveOrganizationScope(9)
  assert.equal(changes, previous)
})

test('admin login clears a previously selected organization scope', () => {
  saveOrganizationScope(9)
  saveSession({
    token: 'token',
    email: 'admin@example.test',
    organizationId: 1,
    role: 'admin',
    expiresAt: 123,
  })
  assert.equal(loadOrganizationScope(), null)
  assert.equal(loadSession()?.role, 'admin')
})
