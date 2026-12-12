import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Asset } from '../types.ts'
import type { AssetVersion } from './assetContent.ts'
import {
  reviewAssetVersion,
  submitAssetVersion,
  type AssetVersionState,
  type SubmitAssetVersionInput,
} from './assetWorkflow.ts'

const personalSkill: Asset = {
  id: 'ASSET-PERSONAL',
  name: 'personal-risk-query',
  kind: 'skill',
  description: '个人风险查询',
  version: 'v1.2.1',
  sha: '11111111',
  health: 'healthy',
  uses: 3,
  errors: 0,
  updatedAt: '2026-12-11',
  scope: '个人资产',
  ownerEmployeeId: 'E920031',
}

const rdSkill: Asset = {
  id: 'ASSET-RD',
  name: 'common-data-query',
  kind: 'skill',
  description: '公共数据查询',
  version: 'v2.4.1',
  sha: '22222222',
  health: 'healthy',
  uses: 20,
  errors: 1,
  updatedAt: '2026-12-11',
  scope: 'RD 公共资产',
  ownerEmployeeId: 'E925085',
}

const validPersonalContent = '---\ndescription: 个人风险查询\n---\n## 使用说明\n按风险等级查询并说明结果。'
const validRdContent = '---\ndescription: 公共数据查询\n---\n## 使用说明\n空参数时返回明确提示。'

function version(
  id: string,
  assetId: string,
  status: AssetVersion['status'],
  revision: number,
  semanticVersion: string,
  parentId: string | null,
): AssetVersion {
  return {
    id,
    assetId,
    version: semanticVersion,
    sha: revision === 1 ? '00000001' : '00000002',
    parentId,
    revision,
    content: `---\ndescription: 历史版本 ${revision}\n---\n## 使用说明\n历史正文 ${revision}。`,
    summary: revision === 1 ? '初始版本' : '稳定版本',
    authorEmployeeId: assetId === personalSkill.id ? 'E920031' : 'E925085',
    createdAt: `2026-12-0${revision}T09:00:00+08:00`,
    status,
    source: 'initial',
    requestId: `RQ-INITIAL-${revision}`,
  }
}

function createState(): AssetVersionState {
  return {
    versions: [
      version('AV-USER-HISTORY', personalSkill.id, 'superseded', 1, 'v1.2.0', null),
      version('AV-USER-CURRENT', personalSkill.id, 'current', 2, 'v1.2.1', 'AV-USER-HISTORY'),
      version('AV-RD-HISTORY', rdSkill.id, 'superseded', 1, 'v2.4.0', null),
      version('AV-RD-CURRENT', rdSkill.id, 'current', 2, 'v2.4.1', 'AV-RD-HISTORY'),
    ],
    audits: [],
  }
}

const personalSubmitInput: SubmitAssetVersionInput = {
  asset: personalSkill,
  principal: { role: 'user', employeeId: 'E920031' },
  content: validPersonalContent,
  baseVersionId: 'AV-USER-CURRENT',
  summary: '补充风险分级规则',
  source: 'content',
  now: '2026-12-12T12:00:00+08:00',
  requestId: 'RQ-PERSONAL-1',
}

const rdSubmitInput: SubmitAssetVersionInput = {
  asset: rdSkill,
  principal: { role: 'owner', employeeId: 'E925085' },
  content: validRdContent,
  baseVersionId: 'AV-RD-CURRENT',
  summary: '补充空参数处理',
  source: 'content',
  now: '2026-12-12T12:01:00+08:00',
  requestId: 'RQ-RD-1',
}

