import { useId, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  LoaderCircle,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react'
import FailureNotice from '@/components/FailureNotice'
import VersionDiff from '@/components/assets/VersionDiff'
import {
  canCloseWritePreview,
  canConfirmWritePreview,
  isDirectReasonRequired,
  type WritePreviewAction,
} from '@/components/assets/writePreviewGuards'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { AssetValidation, AssetVersion } from '@/domain/assetContent'
import type { Asset } from '@/types'

export interface WritePreviewProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  asset: Asset
  action: WritePreviewAction
  currentVersion: AssetVersion
  sourceVersion?: AssetVersion
  targetVersion: string
  content: string
  validation: AssetValidation
  requiresDirectReason?: boolean
  directReason?: string
  onDirectReasonChange?: (reason: string) => void
  busy: boolean
  error?: { reason: string; requestId: string } | null
  onConfirm: (directReason?: string) => void
}

const actionLabels: Record<WritePreviewAction, string> = {
  publish: '发布正文',
  review: '提交审核',
  direct: '管理员直写',
  restore: '创建回退',
}

const actionRisks: Record<WritePreviewAction, string> = {
  publish: '确认后将生成新的 Mock 当前版本，原当前版本转为历史；此操作不会写入真实平台。',
  review: '确认后仅创建 Mock 待审核版本，当前生效版本保持不变，仍需管理员批准。',
  direct: '确认后将立即生成新的 Mock 当前版本并记录直写原因；此操作不会写入真实平台。',
  restore: '确认后将以来源正文创建新的 Mock 版本，不删除或改写任何历史版本。',
}

export default function WritePreview(props: WritePreviewProps) {
  const instanceKey = [
    props.asset.id,
    props.action,
    props.currentVersion.id,
    props.sourceVersion?.id ?? '',
    props.targetVersion,
    props.open ? 'open' : 'closed',
  ].join(':')
  return <WritePreviewDialog key={instanceKey} {...props} />
}

