import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initialAssets } from '../data.ts'
import { visibleAssets, type AccessPrincipal } from '../domain/access.ts'
import { currentAssetVersion, validateAssetContent, type AssetDraft } from '../domain/assetContent.ts'
import { submitAssetVersion, type AssetVersionState } from '../domain/assetWorkflow.ts'
import { createInitialAssetVersionState } from '../mock/assetContent.ts'
import type { Asset } from '../types.ts'
import {
  rebaseAssetDraftState,
  saveAssetDraftState,
  transactAssetWrite,
  validateAssetDraftState,
} from './assetContentState.ts'

const admin: AccessPrincipal = { role: 'admin', employeeId: 'E900001' }
const owner: AccessPrincipal = { role: 'owner', employeeId: 'E925085' }
const user: AccessPrincipal = { role: 'user', employeeId: 'E920031' }
const leader: AccessPrincipal = { role: 'leader', employeeId: 'E800001' }

function asset(assetId: string): Asset {
  const target = initialAssets.find((item) => item.id === assetId)
  assert.ok(target, assetId)
  return target
}

function current(state: AssetVersionState, assetId: string) {
  const target = currentAssetVersion(state.versions, assetId)
  assert.ok(target, assetId)
  return target
}

function assertOnlyVisibleState(state: AssetVersionState, principal: AccessPrincipal) {
  const visibleIds = new Set(visibleAssets(initialAssets, principal).map((item) => item.id))
  assert.ok(state.versions.every((version) => visibleIds.has(version.assetId)))
  assert.ok(state.audits.every((audit) => visibleIds.has(audit.assetId)))
  assert.deepEqual(new Set(state.versions.map((version) => version.assetId)), visibleIds)
  assert.deepEqual(new Set(state.audits.map((audit) => audit.assetId)), visibleIds)
}

function adminSubmit(state: AssetVersionState, baseVersionId: string, requestId: string) {
  const targetAsset = asset('a1')
  const base = state.versions.find((version) => version.id === baseVersionId)
  assert.ok(base)
  return submitAssetVersion(state, {
    asset: targetAsset,
    principal: admin,
    content: `${base.content}\n补充第 ${requestId} 次异常恢复说明。`,
    baseVersionId,
    summary: `管理员连续写入 ${requestId}`,
    source: 'content',
    directReason: '回归验证连续写入',
    now: '2026-12-12T12:00:00.000Z',
    requestId,
  })
}

test('permission failures expose only the latest principal visible versions and audits', () => {
  const internalState = createInitialAssetVersionState(initialAssets)
  const rdBase = current(internalState, 'a1')

  for (const principal of [user, leader]) {
    const transaction = transactAssetWrite(internalState, initialAssets, principal, (latest) =>
      submitAssetVersion(latest, {
        asset: asset('a1'),
        principal,
        content: `${rdBase.content}\n越权修改。`,
        baseVersionId: rdBase.id,
        summary: '越权修改',
        source: 'content',
        now: '2026-12-12T12:00:00.000Z',
        requestId: `RQ-PERMISSION-${principal.role}`,
      }))
    assert.equal(transaction.result.ok, false)
    if (!transaction.result.ok) assert.equal(transaction.result.error, 'permission')
    assert.equal(transaction.nextState, internalState)
    assertOnlyVisibleState(transaction.result.state, principal)
  }
})

test('not-found failures reapply visibility after principal switches', () => {
  const internalState = createInitialAssetVersionState(initialAssets)

  for (const principal of [user, leader]) {
    const transaction = transactAssetWrite(internalState, initialAssets, principal, (latest) => ({
      ok: false,
      error: 'not_found',
      requestId: `RQ-NOT-FOUND-${principal.role}`,
      state: latest,
    }))
    assert.equal(transaction.result.ok, false)
    assert.equal(transaction.nextState, internalState)
    assertOnlyVisibleState(transaction.result.state, principal)
    assert.equal(transaction.result.state.versions.some((version) => version.assetId === 'a4'), false)
  }
})

