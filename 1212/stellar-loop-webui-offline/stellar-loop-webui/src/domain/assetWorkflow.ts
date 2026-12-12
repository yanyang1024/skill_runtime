import type { Asset } from '../types.ts'
import { canUpdateAsset, type AccessPrincipal } from './access.ts'
import {
  currentAssetVersion,
  nextPatchVersion,
  validateAssetContent,
  type AssetAudit,
  type AssetVersion,
} from './assetContent.ts'

export interface AssetVersionState {
  versions: AssetVersion[]
  audits: AssetAudit[]
}

export interface SubmitAssetVersionInput {
  asset: Asset
  principal: AccessPrincipal
  content: string
  baseVersionId: string
  summary: string
  source: 'content' | 'restore'
  restoreSourceVersionId?: string
  directReason?: string
  now: string
  requestId: string
}

export interface ReviewAssetVersionInput {
  principal: AccessPrincipal
  versionId: string
  decision: 'approve' | 'reject'
  reason: string
  now: string
  requestId: string
}

export type AssetWriteError = 'permission' | 'not_found' | 'conflict' | 'validation' | 'reason_required' | 'already_decided'
export type AssetWriteResult =
  | { ok: true; state: AssetVersionState; version: AssetVersion; requestId: string }
  | { ok: false; error: AssetWriteError; requestId: string; state: AssetVersionState }

function failure(
  state: AssetVersionState,
  requestId: string,
  error: AssetWriteError,
): AssetWriteResult {
  return { ok: false, error, requestId, state }
}

export function submitAssetVersion(
  state: AssetVersionState,
  input: SubmitAssetVersionInput,
): AssetWriteResult {
  if (!canUpdateAsset(input.principal, input.asset)) {
    return failure(state, input.requestId, 'permission')
  }

  const current = currentAssetVersion(state.versions, input.asset.id)
  if (!current) return failure(state, input.requestId, 'not_found')
  if (input.baseVersionId !== current.id) {
    return failure(state, input.requestId, 'conflict')
  }

  const isAdmin = input.principal.role === 'admin'
  const directReason = input.directReason?.trim()
  if (isAdmin && !directReason) {
    return failure(state, input.requestId, 'reason_required')
  }

  if (input.source === 'restore') {
    const source = state.versions.find((version) =>
      version.id === input.restoreSourceVersionId && version.assetId === input.asset.id)
    if (!source) return failure(state, input.requestId, 'not_found')
    if (source.status !== 'superseded' && source.status !== 'rejected') {
      return failure(state, input.requestId, 'conflict')
    }
    if (source.content !== input.content) {
      return failure(state, input.requestId, 'validation')
    }
  }

  const validation = validateAssetContent(input.asset, input.content)
  if (!validation.ok) return failure(state, input.requestId, 'validation')

  const publishes = isAdmin || input.asset.scope.includes('个人')
  const hasMatchingPendingVersion = !publishes && state.versions.some((version) =>
    version.assetId === input.asset.id
    && version.status === 'in_review'
    && version.parentId === current.id
    && version.sha === validation.contentHash
    && version.content === input.content)
  if (hasMatchingPendingVersion) return failure(state, input.requestId, 'conflict')

  const revision = Math.max(
    ...state.versions
      .filter((version) => version.assetId === input.asset.id)
      .map((version) => version.revision),
  ) + 1
  const version: AssetVersion = {
    id: `AV-${input.requestId}`,
    assetId: input.asset.id,
    version: nextPatchVersion(current.version),
    sha: validation.contentHash,
    parentId: current.id,
    revision,
    content: input.content,
    summary: input.summary,
    authorEmployeeId: input.principal.employeeId,
    createdAt: input.now,
    status: publishes ? 'current' : 'in_review',
    source: isAdmin ? 'admin_direct' : input.source,
    requestId: input.requestId,
    restoreSourceVersionId: input.source === 'restore' ? input.restoreSourceVersionId : undefined,
  }
  const audit: AssetAudit = {
    id: `AUD-${input.requestId}`,
    assetId: input.asset.id,
    action: input.source === 'restore' ? 'restore' : isAdmin ? 'direct' : 'submit',
    actorEmployeeId: input.principal.employeeId,
    at: input.now,
    summary: isAdmin ? `${input.summary}；直写原因：${directReason}` : input.summary,
    requestId: input.requestId,
  }

  return {
    ok: true,
    state: {
      versions: [
        ...state.versions.map((item) => publishes && item.id === current.id
          ? { ...item, status: 'superseded' as const }
          : item),
        version,
      ],
      audits: [...state.audits, audit],
    },
    version,
    requestId: input.requestId,
  }
}

export function reviewAssetVersion(
  state: AssetVersionState,
  input: ReviewAssetVersionInput,
): AssetWriteResult {
  if (input.principal.role !== 'admin') {
    return failure(state, input.requestId, 'permission')
  }

  const target = state.versions.find((version) => version.id === input.versionId)
  if (!target) return failure(state, input.requestId, 'not_found')
  if (target.status !== 'in_review') {
    return failure(state, input.requestId, 'already_decided')
  }

  const reason = input.reason.trim()
  if (input.decision === 'reject' && !reason) {
    return failure(state, input.requestId, 'reason_required')
  }

  const current = currentAssetVersion(state.versions, target.assetId)
  if (input.decision === 'approve' && (!current || target.parentId !== current.id)) {
    return failure(state, input.requestId, 'conflict')
  }

  const reviewed: AssetVersion = {
    ...target,
    status: input.decision === 'approve' ? 'current' : 'rejected',
    source: input.decision === 'approve' ? 'review' : target.source,
    review: {
      by: input.principal.employeeId,
      at: input.now,
      reason,
    },
  }
  const audit: AssetAudit = {
    id: `AUD-${input.requestId}`,
    assetId: target.assetId,
    action: input.decision,
    actorEmployeeId: input.principal.employeeId,
    at: input.now,
    summary: reason,
    requestId: input.requestId,
  }

  return {
    ok: true,
    state: {
      versions: state.versions.map((version) => {
        if (version.id === target.id) return reviewed
        if (input.decision === 'approve' && version.id === current?.id) {
          return { ...version, status: 'superseded' }
        }
        return version
      }),
      audits: [...state.audits, audit],
    },
    version: reviewed,
    requestId: input.requestId,
  }
}