test('personal publishing creates the only current version without mutating input state', () => {
  const state = createState()
  const snapshot = structuredClone(state)
  const untouchedRdCurrent = state.versions.find((item) => item.id === 'AV-RD-CURRENT')

  const result = submitAssetVersion(state, personalSubmitInput)

  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.version.status, 'current')
    assert.equal(result.version.version, 'v1.2.2')
    assert.equal(result.version.revision, 3)
    assert.equal(result.version.parentId, 'AV-USER-CURRENT')
    assert.equal(result.version.source, 'content')
    assert.equal(result.requestId, 'RQ-PERSONAL-1')
    assert.equal(result.state.versions.filter((item) => item.assetId === personalSkill.id && item.status === 'current').length, 1)
    assert.equal(result.state.versions.find((item) => item.id === 'AV-USER-CURRENT')?.status, 'superseded')
    assert.equal(result.state.versions.find((item) => item.id === 'AV-USER-HISTORY'), state.versions[0])
    assert.equal(result.state.versions.find((item) => item.id === 'AV-RD-CURRENT'), untouchedRdCurrent)
    assert.equal(result.state.audits[0]?.action, 'submit')
  }
  assert.deepEqual(state, snapshot)
})

test('RD owner submission creates an in-review version and preserves the current version', () => {
  const state = createState()
  const snapshot = structuredClone(state)

  const result = submitAssetVersion(state, rdSubmitInput)

  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.version.status, 'in_review')
    assert.equal(result.version.version, 'v2.4.2')
    assert.equal(result.version.revision, 3)
    assert.equal(result.version.parentId, 'AV-RD-CURRENT')
    assert.equal(result.state.versions.find((item) => item.id === 'AV-RD-CURRENT')?.status, 'current')
    assert.equal(result.state.versions.filter((item) => item.assetId === rdSkill.id && item.status === 'current').length, 1)
  }
  assert.deepEqual(state, snapshot)
})

test('submission rejects users writing others assets and read-only leaders', () => {
  const state = createState()
  const inputs = [
    { ...personalSubmitInput, principal: { role: 'user', employeeId: 'E999999' } },
    { ...personalSubmitInput, principal: { role: 'leader', employeeId: 'E800001' } },
    { ...rdSubmitInput, principal: { role: 'user', employeeId: 'E925085' } },
  ] satisfies SubmitAssetVersionInput[]

  for (const input of inputs) {
    const result = submitAssetVersion(state, input)
    assert.deepEqual(result, {
      ok: false,
      error: 'permission',
      requestId: input.requestId,
      state,
    })
  }
})

test('submission rejects a stale base version and returns the identical state', () => {
  const state = createState()
  const result = submitAssetVersion(state, {
    ...rdSubmitInput,
    baseVersionId: 'AV-RD-HISTORY',
    requestId: 'RQ-RD-STALE',
  })

  assert.deepEqual(result, {
    ok: false,
    error: 'conflict',
    requestId: 'RQ-RD-STALE',
    state,
  })
  assert.equal(result.state, state)
})

test('submission reports not-found when the asset has no current version', () => {
  const state = createState()
  state.versions = state.versions.filter((item) => item.assetId !== rdSkill.id)

  const result = submitAssetVersion(state, rdSubmitInput)

  assert.deepEqual(result, {
    ok: false,
    error: 'not_found',
    requestId: 'RQ-RD-1',
    state,
  })
})

test('admin direct writes require a non-blank reason', () => {
  const state = createState()
  const result = submitAssetVersion(state, {
    ...rdSubmitInput,
    principal: { role: 'admin', employeeId: 'E900001' },
    directReason: '  ',
    requestId: 'RQ-ADMIN-NO-REASON',
  })

  assert.deepEqual(result, {
    ok: false,
    error: 'reason_required',
    requestId: 'RQ-ADMIN-NO-REASON',
    state,
  })
})

test('admin direct writes publish immediately and retain the reason in the audit', () => {
  const state = createState()
  const snapshot = structuredClone(state)

  const result = submitAssetVersion(state, {
    ...rdSubmitInput,
    principal: { role: 'admin', employeeId: 'E900001' },
    directReason: '紧急修复空参数说明',
    requestId: 'RQ-ADMIN-1',
  })

  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.version.status, 'current')
    assert.equal(result.version.source, 'admin_direct')
    assert.equal(result.state.versions.find((item) => item.id === 'AV-RD-CURRENT')?.status, 'superseded')
    assert.equal(result.state.audits[0]?.action, 'direct')
    assert.match(result.state.audits[0]?.summary ?? '', /紧急修复空参数说明/)
  }
  assert.deepEqual(state, snapshot)
})

