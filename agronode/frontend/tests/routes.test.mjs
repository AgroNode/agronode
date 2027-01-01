import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import React from 'react'
// Loaded before `window` is defined, so it does not start cache timers that would keep the process open.
import '@tanstack/react-query'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'

let server
let App
let Providers
let originalWindow
const storage = new Map([['agronode.language', 'en']])

before(async () => {
  originalWindow = globalThis.window
  globalThis.window = {
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  }
  server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  })
  App = (await server.ssrLoadModule('/src/app/App.tsx')).default
  Providers = (await server.ssrLoadModule('/src/app/Providers.tsx')).Providers
})

after(async () => {
  await server?.close()
  globalThis.window = originalWindow
})

function renderRoute(route) {
  return renderToString(
    React.createElement(
      Providers,
      null,
      React.createElement(MemoryRouter, { initialEntries: [route] }, React.createElement(App)),
    ),
  )
}

test('login route renders the sign-in form', () => {
  storage.delete('agronode.session')
  const html = renderRoute('/login')
  assert.match(html, /Sign in/)
  assert.match(html, /type="password"/)
})

test('admin session renders the dashboard shell', () => {
  storage.set('agronode.session', JSON.stringify({
    token: 'test-token',
    email: 'admin@example.test',
    organizationId: 1,
    role: 'admin',
    expiresAt: 123,
  }))
  const html = renderRoute('/admin')
  assert.match(html, /<nav[^>]*aria-label="Sections"/)
  assert.match(html, />Chat</)
  assert.match(html, />Management</)
  assert.match(html, />Zones</)
  storage.delete('agronode.session')
})

test('organization session renders its dashboard rather than the admin shell', () => {
  storage.set('agronode.session', JSON.stringify({
    token: 'test-token',
    email: 'user@example.test',
    organizationId: 7,
    role: 'organization',
    expiresAt: 123,
  }))
  const html = renderRoute('/org')
  assert.match(html, /<nav[^>]*aria-label="Sections"/)
  assert.match(html, /Organization 7/)
  assert.doesNotMatch(html, />Chat</)
  assert.doesNotMatch(html, />Management</)
  assert.match(html, />Zones</)
  storage.delete('agronode.session')
})
