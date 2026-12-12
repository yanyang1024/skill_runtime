import { useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock3,
  Download,
  History,
  LoaderCircle,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import FailureNotice from '@/components/FailureNotice'
import VersionDiff from '@/components/assets/VersionDiff'
import WritePreview from '@/components/assets/WritePreview'
import {
  nextPatchVersion,
  validateAssetContent,
  type AssetValidation,
  type AssetVersion,
  type AssetVersionStatus,
} from '@/domain/assetContent'
import type { AssetWriteError } from '@/domain/assetWorkflow'
import { downloadText } from '@/lib/download'
import { useApp } from '@/store'
import type { Asset } from '@/types'

export interface AssetVersionsPanelProps {
  asset: Asset
  currentVersion: AssetVersion
  canWrite: boolean
}

interface RestorePreviewState {
  baseVersion: AssetVersion
  sourceVersion: AssetVersion
  targetVersion: string
  validation: AssetValidation
}

interface OperationFailure {
  reason: string
  requestId?: string
  context: string
  invalidatesPreview?: boolean
}

interface ReviewFailure extends OperationFailure {
  versionId: string
}

interface OperationReceipt {
  operation: 'approve' | 'reject' | 'restore'
  version: AssetVersion
  requestId: string
  sourceVersion?: string
}

interface BusyOperation {
  kind: 'review' | 'restore'
  versionId: string
}

const statusLabels: Record<AssetVersionStatus, string> = {
  current: '当前生效',
  superseded: '历史版本',
  in_review: '待管理员审核',
  rejected: '已驳回',
}

const sourceLabels: Record<AssetVersion['source'], string> = {
  initial: '初始版本',
  content: '正文发布',
  review: '审核发布',
  admin_direct: '管理员直写',
  restore: '回退创建',
}

const writeErrorReasons: Record<AssetWriteError, string> = {
  permission: '当前身份无权执行此操作，或资产已不在可见范围内。',
  not_found: '找不到目标版本或资产，请重新打开资产详情后再试。',
  conflict: '版本状态或当前生效版本已经变化，本次操作未执行。请核对最新 diff 与版本状态。',
  validation: '所选历史正文未通过最新校验，本次操作未执行。',
  reason_required: '原因不能为空，请填写具体审核或管理员直写原因。',
  already_decided: '该待审核版本已经处理，不能重复写入审核结论。',
}

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function formatTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : timeFormatter.format(date)
}

function isRestorable(version: AssetVersion): boolean {
  return version.status === 'superseded' || version.status === 'rejected'
}