test('successful writes return filtered state while retaining the full internal state', () => {
  const internalState = createInitialAssetVersionState(initialAssets)
  const base = current(internalState, 'a6')
  const targetAsset = asset('a6')
  const transaction = transactAssetWrite(internalState, initialAssets, user, (latest) =>
    submitAssetVersion(latest, {
      asset: targetAsset,
      principal: user,
      content: `${base.content}\n- 代码审阅：先列高风险问题，再给出修复建议。`,
      baseVersionId: base.id,
      summary: '补充代码审阅路由',
      source: 'content',
      now: '2026-12-12T12:00:00.000Z',
      requestId: 'RQ-USER-SUCCESS',
    }))

  assert.equal(transaction.result.ok, true)
  assert.equal(transaction.nextState.versions.length, internalState.versions.length + 1)
  assertOnlyVisibleState(transaction.result.state, user)
  assert.equal(transaction.result.state.versions.some((version) => version.id === 'AV-A1-3'), false)
  assert.equal(transaction.nextState.versions.some((version) => version.id === 'AV-A1-3'), true)
})

test('consecutive writes use latest state and failed role switches do not leak or roll it back', () => {
  const initial = createInitialAssetVersionState(initialAssets)
  const originalBase = current(initial, 'a1')
  const first = transactAssetWrite(initial, initialAssets, admin, (latest) =>
    adminSubmit(latest, originalBase.id, 'RQ-CONTINUOUS-1'))
  assert.equal(first.result.ok, true)
  if (!first.result.ok) return

  const second = transactAssetWrite(first.nextState, initialAssets, admin, (latest) =>
    adminSubmit(latest, first.result.ok ? first.result.version.id : originalBase.id, 'RQ-CONTINUOUS-2'))
  assert.equal(second.result.ok, true)
  if (!second.result.ok) return
  const secondVersionId = second.result.version.id
  assert.equal(second.result.version.parentId, first.result.version.id)
  assert.equal(second.nextState.versions.length, initial.versions.length + 2)

  const leaderFailure = transactAssetWrite(second.nextState, initialAssets, leader, (latest) =>
    submitAssetVersion(latest, {
      asset: asset('a1'),
      principal: leader,
      content: originalBase.content,
      baseVersionId: originalBase.id,
      summary: '领导越权写入',
      source: 'content',
      now: '2026-12-12T12:02:00.000Z',
      requestId: 'RQ-LEADER-AFTER-SUCCESS',
    }))
  assert.equal(leaderFailure.result.ok, false)
  assert.equal(leaderFailure.nextState, second.nextState)
  assert.equal(leaderFailure.nextState.versions.length, initial.versions.length + 2)
  assertOnlyVisibleState(leaderFailure.result.state, leader)
  assert.equal(leaderFailure.result.state.versions.some((version) => version.id === secondVersionId), true)
  assert.equal(leaderFailure.result.state.versions.some((version) => version.assetId === 'a6'), false)

  const userNotFound = transactAssetWrite(leaderFailure.nextState, initialAssets, user, (latest) => ({
    ok: false,
    error: 'not_found',
    requestId: 'RQ-USER-AFTER-LEADER',
    state: latest,
  }))
  assert.equal(userNotFound.nextState, second.nextState)
  assertOnlyVisibleState(userNotFound.result.state, user)
})

