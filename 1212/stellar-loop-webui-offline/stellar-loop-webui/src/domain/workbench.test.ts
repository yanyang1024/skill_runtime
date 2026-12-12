import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acknowledgeItem, acknowledgementFor, resolutionFor, resolveActionForCandidate, visibleWorkbenchItems, type WorkbenchItem } from './workbench.ts'

const items: WorkbenchItem[] = [
  { id: 'A-1', kind: 'action', action: 'approve', targetCandidateId: 'C-1', title: '批准上线', description: 'common-data-query', roles: ['owner', 'admin'], route: '/iterations', priority: 'high', createdAt: '今天 08:30' },
  { id: 'N-1', kind: 'notice', notice: 'placement', title: '文档已投递', description: 'Personal_Agent.md', roles: ['user', 'owner', 'admin', 'leader'], route: '/memory', createdAt: '今天 08:40' },
]

test('workbench filters actions and notices by role', () => {
  assert.deepEqual(visibleWorkbenchItems(items, 'user', 'action').map((item) => item.id), [])
  assert.deepEqual(visibleWorkbenchItems(items, 'user', 'notice').map((item) => item.id), ['N-1'])
  assert.deepEqual(visibleWorkbenchItems(items, 'owner', 'action').map((item) => item.id), ['A-1'])
})

test('acknowledgement is immutable, per-user and auditable', () => {
  const result = acknowledgeItem(items, 'N-1', 'E920031', '2026-12-12T08:45:00+08:00')
  assert.equal(items[1].acks, undefined)
  assert.deepEqual(acknowledgementFor(result[1], 'E920031'), { employeeId: 'E920031', at: '2026-12-12T08:45:00+08:00' })
  assert.equal(acknowledgementFor(result[1], 'E925085'), undefined)
  assert.equal(result[0].acks, undefined)
  assert.deepEqual(acknowledgeItem(items, 'A-1', 'E925085', '2026-12-12T08:46:00+08:00'), items)
})

test('candidate decisions resolve only linked actions immutably and per employee', () => {
  const acknowledged = acknowledgeItem(items, 'N-1', 'E925085', '2026-12-12T08:45:00+08:00')
  const result = resolveActionForCandidate(acknowledged, 'C-1', 'E925085', '2026-12-12T08:46:00+08:00')

  assert.equal(items[0].resolutions, undefined)
  assert.deepEqual(resolutionFor(result[0], 'E925085'), { employeeId: 'E925085', at: '2026-12-12T08:46:00+08:00' })
  assert.equal(resolutionFor(result[0], 'E900001'), undefined)
  assert.equal(acknowledgementFor(result[0], 'E925085'), undefined)
  assert.deepEqual(acknowledgementFor(result[1], 'E925085'), { employeeId: 'E925085', at: '2026-12-12T08:45:00+08:00' })
  assert.equal(result[1].resolutions, undefined)
  assert.deepEqual(resolveActionForCandidate(items, 'missing', 'E925085', '2026-12-12T08:47:00+08:00'), items)

  const adminResult = resolveActionForCandidate(result, 'C-1', 'E900001', '2026-12-12T08:48:00+08:00')
  assert.deepEqual(resolutionFor(adminResult[0], 'E925085'), { employeeId: 'E925085', at: '2026-12-12T08:46:00+08:00' })
  assert.deepEqual(resolutionFor(adminResult[0], 'E900001'), { employeeId: 'E900001', at: '2026-12-12T08:48:00+08:00' })
})