function safeFilePart(value: string): string {
  const withoutReserved = value.replace(/[<>:"/\\|?*]/g, '_')
  return Array.from(withoutReserved, (character) => character.charCodeAt(0) < 32 ? '_' : character).join('').trim() || 'asset'
}

function VersionStatusBadge({ status }: { status: AssetVersionStatus }) {
  const Icon = status === 'current'
    ? CheckCircle2
    : status === 'superseded'
      ? History
      : status === 'in_review'
        ? Clock3
        : XCircle
  return <span className={`asset-version-status ${status}`}><Icon size={14} aria-hidden="true" />{statusLabels[status]}</span>
}

export default function AssetVersionsPanel({ asset, currentVersion, canWrite }: AssetVersionsPanelProps) {
  const { role, assetVersions, reviewAsset, submitAssetContent } = useApp()
  const versions = useMemo(() => assetVersions
    .filter((version) => version.assetId === asset.id)
    .sort((left, right) => right.revision - left.revision), [asset.id, assetVersions])
  const pendingVersions = versions.filter((version) => version.status === 'in_review')
  const latestHistory = versions.find((version) => version.status !== 'current')

  const [baseSelection, setBaseSelection] = useState<string | null>(null)
  const [targetSelection, setTargetSelection] = useState<string | null>(null)
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({})
  const [reviewFailure, setReviewFailure] = useState<ReviewFailure | null>(null)
  const [restorePreview, setRestorePreview] = useState<RestorePreviewState | null>(null)
  const [restoreDirectReason, setRestoreDirectReason] = useState('')
  const [restoreFailure, setRestoreFailure] = useState<OperationFailure | null>(null)
  const [receipt, setReceipt] = useState<OperationReceipt | null>(null)
  const [downloaded, setDownloaded] = useState<{ versionId: string; fileName: string } | null>(null)
  const [busy, setBusy] = useState<BusyOperation | null>(null)
  const busyRef = useRef<BusyOperation | null>(null)

  const baseVersion = versions.find((version) => version.id === baseSelection) ?? currentVersion
  const targetVersion = versions.find((version) => version.id === targetSelection) ?? latestHistory ?? currentVersion
  const liveRestoreSource = restorePreview
    ? versions.find((version) => version.id === restorePreview.sourceVersion.id)
    : undefined
  const restorePreviewIsCurrent = Boolean(
    restorePreview
    && canWrite
    && !restoreFailure?.invalidatesPreview
    && currentVersion.id === restorePreview.baseVersion.id
    && liveRestoreSource
    && isRestorable(liveRestoreSource)
    && liveRestoreSource.content === restorePreview.sourceVersion.content,
  )

  const beginOperation = (operation: BusyOperation): boolean => {
    if (busyRef.current) return false
    busyRef.current = operation
    setBusy(operation)
    return true
  }

  const finishOperation = () => {
    busyRef.current = null
    setBusy(null)
  }

  const handleDownload = (version: AssetVersion) => {
    const fileName = `${safeFilePart(asset.name)}-${safeFilePart(version.version)}.md`
    downloadText(fileName, version.content, 'text/markdown;charset=utf-8')
    setDownloaded({ versionId: version.id, fileName })
  }

  const handleReview = (version: AssetVersion, decision: 'approve' | 'reject') => {
    if (role !== 'admin' || busyRef.current) return
    const reason = (reviewReasons[version.id] ?? '').trim()
    if (decision === 'reject' && !reason) return
    if (!beginOperation({ kind: 'review', versionId: version.id })) return

    setReviewFailure(null)
    setReceipt(null)
    try {
      const result = reviewAsset({
        versionId: version.id,
        decision,
        reason: decision === 'approve' ? '' : reason,
      })
      if (!result.ok) {
        setReviewFailure({
          versionId: version.id,
          reason: writeErrorReasons[result.error],
          requestId: result.requestId,
          context: `目标版本 ${version.version}，提交人 ${version.authorEmployeeId}，决定：${decision === 'approve' ? '批准' : '驳回'}。驳回原因仍保留在输入框中。`,
        })
        return
      }

      setReceipt({ operation: decision, version: result.version, requestId: result.requestId })
      setReviewFailure(null)
    } finally {
      finishOperation()
    }
  }

  const openRestorePreview = (sourceVersion: AssetVersion) => {
    if (!canWrite || busyRef.current || !isRestorable(sourceVersion)) return
    setTargetSelection(sourceVersion.id)
    setReceipt(null)
    setRestoreFailure(null)
    setRestorePreview({
      baseVersion: currentVersion,
      sourceVersion,
      targetVersion: nextPatchVersion(currentVersion.version),
      validation: validateAssetContent(asset, sourceVersion.content),
    })
  }

  const handleRestoreConfirm = (directReason?: string) => {
    if (!restorePreview || !restorePreviewIsCurrent || busyRef.current) return
    const confirmed = restorePreview
    if (!beginOperation({ kind: 'restore', versionId: confirmed.sourceVersion.id })) return

    setRestoreFailure(null)
    setReceipt(null)
    try {
      const result = submitAssetContent({
        content: confirmed.sourceVersion.content,
        baseVersionId: confirmed.baseVersion.id,
        summary: `以 ${confirmed.sourceVersion.version} 正文创建回退 ${confirmed.targetVersion}`,
        source: 'restore',
        restoreSourceVersionId: confirmed.sourceVersion.id,
        directReason,
      })
      const context = `回退来源 ${confirmed.sourceVersion.version}，基础版本 ${confirmed.baseVersion.version}，目标版本 ${confirmed.targetVersion}。历史正文与管理员直写原因均不作改写。`
      if (!result.ok) {
        setRestoreFailure({
          reason: writeErrorReasons[result.error],
          requestId: result.requestId,
          context,
          invalidatesPreview: result.error !== 'reason_required',
        })
        return
      }

      setReceipt({
        operation: 'restore',
        version: result.version,
        requestId: result.requestId,
        sourceVersion: confirmed.sourceVersion.version,
      })
      setRestorePreview(null)
      setRestoreDirectReason('')
      setRestoreFailure(null)
    } finally {
      finishOperation()
    }
  }

  return (
    <div className="asset-versions-panel" aria-busy={Boolean(busy)}>
      <section className="asset-version-compare" aria-labelledby={`asset-compare-title-${asset.id}`}>
        <div className="asset-version-section-heading">
          <History size={18} aria-hidden="true" />
          <div><h3 id={`asset-compare-title-${asset.id}`}>两版正文对比</h3><p>选择此资产的任意两个真实版本；修改选择后立即重新计算逐行 diff。</p></div>
        </div>
        <div className="asset-version-selectors">
          <label>
            <span>基准版本</span>
            <select
              id={`asset-compare-base-${asset.id}`}
              value={baseVersion.id}
              disabled={Boolean(busy)}
              onChange={(event) => setBaseSelection(event.target.value)}
            >
              {versions.map((version) => <option key={version.id} value={version.id}>{version.version} · r{version.revision} · {statusLabels[version.status]}</option>)}
            </select>
          </label>
          <label>
            <span>目标版本</span>
            <select
              id={`asset-compare-target-${asset.id}`}
              value={targetVersion.id}
              disabled={Boolean(busy)}
              onChange={(event) => setTargetSelection(event.target.value)}
            >
              {versions.map((version) => <option key={version.id} value={version.id}>{version.version} · r{version.revision} · {statusLabels[version.status]}</option>)}
            </select>
          </label>
        </div>
        <p className="asset-version-compare__hint">默认以当前生效版本为基准，以最近一条非当前记录为目标；待审核版本也可对比，但不能作为回退来源。</p>
        <VersionDiff
          before={baseVersion.content}
          after={targetVersion.content}
          beforeLabel={`${baseVersion.version} · ${statusLabels[baseVersion.status]}`}
          afterLabel={`${targetVersion.version} · ${statusLabels[targetVersion.status]}`}
        />
      </section>

      {receipt && (
        <section className="asset-content-receipt asset-version-operation-receipt" role="status" aria-live="polite">
          <CheckCircle2 size={20} aria-hidden="true" />
          <div>
            <strong>
              {receipt.operation === 'restore'
                ? `已从 ${receipt.sourceVersion} 创建真实 Mock 回退版本 ${receipt.version.version}`
                : receipt.operation === 'approve'
                  ? `已批准 ${receipt.version.version}，当前状态：${statusLabels[receipt.version.status]}`
                  : `已驳回 ${receipt.version.version}，当前状态：${statusLabels[receipt.version.status]}`}
            </strong>
            <p>
              {receipt.version.status === 'current'
                ? `返回版本已成为当前生效版本 ${currentVersion.version}；其他历史正文未被改写。`
                : receipt.version.status === 'in_review'
                  ? `返回版本正在等待管理员审核，当前生效版本仍为 ${currentVersion.version}。`
                  : `返回版本已驳回，当前生效版本仍为 ${currentVersion.version}。`}
            </p>
            <code>Mock requestId：{receipt.requestId}</code>
          </div>
        </section>
      )}

      {restoreFailure && (!restorePreview || !restorePreviewIsCurrent || !restoreFailure.requestId) && (
        <FailureNotice
          title="回退操作未完成"
          reason={restoreFailure.reason}
          requestId={restoreFailure.requestId}
          suggestion={`${restoreFailure.context} 已输入的直写原因仍保留；请按最新版本状态重新预检。`}
        />
      )}

      <section className="asset-review-section" aria-labelledby={`asset-review-title-${asset.id}`}>
        <div className="asset-version-section-heading">
          <ShieldCheck size={18} aria-hidden="true" />
          <div><h3 id={`asset-review-title-${asset.id}`}>待审核版本</h3><p>审核 diff 以待审版本的 parent 为基准；当前生效版本同时列出，冲突不会被静默覆盖。</p></div>
        </div>
        {!pendingVersions.length ? (
          <div className="asset-version-empty" role="status"><Clock3 size={22} aria-hidden="true" /><strong>当前没有待审核版本</strong><p>RD 送审或回退送审成功后，真实待审记录会显示在这里。</p></div>
        ) : pendingVersions.map((pending) => {
          const parent = versions.find((version) => version.id === pending.parentId)
          const parentIsCurrent = parent?.id === currentVersion.id
          const reason = reviewReasons[pending.id] ?? ''
          const failure = reviewFailure?.versionId === pending.id ? reviewFailure : null
          const reviewing = busy?.kind === 'review' && busy.versionId === pending.id
          return (
            <article className="asset-review-card" key={pending.id} aria-busy={reviewing}>
              <header className="asset-review-card__header">
                <div><VersionStatusBadge status={pending.status} /><h4>目标版本 {pending.version}</h4></div>
                <code>{pending.id}</code>
              </header>
              <dl className="asset-review-meta">
                <div><dt>提交人工号</dt><dd>{pending.authorEmployeeId}</dd></div>
                <div><dt>提交时间</dt><dd><time dateTime={pending.createdAt}>{formatTime(pending.createdAt)}</time></dd></div>
                <div><dt>parent 版本</dt><dd>{parent ? `${parent.version}（r${parent.revision}）` : pending.parentId ?? '无'}</dd></div>
                <div><dt>当前生效版本</dt><dd>{currentVersion.version}（{currentVersion.id}）</dd></div>
                <div><dt>变更摘要</dt><dd>{pending.summary}</dd></div>
                <div><dt>requestId</dt><dd><code>{pending.requestId}</code></dd></div>
              </dl>
              {parent ? (
                <VersionDiff
                  before={parent.content}
                  after={pending.content}
                  beforeLabel={`parent ${parent.version}${parentIsCurrent ? ' · 当前生效' : ''}`}
                  afterLabel={`待审核 ${pending.version} · ${pending.authorEmployeeId}`}
                />
              ) : (
                <div className="asset-version-inline-warning" role="alert"><AlertTriangle size={17} aria-hidden="true" /><p>parent 版本记录不可用，无法计算审核 diff；请重新打开详情核对数据。</p></div>
              )}
              {parent && !parentIsCurrent && (
                <div className="asset-version-inline-warning" role="note"><AlertTriangle size={17} aria-hidden="true" /><p>parent {parent.version} 已不是当前版本 {currentVersion.version}。批准将返回冲突且不改变当前版本；仍可按流程驳回。</p></div>
              )}
              {failure && (
                <FailureNotice
                  title="审核操作未完成"
                  reason={failure.reason}
                  requestId={failure.requestId}
                  suggestion={`${failure.context} 请刷新核对版本状态后重试，当前版本不会被本次失败操作改写。`}
                />
              )}
              {role === 'admin' ? (
                <div className="asset-review-controls">
                  <label className="field-label" htmlFor={`asset-review-reason-${pending.id}`}>驳回原因（驳回时必填）</label>
                  <textarea
                    id={`asset-review-reason-${pending.id}`}
                    className="field-textarea"
                    rows={3}
                    value={reason}
                    disabled={Boolean(busy)}
                    onChange={(event) => setReviewReasons((previous) => ({ ...previous, [pending.id]: event.target.value }))}
                    placeholder="说明驳回依据与需要修改的内容；批准无需填写"
                  />
                  <p>批准不要求原因；驳回会保存去除首尾空白后的非空原因。操作期间按钮锁定，防止重复提交。</p>
                  <div className="asset-review-actions">
                    <button className="button secondary" type="button" disabled={Boolean(busy) || !reason.trim()} onClick={() => handleReview(pending, 'reject')}>
                      {reviewing ? <LoaderCircle className="asset-content-spin" size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />}
                      {reviewing ? '正在提交审核…' : '填写原因并驳回'}
                    </button>
                    <button className="button primary" type="button" disabled={Boolean(busy)} onClick={() => handleReview(pending, 'approve')}>
                      {reviewing ? <LoaderCircle className="asset-content-spin" size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
                      {reviewing ? '正在提交审核…' : '批准并设为当前版本'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="asset-version-readonly" role="note"><ShieldCheck size={16} aria-hidden="true" /><p>当前角色仅可查看提交人、目标版本和审核 diff；只有管理员可以批准或驳回。</p></div>
              )}
            </article>
          )
        })}
      </section>

      <section className="asset-version-history" aria-labelledby={`asset-history-title-${asset.id}`}>
        <div className="asset-version-section-heading">
          <History size={18} aria-hidden="true" />
          <div><h3 id={`asset-history-title-${asset.id}`}>完整版本历史</h3><p>共 {versions.length} 条，按 revision 降序。下载不需要写权限，文件正文逐字来自所选版本。</p></div>
        </div>
        <ol className="asset-version-list">
          {versions.map((version) => (
            <li className="asset-version-item" key={version.id}>
              <div className="asset-version-item__heading">
                <div><VersionStatusBadge status={version.status} /><h4>{version.version}<span>r{version.revision}</span></h4></div>
                <code title={`SHA ${version.sha}`}>SHA {version.sha}</code>
              </div>
              <p className="asset-version-item__summary">{version.summary}</p>
              <dl className="asset-version-item__meta">
                <div><dt>状态</dt><dd>{version.status} · {statusLabels[version.status]}</dd></div>
                <div><dt>作者工号</dt><dd>{version.authorEmployeeId}</dd></div>
                <div><dt>来源</dt><dd>{version.source} · {sourceLabels[version.source]}</dd></div>
                <div><dt>创建时间</dt><dd><time dateTime={version.createdAt}>{formatTime(version.createdAt)}</time></dd></div>
                <div className="asset-version-item__request"><dt>requestId</dt><dd><code>{version.requestId}</code></dd></div>
                <div><dt>parentId</dt><dd><code>{version.parentId ?? '无（初始版本）'}</code></dd></div>
                {version.restoreSourceVersionId && <div><dt>回退来源 ID</dt><dd><code>{version.restoreSourceVersionId}</code></dd></div>}
                {version.review && <div><dt>审核记录</dt><dd>{version.review.by} · {formatTime(version.review.at)}{version.review.reason ? ` · ${version.review.reason}` : ''}</dd></div>}
              </dl>
              <div className="asset-version-item__actions">
                <button className="button secondary small-button" type="button" onClick={() => handleDownload(version)}>
                  <Download size={15} aria-hidden="true" />下载 {version.version}
                </button>
                {canWrite && isRestorable(version) && (
                  <button className="button primary small-button" type="button" disabled={Boolean(busy)} onClick={() => openRestorePreview(version)}>
                    <RotateCcw size={15} aria-hidden="true" />以此版本创建回退
                  </button>
                )}
              </div>
              {downloaded?.versionId === version.id && <p className="asset-version-download" role="status">已请求本地下载 {downloaded.fileName}；内容为 r{version.revision} 的真实正文，未上传或写入真实平台。</p>}
            </li>
          ))}
        </ol>
        {canWrite && role === 'admin' && <p className="asset-version-restore-note">回退 · 管理员直写：确认时必须填写非空直写原因，成功后生成新的当前版本；不会改写来源历史。</p>}
        {!canWrite && <p className="asset-version-restore-note">当前身份为只读，可对比和下载可见版本；current 与待审核版本不提供回退入口。</p>}
      </section>

      {restorePreview && (
        <WritePreview
          open={restorePreviewIsCurrent}
          onOpenChange={(open) => {
            if (!open && !busyRef.current) {
              setRestorePreview(null)
              setRestoreDirectReason('')
            }
          }}
          asset={asset}
          action="restore"
          currentVersion={restorePreview.baseVersion}
          sourceVersion={restorePreview.sourceVersion}
          targetVersion={restorePreview.targetVersion}
          content={restorePreview.sourceVersion.content}
          validation={restorePreview.validation}
          requiresDirectReason={role === 'admin'}
          directReason={restoreDirectReason}
          onDirectReasonChange={setRestoreDirectReason}
          busy={busy?.kind === 'restore'}
          error={restoreFailure?.requestId && restorePreviewIsCurrent ? { reason: restoreFailure.reason, requestId: restoreFailure.requestId } : null}
          onConfirm={handleRestoreConfirm}
        />
      )}
    </div>
  )
}
