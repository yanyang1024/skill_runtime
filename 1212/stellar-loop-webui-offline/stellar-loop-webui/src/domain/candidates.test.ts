import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Candidate } from '../types.ts'
import { applyCandidateDecision } from './candidates.ts'

function candidate(id: string): Candidate {
  return {
    id, kind: 'skill', title: id, asset: 'common-data-query', summary: `${id} 原说明`, source: '测试',
    createdAt: '刚刚', confidence: '高', status: 'pending', evidence: [], metrics: [], before: '', after: '',
  }
}

test('a decision preserves a candidate created during the wait and does not mutate inputs', () => {
  const existing = [candidate('SK-2408'), candidate('SK-2412')]
  const created = candidate('MN-000001')
  const latest = [created, ...existing]

  const result = applyCandidateDecision(latest, 'SK-2408', 'accepted', '更新后的裁决说明')

  assert.deepEqual(result.map((item) => item.id), ['MN-000001', 'SK-2408', 'SK-2412'])
  assert.equal(result[0].status, 'pending')
  assert.equal(result[1].status, 'accepted')
  assert.equal(result[1].summary, '更新后的裁决说明')
  assert.equal(result[2].status, 'pending')
  assert.equal(result[0], created)
  assert.equal(result[2], latest[2])
  assert.equal(latest[1].status, 'pending')
  assert.equal(latest[1].summary, 'SK-2408 原说明')
  assert.equal(existing[0].status, 'pending')
})

test('consecutive decisions retain earlier status changes and leave the original array immutable', () => {
  const original = [candidate('SK-2408'), candidate('SK-2412'), candidate('AG-1206')]

  const first = applyCandidateDecision(original, 'SK-2408', 'accepted')
  const second = applyCandidateDecision(first, 'SK-2412', 'dismissed')

  assert.equal(second[0].status, 'accepted')
  assert.equal(second[1].status, 'dismissed')
  assert.equal(second[2].status, 'pending')
  assert.equal(first[0].status, 'accepted')
  assert.equal(first[1].status, 'pending')
  assert.deepEqual(original.map((item) => item.status), ['pending', 'pending', 'pending'])
  assert.notEqual(first, original)
  assert.notEqual(second, first)
})