test('validating content B atomically stores content B and its validation', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const targetAsset = asset('a6')
  const base = current(state, targetAsset.id)
  const contentA = `${base.content}\n草稿 A。`
  const saved = saveAssetDraftState([], state, initialAssets, user, targetAsset.id, contentA, true, '2026-12-12T11:00:00.000Z')
  assert.ok(saved)
  const contentB = `${base.content}\n- 草稿 B：按风险等级整理审阅结论。`

  const validated = validateAssetDraftState(saved.drafts, initialAssets, user, targetAsset.id, contentB, '2026-12-12T11:01:00.000Z')
  assert.ok(validated)
  const draft = validated.drafts[0]
  assert.ok(draft)
  assert.equal(draft.content, contentB)
  assert.deepEqual(draft.validation, validateAssetContent(targetAsset, contentB))
  assert.equal(draft.validation?.contentHash, validateAssetContent(targetAsset, contentB).contentHash)
  assert.equal(draft.savedContent, contentA)
  assert.equal(draft.baseVersionId, base.id)
  assert.equal(draft.employeeId, user.employeeId)
  assert.equal(draft.assetId, targetAsset.id)
  assert.equal(draft.updatedAt, '2026-12-12T11:01:00.000Z')
  assert.equal(saved.drafts[0]?.content, contentA)
})

test('subsequent saves and validations cannot reuse validation for different content', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const targetAsset = asset('a6')
  const base = current(state, targetAsset.id)
  const contentA = `${base.content}\n草稿 A。`
  const contentB = `${base.content}\n- 草稿 B：补充风险分级。`
  const contentC = `${base.content}\n- 草稿 C：补充证据来源。`
  const saved = saveAssetDraftState([], state, initialAssets, user, targetAsset.id, contentA, true, '2026-12-12T11:00:00.000Z')
  assert.ok(saved)
  const validatedB = validateAssetDraftState(saved.drafts, initialAssets, user, targetAsset.id, contentB, '2026-12-12T11:01:00.000Z')
  assert.ok(validatedB)

  const unchanged = saveAssetDraftState(validatedB.drafts, state, initialAssets, user, targetAsset.id, contentB, false, '2026-12-12T11:02:00.000Z')
  assert.ok(unchanged)
  assert.equal(unchanged.draft.content, contentB)
  assert.equal(unchanged.draft.validation?.contentHash, validateAssetContent(targetAsset, contentB).contentHash)
  assert.equal(unchanged.draft.savedContent, contentA)

  const changed = saveAssetDraftState(unchanged.drafts, state, initialAssets, user, targetAsset.id, contentC, false, '2026-12-12T11:03:00.000Z')
  assert.ok(changed)
  assert.equal(changed.draft.content, contentC)
  assert.equal(changed.draft.validation, null)
  assert.equal(changed.draft.savedContent, contentA)
  assert.equal(changed.draft.baseVersionId, base.id)

  const validatedC = validateAssetDraftState(changed.drafts, initialAssets, user, targetAsset.id, contentC, '2026-12-12T11:04:00.000Z')
  assert.ok(validatedC)
  assert.equal(validatedC.drafts[0]?.content, contentC)
  assert.equal(validatedC.drafts[0]?.validation?.contentHash, validateAssetContent(targetAsset, contentC).contentHash)
  assert.notEqual(validatedC.drafts[0]?.validation?.contentHash, validateAssetContent(targetAsset, contentB).contentHash)
  assert.equal(validatedC.drafts[0]?.updatedAt, '2026-12-12T11:04:00.000Z')
})

test('draft helpers reject invisible assets without changing drafts', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const drafts: AssetDraft[] = []
  assert.equal(saveAssetDraftState(drafts, state, initialAssets, user, 'a1', '越权', false, '2026-12-12T11:00:00.000Z'), null)
  assert.equal(validateAssetDraftState(drafts, initialAssets, leader, 'a1', '越权', '2026-12-12T11:00:00.000Z'), null)
  assert.equal(drafts.length, 0)
})