test('submission rejects invalid content without changing state', () => {
  const state = createState()
  const result = submitAssetVersion(state, {
    ...personalSubmitInput,
    content: '没有 frontmatter 或使用说明',
    requestId: 'RQ-PERSONAL-INVALID',
  })

  assert.deepEqual(result, {
    ok: false,
    error: 'validation',
    requestId: 'RQ-PERSONAL-INVALID',
    state,
  })
})


test('admin approves once and rejects invalid repeat decisions', () => {
  const submitted = submitAssetVersion(createState(), rdSubmitInput)
  assert.equal(submitted.ok, true)
  if (!submitted.ok) return
  const snapshot = structuredClone(submitted.state)

  const approved = reviewAssetVersion(submitted.state, {
    principal: { role: 'admin', employeeId: 'E900001' },
    versionId: submitted.version.id,
    decision: 'approve',
    reason: '复验通过',
    now: '2026-12-12T12:10:00+08:00',
    requestId: 'RQ-APPROVE-1',
  })

  assert.equal(approved.ok, true)
  if (approved.ok) {
    assert.equal(approved.version.status, 'current')
    assert.equal(approved.version.source, 'review')
    assert.deepEqual(approved.version.review, {
      by: 'E900001',
      at: '2026-12-12T12:10:00+08:00',
      reason: '复验通过',
    })
    assert.equal(approved.state.versions.find((item) => item.id === 'AV-RD-CURRENT')?.status, 'superseded')
    assert.equal(approved.state.versions.filter((item) => item.assetId === rdSkill.id && item.status === 'current').length, 1)
    assert.equal(approved.state.audits.at(-1)?.action, 'approve')
  }
  assert.deepEqual(submitted.state, snapshot)

  const repeatedState = approved.ok ? approved.state : submitted.state
  const repeated = reviewAssetVersion(repeatedState, {
    principal: { role: 'admin', employeeId: 'E900001' },
    versionId: submitted.version.id,
    decision: 'reject',
    reason: '重复处理',
    now: '2026-12-12T12:11:00+08:00',
    requestId: 'RQ-REJECT-REPEAT',
  })
  assert.deepEqual(repeated, {
    ok: false,
    error: 'already_decided',
    requestId: 'RQ-REJECT-REPEAT',
    state: repeatedState,
  })
})

test('rejecting a review requires a non-blank reason', () => {
  const submitted = submitAssetVersion(createState(), rdSubmitInput)
  assert.equal(submitted.ok, true)
  if (!submitted.ok) return

  const rejected = reviewAssetVersion(submitted.state, {
    principal: { role: 'admin', employeeId: 'E900001' },
    versionId: submitted.version.id,
    decision: 'reject',
    reason: ' ',
    now: '2026-12-12T12:12:00+08:00',
    requestId: 'RQ-REJECT-NO-REASON',
  })

  assert.deepEqual(rejected, {
    ok: false,
    error: 'reason_required',
    requestId: 'RQ-REJECT-NO-REASON',
    state: submitted.state,
  })
})

