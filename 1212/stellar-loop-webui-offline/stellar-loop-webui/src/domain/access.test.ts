import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Asset, Candidate, MemoryEntry } from '../types.ts'
import {
  canDecideCandidate,
  canManageDistribution,
  canManageIteration,
  canUpdateAsset,
  canWriteMemory,
  visibleAssets,
  visibleCandidates,
  visibleMemories,
  type AccessPrincipal,
} from './access.ts'

const owner: AccessPrincipal = { role: 'owner', employeeId: 'E925085' }
const admin: AccessPrincipal = { role: 'admin', employeeId: 'E900001' }
const user: AccessPrincipal = { role: 'user', employeeId: 'E920031' }
const leader: AccessPrincipal = { role: 'leader', employeeId: 'E800001' }

const rdAsset: Asset = { id: 'rd', name: 'common-data-query', kind: 'skill', description: '', version: 'v1', sha: 'a', health: 'healthy', uses: 1, errors: 0, updatedAt: '', scope: 'RD 公共资产' }
const ownerAgent: Asset = { id: 'owner-agent', name: 'personal-agent-E925085', kind: 'agent', description: '', version: 'v1', sha: 'b', health: 'draft', uses: 1, errors: 0, updatedAt: '', scope: '个人 Agent' }
const userAgent: Asset = { id: 'user-agent', name: 'personal-agent-E920031', kind: 'agent', description: '', version: 'v1', sha: 'c', health: 'draft', uses: 1, errors: 0, updatedAt: '', scope: '个人 Agent', ownerEmployeeId: 'E920031' }
const assets = [rdAsset, ownerAgent, userAgent]

const ownerSkillCandidate: Candidate = { id: 'SK-1', kind: 'skill', title: '', asset: rdAsset.name, summary: '', source: '', createdAt: '', confidence: '高', status: 'pending', evidence: [], metrics: [], before: '', after: '' }
const ownerMemoryCandidate: Candidate = { ...ownerSkillCandidate, id: 'ME-1', kind: 'memory', asset: '我的长期记忆' }
const userMemoryCandidate: Candidate = { ...ownerMemoryCandidate, id: 'ME-2', ownerEmployeeId: 'E920031' }
const candidates = [ownerSkillCandidate, ownerMemoryCandidate, userMemoryCandidate]

const ownerMemory: MemoryEntry = { id: 'm-owner', text: '', kind: '偏好', scope: '全部 Agent', source: '', active: true, updatedAt: '' }
const userMemory: MemoryEntry = { ...ownerMemory, id: 'm-user', ownerEmployeeId: 'E920031' }
const adminMemory: MemoryEntry = { ...ownerMemory, id: 'm-admin', ownerEmployeeId: 'E900001' }
const memories = [ownerMemory, userMemory, adminMemory]

test('asset visibility follows the four-role matrix and default owner', () => {
  assert.deepEqual(visibleAssets(assets, admin).map((item) => item.id), ['rd', 'owner-agent', 'user-agent'])
  assert.deepEqual(visibleAssets(assets, owner).map((item) => item.id), ['rd', 'owner-agent'])
  assert.deepEqual(visibleAssets(assets, user).map((item) => item.id), ['user-agent'])
  assert.deepEqual(visibleAssets(assets, leader).map((item) => item.id), ['rd'])
})

test('candidate visibility hides governance and other personal candidates', () => {
  assert.deepEqual(visibleCandidates(candidates, admin).map((item) => item.id), ['SK-1', 'ME-1', 'ME-2'])
  assert.deepEqual(visibleCandidates(candidates, owner).map((item) => item.id), ['SK-1', 'ME-1'])
  assert.deepEqual(visibleCandidates(candidates, user).map((item) => item.id), ['ME-2'])
  assert.deepEqual(visibleCandidates(candidates, leader), [])
})

test('memory visibility is per employee except admin and hidden from leader', () => {
  assert.deepEqual(visibleMemories(memories, admin).map((item) => item.id), ['m-owner', 'm-user', 'm-admin'])
  assert.deepEqual(visibleMemories(memories, owner).map((item) => item.id), ['m-owner'])
  assert.deepEqual(visibleMemories(memories, user).map((item) => item.id), ['m-user'])
  assert.deepEqual(visibleMemories(memories, leader), [])
})

test('asset writes enforce object ownership and leader read-only access', () => {
  assert.equal(canUpdateAsset(admin, userAgent), true)
  assert.equal(canUpdateAsset(owner, rdAsset), true)
  assert.equal(canUpdateAsset(owner, userAgent), false)
  assert.equal(canUpdateAsset(user, userAgent), true)
  assert.equal(canUpdateAsset(user, rdAsset), false)
  assert.equal(canUpdateAsset(user, ownerAgent), false)
  assert.equal(canUpdateAsset(leader, rdAsset), false)
})

test('candidate decisions and iterations use the same object boundaries', () => {
  assert.equal(canDecideCandidate(admin, userMemoryCandidate), true)
  assert.equal(canDecideCandidate(owner, ownerSkillCandidate), true)
  assert.equal(canDecideCandidate(owner, userMemoryCandidate), false)
  assert.equal(canDecideCandidate(user, userMemoryCandidate), true)
  assert.equal(canDecideCandidate(user, ownerMemoryCandidate), false)
  assert.equal(canDecideCandidate(leader, ownerMemoryCandidate), false)
  assert.equal(canManageIteration(owner, rdAsset), true)
  assert.equal(canManageIteration(owner, userAgent), false)
  assert.equal(canManageIteration(admin, userAgent), true)
  assert.equal(canManageIteration(user, userAgent), false)
  assert.equal(canManageIteration(leader, rdAsset), false)
})

test('personal memory writes and distribution remain role and owner scoped', () => {
  assert.equal(canWriteMemory(owner, ownerMemory), true)
  assert.equal(canWriteMemory(user, userMemory), true)
  assert.equal(canWriteMemory(user, ownerMemory), false)
  assert.equal(canWriteMemory(admin, adminMemory), true)
  assert.equal(canWriteMemory(admin, ownerMemory), false)
  assert.equal(canWriteMemory(leader, { ...ownerMemory, ownerEmployeeId: leader.employeeId }), false)
  assert.equal(canManageDistribution(owner), true)
  assert.equal(canManageDistribution(admin), true)
  assert.equal(canManageDistribution(user), false)
  assert.equal(canManageDistribution(leader), false)
})