test('rebase saves local content atomically against the latest current version and clears validation', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const targetAsset = asset('a6')
  const originalCurrent = current(state, targetAsset.id)
  const saved = saveAssetDraftState([], state, initialAssets, user, targetAsset.id, `${originalCurrent.content}\n本地草稿。`, true, '2026-12-12T11:00:00.000Z')
  assert.ok(saved)
  const validated = validateAssetDraftState(saved.drafts, initialAssets, user, targetAsset.id, saved.draft.content, '2026-12-12T11:01:00.000Z')
  assert.ok(validated)
  assert.ok(validated.validation.ok)

  const published = submitAssetVersion(state, {
    asset: targetAsset,
    principal: user,
    content: `${originalCurrent.content}\n已发布的新当前正文。`,
    baseVersionId: originalCurrent.id,
    summary: '发布个人正文以制造草稿基础差异',
    source: 'content',
    now: '2026-12-12T11:02:00.000Z',
    requestId: 'RQ-REBASE-PERSONAL',
  })
  assert.ok(published.ok)
  const localContent = `${published.version.content}\n保留这份本地正文。`
  const rebased = rebaseAssetDraftState(validated.drafts, published.state, initialAssets, user, targetAsset.id, localContent, '2026-12-12T11:03:00.000Z')

  assert.ok(rebased)
  assert.equal(rebased.draft.employeeId, user.employeeId)
  assert.equal(rebased.draft.assetId, targetAsset.id)
  assert.equal(rebased.draft.content, localContent)
  assert.equal(rebased.draft.savedContent, localContent)
  assert.equal(rebased.draft.baseVersionId, published.version.id)
  assert.equal(rebased.draft.validation, null)
  assert.equal(rebased.draft.updatedAt, '2026-12-12T11:03:00.000Z')
  assert.notEqual(rebased.drafts, validated.drafts)
  assert.equal(validated.drafts[0]?.baseVersionId, originalCurrent.id)
  assert.equal(validated.drafts[0]?.savedContent, saved.draft.content)
  assert.deepEqual(validated.drafts[0]?.validation, validated.validation)
})

test('rebase rejects invisible or read-only principals without partial writes', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const userDraft: AssetDraft = {
    employeeId: user.employeeId,
    assetId: 'a1',
    content: '普通用户不可见的 RD 草稿',
    savedContent: '普通用户不可见的 RD 草稿',
    baseVersionId: current(state, 'a1').id,
    updatedAt: '2026-12-12T11:00:00.000Z',
    validation: null,
  }
  const leaderDraft: AssetDraft = {
    ...userDraft,
    employeeId: leader.employeeId,
    content: '领导只读草稿',
    savedContent: '领导只读草稿',
  }
  const drafts = [userDraft, leaderDraft]
  const before = structuredClone(drafts)

  assert.equal(rebaseAssetDraftState(drafts, state, initialAssets, user, 'a1', '越权重基', '2026-12-12T11:04:00.000Z'), null)
  assert.equal(rebaseAssetDraftState(drafts, state, initialAssets, leader, 'a1', '只读重基', '2026-12-12T11:04:00.000Z'), null)
  assert.deepEqual(drafts, before)
  assert.equal(drafts[0], userDraft)
  assert.equal(drafts[1], leaderDraft)
})

test('rebase requires an existing draft and a current version without changing inputs', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const targetAsset = asset('a6')
  assert.equal(rebaseAssetDraftState([], state, initialAssets, user, targetAsset.id, '没有草稿', '2026-12-12T11:05:00.000Z'), null)

  const saved = saveAssetDraftState([], state, initialAssets, user, targetAsset.id, `${current(state, targetAsset.id).content}\n已有草稿。`, true, '2026-12-12T11:05:00.000Z')
  assert.ok(saved)
  const withoutCurrent: AssetVersionState = {
    ...state,
    versions: state.versions.filter((version) => version.assetId !== targetAsset.id),
  }
  const before = structuredClone(saved.drafts)
  assert.equal(rebaseAssetDraftState(saved.drafts, withoutCurrent, initialAssets, user, targetAsset.id, '没有当前版本', '2026-12-12T11:06:00.000Z'), null)
  assert.deepEqual(saved.drafts, before)
})

