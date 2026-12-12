import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canAccess, capabilitiesFor, navigationFor, ROLE_PROFILES } from './roles.ts'

test('role inheritance matches the product rules', () => {
  assert.equal(canAccess('user', 'personal:write'), true)
  assert.equal(canAccess('user', 'rd:write'), false)
  assert.equal(canAccess('user', 'iteration:manage'), false)
  assert.equal(canAccess('user', 'distribution:manage'), false)
  assert.equal(canAccess('owner', 'rd:write', { isOwner: true }), true)
  assert.equal(canAccess('owner', 'rd:write', { isOwner: false }), false)
  assert.equal(canAccess('admin', 'personal:write'), true)
  assert.equal(canAccess('admin', 'iteration:manage'), true)
  assert.equal(canAccess('admin', 'distribution:manage'), true)
  assert.equal(canAccess('admin', 'rd:write', { isOwner: false }), true)
  assert.equal(canAccess('leader', 'leader:dashboard'), true)
  assert.equal(canAccess('leader', 'personal:write'), false)
  assert.equal(canAccess('leader', 'iteration:manage'), false)
  assert.equal(canAccess('leader', 'rd:write', { isOwner: true }), false)
})

test('capability lists are immutable copies', () => {
  const first = capabilitiesFor('owner')
  first.push('admin:registry')
  assert.equal(capabilitiesFor('owner').includes('admin:registry'), false)
})

test('navigation is filtered by role', () => {
  assert.equal(navigationFor('user').some((item) => item.to === '/distribution'), false)
  assert.equal(navigationFor('owner').some((item) => item.to === '/distribution'), true)
  assert.equal(navigationFor('admin').some((item) => item.to === '/registry'), true)
  assert.equal(navigationFor('leader').some((item) => item.to === '/usage'), true)
  assert.equal(ROLE_PROFILES.length, 4)
})
