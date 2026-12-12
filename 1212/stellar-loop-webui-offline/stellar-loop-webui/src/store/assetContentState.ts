import { canUpdateAsset, visibleAssets, type AccessPrincipal } from '../domain/access.ts'
import {
  currentAssetVersion,
  validateAssetContent,
  type AssetAudit,
  type AssetDraft,
  type AssetValidation,
} from '../domain/assetContent.ts'
import type { AssetVersionState, AssetWriteResult } from '../domain/assetWorkflow.ts'
import type { Asset } from '../types.ts'

function writableAsset(assets: Asset[], principal: AccessPrincipal, assetId: string): Asset | null {
  const target = assets.find((asset) => asset.id === assetId)
  if (!target || visibleAssets([target], principal).length === 0 || !canUpdateAsset(principal, target)) return null
  return target
}

function visibleVersionState(
  state: AssetVersionState,
  assets: Asset[],
  principal: AccessPrincipal,
): AssetVersionState {
  const visibleIds = new Set(visibleAssets(assets, principal).map((asset) => asset.id))
  return {
    versions: state.versions.filter((version) => visibleIds.has(version.assetId)),
    audits: state.audits.filter((audit) => visibleIds.has(audit.assetId)),
  }
}

function appendAssetAudit(state: AssetVersionState, audit: AssetAudit): AssetVersionState {
  return { ...state, audits: [...state.audits, audit] }
}

export interface AssetFailureAuditContext {
  assetId?: string
  operation: 'submit' | 'review'
  now: string
  requestId: string
}

export function transactAssetWrite(
  currentState: AssetVersionState,
  assets: Asset[],
  principal: AccessPrincipal,
  write: (latestState: AssetVersionState) => AssetWriteResult,
  failureAudit?: AssetFailureAuditContext,
): { nextState: AssetVersionState; result: AssetWriteResult } {
  const result = write(currentState)
  const auditableFailure = !result.ok
    && result.error !== 'permission'
    && failureAudit?.assetId
    && writableAsset(assets, principal, failureAudit.assetId)
  const nextState = result.ok
    ? result.state
    : auditableFailure && failureAudit?.assetId
      ? appendAssetAudit(currentState, {
        id: `AUD-FAIL-${failureAudit.requestId}`,
        assetId: failureAudit.assetId,
        action: 'failure',
        actorEmployeeId: principal.employeeId,
        at: failureAudit.now,
        summary: `${failureAudit.operation === 'review' ? '资产审核' : '正文写入'}失败（${result.error}）`,
        requestId: failureAudit.requestId,
      })
      : currentState
  return {
    nextState,
    result: {
      ...result,
      state: visibleVersionState(nextState, assets, principal),
    },
  }
}

export function saveAssetDraftState(
  drafts: AssetDraft[],
  state: AssetVersionState,
  assets: Asset[],
  principal: AccessPrincipal,
  assetId: string,
  content: string,
  saved: boolean,
  now: string,
  requestId?: string,
): { drafts: AssetDraft[]; draft: AssetDraft; state: AssetVersionState } | null {
  const target = writableAsset(assets, principal, assetId)
  if (!target) return null
  const current = currentAssetVersion(state.versions, assetId)
  if (!current) return null

  const previous = drafts.find((draft) => draft.employeeId === principal.employeeId && draft.assetId === assetId)
  const draft: AssetDraft = {
    employeeId: principal.employeeId,
    assetId,
    content,
    savedContent: saved ? content : previous?.savedContent ?? '',
    baseVersionId: previous?.baseVersionId ?? current.id,
    updatedAt: now,
    validation: previous?.content === content ? previous.validation : null,
  }
  const nextState = saved && requestId
    ? appendAssetAudit(state, {
      id: `AUD-${requestId}`,
      assetId,
      action: 'draft',
      actorEmployeeId: principal.employeeId,
      at: now,
      summary: `保存 ${target.name} 草稿`,
      requestId,
    })
    : state
  return {
    drafts: previous ? drafts.map((item) => item === previous ? draft : item) : [...drafts, draft],
    draft,
    state: nextState,
  }
}

export function rebaseAssetDraftState(
  drafts: AssetDraft[],
  state: AssetVersionState,
  assets: Asset[],
  principal: AccessPrincipal,
  assetId: string,
  content: string,
  now: string,
): { drafts: AssetDraft[]; draft: AssetDraft } | null {
  if (!writableAsset(assets, principal, assetId)) return null
  const current = currentAssetVersion(state.versions, assetId)
  if (!current) return null
  const previous = drafts.find((draft) => draft.employeeId === principal.employeeId && draft.assetId === assetId)
  if (!previous) return null

  const draft: AssetDraft = {
    ...previous,
    content,
    savedContent: content,
    baseVersionId: current.id,
    validation: null,
    updatedAt: now,
  }
  return {
    drafts: drafts.map((item) => item === previous ? draft : item),
    draft,
  }
}

export function validateAssetDraftState(
  drafts: AssetDraft[],
  assets: Asset[],
  principal: AccessPrincipal,
  assetId: string,
  content: string,
  now: string,
): { drafts: AssetDraft[]; validation: AssetValidation } | null {
  const target = writableAsset(assets, principal, assetId)
  if (!target) return null
  const previous = drafts.find((draft) => draft.employeeId === principal.employeeId && draft.assetId === assetId)
  if (!previous) return null

  const validation = validateAssetContent(target, content)
  const draft: AssetDraft = { ...previous, content, validation, updatedAt: now }
  return {
    drafts: drafts.map((item) => item === previous ? draft : item),
    validation,
  }
}