test('RD review rebase retains the effective current base rather than the in-review version', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const targetAsset = asset('a1')
  const effectiveCurrent = current(state, targetAsset.id)
  const saved = saveAssetDraftState([], state, initialAssets, owner, targetAsset.id, `${effectiveCurrent.content}\n待送审正文。`, true, '2026-12-12T11:07:00.000Z')
  assert.ok(saved)
  const submitted = submitAssetVersion(state, {
    asset: targetAsset,
    principal: owner,
    content: saved.draft.content,
    baseVersionId: effectiveCurrent.id,
    summary: 'RD 正文送审',
    source: 'content',
    now: '2026-12-12T11:08:00.000Z',
    requestId: 'RQ-REBASE-REVIEW',
  })
  assert.ok(submitted.ok)
  assert.equal(submitted.version.status, 'in_review')
  assert.equal(current(submitted.state, targetAsset.id).id, effectiveCurrent.id)

  const rebased = rebaseAssetDraftState(saved.drafts, submitted.state, initialAssets, owner, targetAsset.id, submitted.version.content, '2026-12-12T11:09:00.000Z')
  assert.ok(rebased)
  assert.equal(rebased.draft.baseVersionId, effectiveCurrent.id)
  assert.notEqual(rebased.draft.baseVersionId, submitted.version.id)
  assert.equal(rebased.draft.content, submitted.version.content)
  assert.equal(rebased.draft.savedContent, submitted.version.content)
})

test('concurrent-style successive rebases use each latest current state without rolling back earlier drafts', () => {
  const initial = createInitialAssetVersionState(initialAssets)
  const originalCurrent = current(initial, 'a1')
  const saved = saveAssetDraftState([], initial, initialAssets, admin, 'a1', `${originalCurrent.content}\n初始本地草稿。`, true, '2026-12-12T11:10:00.000Z')
  assert.ok(saved)

  const first = adminSubmit(initial, originalCurrent.id, 'RQ-REBASE-CONTINUOUS-1')
  assert.ok(first.ok)
  const firstContent = `${first.version.content}\n第一次写入后的本地正文。`
  const firstRebase = rebaseAssetDraftState(saved.drafts, first.state, initialAssets, admin, 'a1', firstContent, '2026-12-12T11:11:00.000Z')
  assert.ok(firstRebase)
  assert.equal(firstRebase.draft.baseVersionId, first.version.id)

  const second = adminSubmit(first.state, first.version.id, 'RQ-REBASE-CONTINUOUS-2')
  assert.ok(second.ok)
  const secondContent = `${second.version.content}\n第二次写入后的本地正文。`
  const secondRebase = rebaseAssetDraftState(firstRebase.drafts, second.state, initialAssets, admin, 'a1', secondContent, '2026-12-12T11:12:00.000Z')
  assert.ok(secondRebase)

  assert.equal(secondRebase.draft.baseVersionId, second.version.id)
  assert.equal(secondRebase.draft.content, secondContent)
  assert.equal(secondRebase.draft.savedContent, secondContent)
  assert.equal(firstRebase.draft.baseVersionId, first.version.id)
  assert.equal(firstRebase.draft.content, firstContent)
  assert.equal(saved.draft.baseVersionId, originalCurrent.id)
  assert.notEqual(secondRebase.draft.baseVersionId, firstRebase.draft.baseVersionId)
})


