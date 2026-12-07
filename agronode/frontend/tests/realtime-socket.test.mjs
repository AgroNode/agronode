import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { mock } from 'node:test'
import { createReconnectableSocket } from '../src/shared/realtime/socket.ts'

class FakeWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSED = 3
  static instances = []

  constructor(url) {
    this.url = url
    this.readyState = FakeWebSocket.CONNECTING
    this.sent = []
    FakeWebSocket.instances.push(this)
  }

  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }

  receive(data) {
    this.onmessage?.({ data })
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.()
  }

  send(data) {
    this.sent.push(data)
  }
}

let originalWebSocket
let originalWindow
let timers

beforeEach(() => {
  originalWebSocket = globalThis.WebSocket
  originalWindow = globalThis.window
  FakeWebSocket.instances = []
  timers = new Map()
  let nextTimer = 0
  globalThis.WebSocket = FakeWebSocket
  globalThis.window = {
    setTimeout(callback, delay) {
      const id = ++nextTimer
      timers.set(id, { callback, delay })
      return id
    },
    clearTimeout(id) {
      timers.delete(id)
    },
  }
})

afterEach(() => {
  globalThis.WebSocket = originalWebSocket
  globalThis.window = originalWindow
  mock.restoreAll()
})

test('delivers valid messages, reports status and sends only while connected', () => {
  const statuses = []
  const messages = []
  const connection = createReconnectableSocket({
    url: () => 'ws://example.test/telemetry',
    onStatusChange: (status) => statuses.push(status),
    onMessage: (message) => messages.push(message),
  })
  const socket = FakeWebSocket.instances[0]
  assert.equal(connection.send('before'), false)
  socket.open()
  socket.receive('{"deviceId":"device-1"}')
  assert.equal(connection.send('hello'), true)
  assert.deepEqual(socket.sent, ['hello'])
  assert.deepEqual(messages, [{ deviceId: 'device-1' }])
  assert.deepEqual(statuses, ['connecting', 'connected'])
  connection.disconnect()
  assert.equal(timers.size, 0)
})

test('reconnects after close and cancels retry on disconnect', () => {
  const statuses = []
  const connection = createReconnectableSocket({
    url: () => 'ws://example.test',
    onMessage: () => {},
    onStatusChange: (status) => statuses.push(status),
  })
  FakeWebSocket.instances[0].close()
  const [timerId, timer] = [...timers.entries()][0]
  assert.equal(timer.delay, 3000)
  timers.delete(timerId)
  timer.callback()
  assert.equal(FakeWebSocket.instances.length, 2)
  FakeWebSocket.instances[1].close()
  connection.disconnect()
  assert.equal(timers.size, 0)
  assert.deepEqual(statuses, ['connecting', 'disconnected', 'connecting', 'disconnected'])
})

test('disconnect closes connecting socket and suppresses callbacks', () => {
  const messages = []
  const connection = createReconnectableSocket({
    url: () => 'ws://example.test',
    onMessage: (message) => messages.push(message),
  })
  const socket = FakeWebSocket.instances[0]
  connection.disconnect()
  socket.receive('{"value":1}')
  assert.equal(socket.readyState, FakeWebSocket.CLOSED)
  assert.deepEqual(messages, [])
  assert.equal(timers.size, 0)
})

test('reports malformed messages without swallowing consumer exceptions', () => {
  const errors = []
  mock.method(console, 'warn', () => {})
  const connection = createReconnectableSocket({
    url: () => 'ws://example.test',
    onMessage: () => { throw new Error('consumer failed') },
    onError: () => errors.push('invalid'),
  })
  const socket = FakeWebSocket.instances[0]
  socket.receive('{')
  assert.deepEqual(errors, ['invalid'])
  assert.throws(() => socket.receive('{}'), /consumer failed/)
  connection.disconnect()
})