test('rejection marks only the review version rejected and preserves current', () => {
  const submitted = submitAssetVersion(createState(), rdSubmitInput)
  assert.equal(submitted.ok, true)
  if (!submitted.ok) return
  const current = submitted.state.versions.find((item) => item.id === 'AV-RD-CURRENT')
  const snapshot = structuredClone(submitted.state)

  const rejected = reviewAssetVersion(submitted.state, {
    principal: { role: 'admin', employeeId: 'E900001' },
    versionId: submitted.version.id,
    decision: 'reject',
    reason: '空参数行为仍需补充测试',
    now: '2026-12-12T12:13:00+08:00',
    requestId: 'RQ-REJECT-1',
  })

  assert.equal(rejected.ok, true)
  if (rejected.ok) {
    assert.equal(rejected.version.status, 'rejected')
    assert.equal(rejected.version.review?.reason, '空参数行为仍需补充测试')
    assert.equal(rejected.state.versions.find((item) => item.id === 'AV-RD-CURRENT'), current)
    assert.equal(rejected.state.audits.at(-1)?.action, 'reject')
  }
  assert.deepEqual(submitted.state, snapshot)
})

test('review rejects non-admin principals', () => {
  const submitted = submitAssetVersion(createState(), rdSubmitInput)
  assert.equal(submitted.ok, true)
  if (!submitted.ok) return

  const result = reviewAssetVersion(submitted.state, {
    principal: { role: 'owner', employeeId: 'E925085' },
    versionId: submitted.version.id,
    decision: 'approve',
    reason: '越权批准',
    now: '2026-12-12T12:14:00+08:00',
    requestId: 'RQ-REVIEW-PERMISSION',
  })

  assert.deepEqual(result, {
    ok: false,
    error: 'permission',
    requestId: 'RQ-REVIEW-PERMISSION',
    state: submitted.state,
  })
})

test('approval rejects a review whose parent is no longer current', () => {
  const submitted = submitAssetVersion(createState(), rdSubmitInput)
  assert.equal(submitted.ok, true)
  if (!submitted.ok) return
  const direct = submitAssetVersion(submitted.state, {
    ...rdSubmitInput,
    principal: { role: 'admin', employeeId: 'E900001' },
    directReason: '先发布紧急修复',
    summary: '紧急修复',
    requestId: 'RQ-ADMIN-BEFORE-APPROVE',
  })
  assert.equal(direct.ok, true)
  if (!direct.ok) return

  const result = reviewAssetVersion(direct.state, {
    principal: { role: 'admin', employeeId: 'E900001' },
    versionId: submitted.version.id,
    decision: 'approve',
    reason: '过期批准',
    now: '2026-12-12T12:15:00+08:00',
    requestId: 'RQ-APPROVE-CONFLICT',
  })

  assert.deepEqual(result, {
    ok: false,
    error: 'conflict',
    requestId: 'RQ-APPROVE-CONFLICT',
    state: direct.state,
  })
})

test('RD restore creates a new in-review version without modifying history', () => {
  const submitted = submitAssetVersion(createState(), rdSubmitInput)
  assert.equal(submitted.ok, true)
  if (!submitted.ok) return
  const source = submitted.state.versions.find((item) => item.id === 'AV-RD-HISTORY')
  assert.ok(source)
  const snapshot = structuredClone(submitted.state)

  const restored = submitAssetVersion(submitted.state, {
    ...rdSubmitInput,
    content: source.content,
    source: 'restore',
    restoreSourceVersionId: source.id,
    summary: '回退到稳定查询说明',
    requestId: 'RQ-RESTORE-1',
  })

  assert.equal(restored.ok, true)
  if (restored.ok) {
    assert.notEqual(restored.version.id, source.id)
    assert.equal(restored.version.status, 'in_review')
    assert.equal(restored.version.source, 'restore')
    assert.equal(restored.version.restoreSourceVersionId, source.id)
    assert.equal(restored.version.revision, 4)
    assert.equal(restored.state.versions.find((item) => item.id === source.id), source)
    assert.equal(restored.state.audits.at(-1)?.action, 'restore')
  }
  assert.deepEqual(submitted.state, snapshot)
})

test('restore rejects content that differs from its source version', () => {
  const state = createState()
  const result = submitAssetVersion(state, {
    ...rdSubmitInput,
    source: 'restore',
    restoreSourceVersionId: 'AV-RD-HISTORY',
    requestId: 'RQ-RESTORE-MISMATCH',
  })

  assert.deepEqual(result, {
    ok: false,
    error: 'validation',
    requestId: 'RQ-RESTORE-MISMATCH',
    state,
  })
})