test('explicit draft saves append a real audit while automatic edits and denied saves do not', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const targetAsset = asset('a6')
  const base = current(state, targetAsset.id)
  const saved = saveAssetDraftState(
    [], state, initialAssets, user, targetAsset.id, `${base.content}\n显式保存草稿。`, true,
    '2026-12-12T11:20:00.000Z', 'RQ-DRAFT-SAVED',
  )
  assert.ok(saved)
  assert.equal(saved.state.versions, state.versions)
  assert.equal(saved.state.audits.length, state.audits.length + 1)
  assert.deepEqual(saved.state.audits.at(-1), {
    id: 'AUD-RQ-DRAFT-SAVED',
    assetId: targetAsset.id,
    action: 'draft',
    actorEmployeeId: user.employeeId,
    at: '2026-12-12T11:20:00.000Z',
    summary: `保存 ${targetAsset.name} 草稿`,
    requestId: 'RQ-DRAFT-SAVED',
  })

  const automatic = saveAssetDraftState(
    saved.drafts, saved.state, initialAssets, user, targetAsset.id, `${saved.draft.content}\n自动编辑。`, false,
    '2026-12-12T11:21:00.000Z', 'RQ-DRAFT-AUTO',
  )
  assert.ok(automatic)
  assert.equal(automatic.state, saved.state)
  assert.equal(automatic.state.audits.length, saved.state.audits.length)

  const denied = saveAssetDraftState(
    [], state, initialAssets, user, 'a1', '不可见资产正文', true,
    '2026-12-12T11:22:00.000Z', 'RQ-DRAFT-DENIED',
  )
  assert.equal(denied, null)
  assert.equal(state.audits.some((audit) => audit.requestId === 'RQ-DRAFT-DENIED'), false)
})

test('authorized submission failures retain versions and accumulate request-matched audits', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const targetAsset = asset('a1')
  const base = current(state, targetAsset.id)
  const first = transactAssetWrite(state, initialAssets, owner, (latest) => submitAssetVersion(latest, {
    asset: targetAsset,
    principal: owner,
    content: `${base.content}\n不应写入的过期正文。`,
    baseVersionId: 'AV-A1-2',
    summary: '过期提交',
    source: 'content',
    now: '2026-12-12T11:30:00.000Z',
    requestId: 'RQ-FAIL-STALE',
  }), {
    assetId: targetAsset.id,
    operation: 'submit',
    now: '2026-12-12T11:30:00.000Z',
    requestId: 'RQ-FAIL-STALE',
  })

  assert.equal(first.result.ok, false)
  assert.equal(first.nextState.versions, state.versions)
  assert.equal(first.nextState.audits.length, state.audits.length + 1)
  assert.equal(first.nextState.audits.at(-1)?.action, 'failure')
  assert.equal(first.nextState.audits.at(-1)?.requestId, 'RQ-FAIL-STALE')
  assert.equal(first.nextState.audits.at(-1)?.actorEmployeeId, owner.employeeId)
  assert.equal(JSON.stringify(first.nextState.audits).includes('不应写入的过期正文'), false)
  assert.equal(first.result.state.audits.at(-1)?.requestId, 'RQ-FAIL-STALE')

  const second = transactAssetWrite(first.nextState, initialAssets, owner, (latest) => submitAssetVersion(latest, {
    asset: targetAsset,
    principal: owner,
    content: '没有 frontmatter 与使用说明',
    baseVersionId: base.id,
    summary: '校验失败提交',
    source: 'content',
    now: '2026-12-12T11:31:00.000Z',
    requestId: 'RQ-FAIL-VALIDATION',
  }), {
    assetId: targetAsset.id,
    operation: 'submit',
    now: '2026-12-12T11:31:00.000Z',
    requestId: 'RQ-FAIL-VALIDATION',
  })

  assert.equal(second.result.ok, false)
  assert.equal(second.nextState.versions, first.nextState.versions)
  assert.equal(second.nextState.audits.length, first.nextState.audits.length + 1)
  assert.deepEqual(second.nextState.audits.slice(-2).map((audit) => audit.requestId), ['RQ-FAIL-STALE', 'RQ-FAIL-VALIDATION'])
  assert.equal(second.result.requestId, 'RQ-FAIL-VALIDATION')
})

