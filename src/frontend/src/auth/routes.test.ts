import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routePermission } from './routes'

test('Settings is reachable through the settings permission', () => {
  assert.equal(routePermission('/settings'), 'settings:read')
  assert.equal(routePermission('/settings/profile'), 'settings:read')
})

test('Public and mobile shell home paths carry no permission', () => {
  assert.equal(routePermission('/'), null)
  assert.equal(routePermission('/dashboard'), null)
  assert.equal(routePermission('/more'), null)
  assert.equal(routePermission('/profiles'), null)
})

test('Session paths resolve through the sessions permission', () => {
  assert.equal(routePermission('/sessions'), 'sessions:read')
  assert.equal(routePermission('/session/2026-12-05'), 'sessions:read')
  assert.equal(routePermission('/list'), 'sessions:read')
})