test('restore rejects a source version belonging to another asset', () => {
  const state = createState()
  const source = state.versions.find((item) => item.id === 'AV-USER-HISTORY')
  assert.ok(source)

  const result = submitAssetVersion(state, {
    ...rdSubmitInput,
    content: source.content,
    source: 'restore',
    restoreSourceVersionId: source.id,
    requestId: 'RQ-RESTORE-WRONG-ASSET',
  })

  assert.deepEqual(result, {
    ok: false,
    error: 'not_found',
    requestId: 'RQ-RESTORE-WRONG-ASSET',
    state,
  })
})


test('identical RD content cannot create duplicate in-review versions for the same current parent', () => {
  const state = createState()
  const first = submitAssetVersion(state, rdSubmitInput)
  assert.equal(first.ok, true)
  if (!first.ok) return
  assert.equal(first.version.status, 'in_review')
  assert.equal(first.version.parentId, 'AV-RD-CURRENT')
  const versionCount = first.state.versions.length

  const duplicate = submitAssetVersion(first.state, {
    ...rdSubmitInput,
    requestId: 'RQ-RD-DUPLICATE',
  })

  assert.deepEqual(duplicate, {
    ok: false,
    error: 'conflict',
    requestId: 'RQ-RD-DUPLICATE',
    state: first.state,
  })
  assert.equal(duplicate.state, first.state)
  assert.equal(duplicate.state.versions.length, versionCount)
  assert.equal(state.versions.length, 4)
})

test('rejected RD review does not block resubmitting the same content', () => {
  const first = submitAssetVersion(createState(), rdSubmitInput)
  assert.equal(first.ok, true)
  if (!first.ok) return
  const rejected = reviewAssetVersion(first.state, {
    principal: { role: 'admin', employeeId: 'E900001' },
    versionId: first.version.id,
    decision: 'reject',
    reason: '需要重新组织说明',
    now: '2026-12-12T12:20:00+08:00',
    requestId: 'RQ-RD-REJECT-FOR-RESUBMIT',
  })
  assert.equal(rejected.ok, true)
  if (!rejected.ok) return

  const resubmitted = submitAssetVersion(rejected.state, {
    ...rdSubmitInput,
    requestId: 'RQ-RD-RESUBMIT-AFTER-REJECT',
  })

  assert.equal(resubmitted.ok, true)
  if (!resubmitted.ok) return
  assert.equal(resubmitted.version.status, 'in_review')
  assert.equal(resubmitted.version.content, first.version.content)
  assert.equal(resubmitted.version.parentId, first.version.parentId)
  assert.notEqual(resubmitted.version.id, first.version.id)
  assert.equal(resubmitted.state.versions.find((item) => item.id === first.version.id)?.status, 'rejected')
  assert.equal(resubmitted.state.versions.length, rejected.state.versions.length + 1)
})

test('different RD content can create parallel in-review versions for the same current parent', () => {
  const first = submitAssetVersion(createState(), rdSubmitInput)
  assert.equal(first.ok, true)
  if (!first.ok) return

  const second = submitAssetVersion(first.state, {
    ...rdSubmitInput,
    content: `${validRdContent}\n补充另一组查询超时与恢复说明。`,
    summary: '并行提交不同正文',
    requestId: 'RQ-RD-PARALLEL-DIFFERENT',
  })

  assert.equal(second.ok, true)
  if (!second.ok) return
  assert.equal(second.version.status, 'in_review')
  assert.equal(second.version.parentId, first.version.parentId)
  assert.equal(second.version.version, first.version.version)
  assert.notEqual(second.version.content, first.version.content)
  assert.equal(second.state.versions.filter((item) => item.assetId === rdSkill.id && item.status === 'in_review').length, 2)
})