test('review reason and repeated-decision failures are audited without changing the version chain', async () => {
  const { reviewAssetVersion } = await import('../domain/assetWorkflow.ts')
  const state = createInitialAssetVersionState(initialAssets)
  const targetAsset = asset('a1')
  const base = current(state, targetAsset.id)
  const submitted = submitAssetVersion(state, {
    asset: targetAsset,
    principal: owner,
    content: `${base.content}\n提交一份待审核正文。`,
    baseVersionId: base.id,
    summary: '待审核正文',
    source: 'content',
    now: '2026-12-12T11:40:00.000Z',
    requestId: 'RQ-REVIEW-AUDIT-SUBMIT',
  })
  assert.ok(submitted.ok)

  const missingReason = transactAssetWrite(submitted.state, initialAssets, admin, (latest) => reviewAssetVersion(latest, {
    principal: admin,
    versionId: submitted.ok ? submitted.version.id : '',
    decision: 'reject',
    reason: ' ',
    now: '2026-12-12T11:41:00.000Z',
    requestId: 'RQ-REVIEW-NO-REASON',
  }), {
    assetId: targetAsset.id,
    operation: 'review',
    now: '2026-12-12T11:41:00.000Z',
    requestId: 'RQ-REVIEW-NO-REASON',
  })
  assert.equal(missingReason.result.ok, false)
  assert.equal(missingReason.nextState.versions, submitted.state.versions)
  assert.equal(missingReason.nextState.audits.at(-1)?.requestId, 'RQ-REVIEW-NO-REASON')

  const rejected = reviewAssetVersion(missingReason.nextState, {
    principal: admin,
    versionId: submitted.version.id,
    decision: 'reject',
    reason: '需要补充示例',
    now: '2026-12-12T11:42:00.000Z',
    requestId: 'RQ-REVIEW-REJECT',
  })
  assert.ok(rejected.ok)
  const repeated = transactAssetWrite(rejected.state, initialAssets, admin, (latest) => reviewAssetVersion(latest, {
    principal: admin,
    versionId: submitted.version.id,
    decision: 'approve',
    reason: '',
    now: '2026-12-12T11:43:00.000Z',
    requestId: 'RQ-REVIEW-REPEATED',
  }), {
    assetId: targetAsset.id,
    operation: 'review',
    now: '2026-12-12T11:43:00.000Z',
    requestId: 'RQ-REVIEW-REPEATED',
  })
  assert.equal(repeated.result.ok, false)
  if (!repeated.result.ok) assert.equal(repeated.result.error, 'already_decided')
  assert.equal(repeated.nextState.versions, rejected.state.versions)
  assert.equal(repeated.nextState.audits.at(-1)?.action, 'failure')
  assert.equal(repeated.nextState.audits.at(-1)?.requestId, 'RQ-REVIEW-REPEATED')
})

test('denied writes neither append audits nor leak invisible versions, audits, or submitted content', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const targetAsset = asset('a1')
  const base = current(state, targetAsset.id)
  const denied = transactAssetWrite(state, initialAssets, user, (latest) => submitAssetVersion(latest, {
    asset: targetAsset,
    principal: user,
    content: `${base.content}\n越权正文不得泄露。`,
    baseVersionId: base.id,
    summary: '越权提交不得入审计',
    source: 'content',
    now: '2026-12-12T11:50:00.000Z',
    requestId: 'RQ-DENIED-NO-AUDIT',
  }), {
    assetId: targetAsset.id,
    operation: 'submit',
    now: '2026-12-12T11:50:00.000Z',
    requestId: 'RQ-DENIED-NO-AUDIT',
  })

  assert.equal(denied.result.ok, false)
  assert.equal(denied.nextState, state)
  assert.equal(denied.nextState.audits, state.audits)
  assertOnlyVisibleState(denied.result.state, user)
  assert.equal(denied.result.state.audits.some((audit) => audit.requestId === 'RQ-DENIED-NO-AUDIT'), false)
  assert.equal(JSON.stringify(denied.result.state).includes('越权正文不得泄露'), false)
  assert.equal(JSON.stringify(denied.result.state).includes('越权提交不得入审计'), false)
})
