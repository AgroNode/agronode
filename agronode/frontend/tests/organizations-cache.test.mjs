import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { organizationsQueryKey } from '../src/features/organizations/queryKey.ts'

test('organization cache is isolated by session and selected scope', () => {
  const client = new QueryClient()
  const first = organizationsQueryKey('a@example.test', 'admin', 1, 1)
  const otherScope = organizationsQueryKey('a@example.test', 'admin', 1, 2)
  const otherUser = organizationsQueryKey('b@example.test', 'admin', 1, 1)
  const otherRole = organizationsQueryKey('a@example.test', 'organization', 1, 1)
  client.setQueryData(first, ['first'])
  assert.equal(client.getQueryData(otherScope), undefined)
  assert.equal(client.getQueryData(otherUser), undefined)
  assert.equal(client.getQueryData(otherRole), undefined)
  client.clear()
  assert.equal(client.getQueryData(first), undefined)
})