function WritePreviewDialog({
  open,
  onOpenChange,
  asset,
  action,
  currentVersion,
  sourceVersion,
  targetVersion,
  content,
  validation,
  requiresDirectReason = false,
  directReason,
  onDirectReasonChange,
  busy,
  error,
  onConfirm,
}: WritePreviewProps) {
  const idPrefix = useId()
  const [uncontrolledReason, setUncontrolledReason] = useState('')
  const reason = directReason ?? uncontrolledReason
  const updateReason = (nextReason: string) => {
    if (directReason === undefined) setUncontrolledReason(nextReason)
    onDirectReasonChange?.(nextReason)
  }
  const summaryTitleId = `${idPrefix}-summary-title`
  const validationTitleId = `${idPrefix}-validation-title`
  const diffTitleId = `${idPrefix}-diff-title`
  const reasonId = `${idPrefix}-direct-reason`
  const reasonHintId = `${idPrefix}-direct-reason-hint`
  const reasonRequired = isDirectReasonRequired(action, requiresDirectReason)
  const closeAllowed = canCloseWritePreview(busy)
  const restoreSourceValid = action !== 'restore' || Boolean(sourceVersion)
  const canConfirm = canConfirmWritePreview({
    action,
    requiresDirectReason,
    directReason: reason,
    hasSourceVersion: Boolean(sourceVersion),
    validationOk: validation.ok,
    busy,
    previewCurrent: open,
  })
  const fileName = asset.kind === 'skill' ? 'SKILL.md' : `${asset.name}.md`
  const actionLabel = actionLabels[action]

  const requestClose = () => {
    if (canCloseWritePreview(busy)) onOpenChange(false)
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !canCloseWritePreview(busy)) return
    onOpenChange(nextOpen)
  }

  const handleConfirm = () => {
    if (!canConfirm) return
    if (reasonRequired) onConfirm(reason.trim())
    else onConfirm()
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="write-preview-dialog"
        showCloseButton={false}
        aria-busy={busy}
        onEscapeKeyDown={(event) => { if (!canCloseWritePreview(busy)) event.preventDefault() }}
        onPointerDownOutside={(event) => { if (!canCloseWritePreview(busy)) event.preventDefault() }}
        onInteractOutside={(event) => { if (!canCloseWritePreview(busy)) event.preventDefault() }}
      >
        <DialogHeader className="write-preview__header">
          <div className="write-preview__emblem"><Sparkles size={20} aria-hidden="true" /></div>
          <div>
            <div className="write-preview__eyebrow">资产写入预检 · MOCK</div>
            <DialogTitle>{actionLabel}确认</DialogTitle>
            <DialogDescription>
              核对 {asset.name} 的正文、版本与校验结果。确认仅生成当前工作区的 Mock 回执。
            </DialogDescription>
          </div>
          <button className="icon-button" type="button" disabled={!closeAllowed} onClick={requestClose} aria-label="关闭写入预览">
            <X size={19} aria-hidden="true" />
          </button>
        </DialogHeader>

        <div className="write-preview__body">
          {error && (
            <FailureNotice
              title="Mock 写入失败"
              reason={error.reason}
              requestId={error.requestId}
              suggestion="请核对当前版本、正文差异和校验项后重试；正文与直写原因均已保留。"
              onRetry={canConfirm ? handleConfirm : undefined}
              onBack={closeAllowed ? requestClose : undefined}
            />
          )}

          <section className="write-preview__section" aria-labelledby={summaryTitleId}>
            <div className="write-preview__section-title">
              <FileCode2 size={16} aria-hidden="true" />
              <h3 id={summaryTitleId}>写入对象与版本</h3>
            </div>
            <dl className="write-preview__summary">
              <div><dt>资产对象</dt><dd>{asset.name}</dd></div>
              <div><dt>写入动作</dt><dd>{actionLabel}</dd></div>
              <div><dt>文件名</dt><dd><code>{fileName}</code></dd></div>
              <div><dt>当前版本</dt><dd>{currentVersion.version}</dd></div>
              <div><dt>目标版本</dt><dd>{targetVersion}</dd></div>
              <div className="write-preview__sha"><dt>基础 SHA</dt><dd><code>{currentVersion.sha}</code></dd></div>
            </dl>
          </section>

          {action === 'restore' && (
            <div className={`write-preview__source ${sourceVersion ? '' : 'invalid'}`} role={sourceVersion ? 'note' : 'alert'}>
              {sourceVersion ? <ShieldCheck size={18} aria-hidden="true" /> : <AlertTriangle size={18} aria-hidden="true" />}
              <div>
                <strong>{sourceVersion ? `回退来源：${sourceVersion.version}` : '缺少回退来源版本'}</strong>
                <p>{sourceVersion
                  ? `将读取 ${sourceVersion.version}（SHA ${sourceVersion.sha}）的正文创建 ${targetVersion}，历史版本保持不变。`
                  : '必须提供 sourceVersion 才能确认回退，请返回版本列表重新选择。'}</p>
              </div>
            </div>
          )}

          <section className="write-preview__section" aria-labelledby={validationTitleId}>
            <div className="write-preview__section-title">
              <ShieldCheck size={16} aria-hidden="true" />
              <h3 id={validationTitleId}>校验结果</h3>
              <span className={`write-preview__validation-state ${validation.ok ? 'passed' : 'failed'}`}>
                {validation.ok ? '全部通过' : '存在未通过项'}
              </span>
            </div>
            <ul className="write-preview__validation-list">
              {validation.checks.map((check) => (
                <li key={check.id} className={check.ok ? 'passed' : 'failed'}>
                  {check.ok ? <CheckCircle2 size={17} aria-hidden="true" /> : <XCircle size={17} aria-hidden="true" />}
                  <div><strong>{check.label}<span>{check.ok ? '通过' : '未通过'}</span></strong><p>{check.detail}</p></div>
                </li>
              ))}
            </ul>
            <p className="write-preview__hash">正文校验摘要 <code>{validation.contentHash}</code></p>
          </section>

          <section className="write-preview__section" aria-labelledby={diffTitleId}>
            <div className="write-preview__section-title">
              <FileCode2 size={16} aria-hidden="true" />
              <h3 id={diffTitleId}>逐行差异</h3>
            </div>
            <VersionDiff
              before={currentVersion.content}
              after={content}
              beforeLabel={`当前 ${currentVersion.version}`}
              afterLabel={`${actionLabel} ${targetVersion}`}
            />
          </section>

          {reasonRequired && (
            <div className="write-preview__reason">
              <label className="field-label" htmlFor={reasonId}>管理员直写原因（必填）</label>
              <textarea
                id={reasonId}
                className="field-textarea"
                value={reason}
                disabled={busy}
                required
                aria-required="true"
                aria-describedby={reasonHintId}
                onChange={(event) => updateReason(event.target.value)}
                placeholder="说明本次直写或回退的治理背景、影响范围与确认依据"
                rows={3}
              />
              <p id={reasonHintId} className="write-preview__reason-hint">
                去除首尾空白后必须非空；原因将写入 Mock 审计记录。
              </p>
            </div>
          )}

          <div className="write-preview__risk" role="note">
            <AlertTriangle size={18} aria-hidden="true" />
            <div><strong>确认前请明确风险</strong><p>{actionRisks[action]}</p></div>
          </div>
        </div>

        <DialogFooter className="write-preview__footer">
          <p className="write-preview__busy-status" role="status" aria-live="polite">
            {busy ? '正在生成 Mock 回执，请等待完成；期间不可关闭。' : !validation.ok ? '全部校验通过后才能确认写入。' : !restoreSourceValid ? '缺少来源版本，无法确认回退。' : '请确认 diff 与风险后再继续。'}
          </p>
          <div>
            <button className="button secondary" type="button" disabled={!closeAllowed} onClick={requestClose}>返回编辑</button>
            <button className="button primary" type="button" disabled={!canConfirm} onClick={handleConfirm}>
              {busy && <LoaderCircle className="asset-content-spin" size={16} aria-hidden="true" />}
              {busy ? '正在提交…' : `确认${actionLabel}`}
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
