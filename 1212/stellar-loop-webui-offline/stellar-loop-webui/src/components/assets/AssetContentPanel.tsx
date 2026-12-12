import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FileCode2,
  Pencil,
  Save,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import FailureNotice from '@/components/FailureNotice'
import VersionDiff from '@/components/assets/VersionDiff'
import WritePreview from '@/components/assets/WritePreview'
import type { WritePreviewAction } from '@/components/assets/writePreviewGuards'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  assetDraftKey,
  nextPatchVersion,
  type AssetValidation,
  type AssetVersion,
} from '@/domain/assetContent'
import type { AssetWriteError } from '@/domain/assetWorkflow'
import { useApp } from '@/store'
import type { Asset } from '@/types'

export interface AssetContentPanelProps {
  asset: Asset
  currentVersion: AssetVersion
  canWrite: boolean
  onCommitted: () => void
}

interface PreviewState {
  action: WritePreviewAction
  baseVersionId: string
  currentVersion: AssetVersion
  targetVersion: string
  content: string
  validation: AssetValidation
}

interface ContentFailure {
  reason: string
  requestId?: string
  invalidatesPreview?: boolean
}

const writeErrorReasons: Record<AssetWriteError, string> = {
  permission: '当前身份无权写入此资产，或资产已不在可见范围内。',
  not_found: '找不到资产或基础版本，请重新打开资产详情后再试。',
  conflict: '当前生效版本已变化，或相同正文已存在待审核版本，写入未执行。请返回正文核对版本与待审状态。',
  validation: '正文未通过最新校验，请返回正文检查未通过项。',
  reason_required: '管理员直写原因不能为空，请填写治理背景与确认依据。',
  already_decided: '该版本已被处理，不能重复写入审核结论。',
}

function actionFor(asset: Asset, role: ReturnType<typeof useApp>['role']): WritePreviewAction | null {
  if (role === 'admin') return 'direct'
  if (role === 'owner' && asset.scope.includes('RD')) return 'review'
  if ((role === 'owner' || role === 'user') && asset.scope.includes('个人')) return 'publish'
  return null
}

function formatDraftTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(date)
}

export default function AssetContentPanel({ asset, currentVersion, canWrite, onCommitted }: AssetContentPanelProps) {
  const {
    role,
    roleProfile,
    assetDrafts,
    assetVersions,
    saveAssetDraft,
    rebaseAssetDraft,
    validateAssetDraft,
    submitAssetContent,
  } = useApp()
  const draftKey = assetDraftKey(roleProfile.employeeId, asset.id)
  const draft = assetDrafts.find((item) => assetDraftKey(item.employeeId, item.assetId) === draftKey)
  const [content, setContent] = useState(() => draft?.content ?? currentVersion.content)
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>(canWrite ? 'edit' : 'preview')
  const [validation, setValidation] = useState<AssetValidation | null>(() => draft?.validation ?? null)
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const [directReason, setDirectReason] = useState('')
  const [failure, setFailure] = useState<ContentFailure | null>(null)
  const [receipt, setReceipt] = useState<{ version: AssetVersion; requestId: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [rebaseOpen, setRebaseOpen] = useState(false)
  const [downloadedName, setDownloadedName] = useState<string | null>(null)

  const fileName = asset.kind === 'skill' ? 'SKILL.md' : `${asset.name}.md`
  const action = actionFor(asset, role)
  const baseVersionId = draft?.baseVersionId ?? currentVersion.id
  const baseVersion = assetVersions.find((version) => version.id === baseVersionId)
  const hasConflict = Boolean(draft && baseVersionId !== currentVersion.id)
  const savedBaseline = draft ? draft.savedContent : currentVersion.content
  const hasUnsavedChanges = canWrite && content !== savedBaseline
  const activeValidation = validation
    && draft?.content === content
    && draft.validation?.contentHash === validation.contentHash
    ? validation
    : null
  const matchingPendingVersion = action === 'review'
    ? assetVersions
        .filter((version) =>
          version.assetId === asset.id
          && version.status === 'in_review'
          && version.parentId === currentVersion.id
          && version.content === content)
        .sort((left, right) => right.revision - left.revision)[0]
    : undefined
  const previewIsCurrent = Boolean(
    preview
    && canWrite
    && !hasConflict
    && !matchingPendingVersion
    && !failure?.invalidatesPreview
    && action === preview.action
    && currentVersion.id === preview.currentVersion.id
    && baseVersionId === preview.baseVersionId
    && content === preview.content
    && activeValidation?.ok
    && activeValidation.contentHash === preview.validation.contentHash,
  )
  const mode = canWrite ? viewMode : 'preview'

  const handleContentChange = (nextContent: string) => {
    if (!canWrite || busy) return
    setContent(nextContent)
    setValidation(null)
    setPreview(null)
    setFailure(null)
    setReceipt(null)
    setDownloadedName(null)
    const saved = saveAssetDraft(asset.id, nextContent, false)
    if (!saved) {
      setFailure({ reason: '当前身份无法保存这份草稿。正文仍保留在编辑器中，请确认资产权限后重试。' })
    }
  }

  const handleSave = () => {
    if (!canWrite || busy || !draft) return
    setFailure(null)
    setReceipt(null)
    const saved = saveAssetDraft(asset.id, content, true)
    if (!saved) {
      setFailure({ reason: '当前身份无法保存草稿，或资产已不可见。编辑正文未丢失。' })
      return
    }
    setValidation(saved.validation)
  }

  const handleValidate = () => {
    if (!canWrite || busy || !draft) return
    setFailure(null)
    setPreview(null)
    setReceipt(null)
    const saved = saveAssetDraft(asset.id, content, false)
    if (!saved) {
      setFailure({ reason: '校验前无法写入当前身份草稿，请确认资产权限。正文仍保留在编辑器中。' })
      return
    }
    const result = validateAssetDraft(asset.id, content)
    if (!result) {
      setFailure({ reason: '当前身份无法校验此资产，或草稿已不可用。正文仍保留在编辑器中。' })
      return
    }
    setValidation(result)
  }

  const handleOpenPreview = () => {
    if (!canWrite || busy || hasConflict || matchingPendingVersion || !activeValidation?.ok || !action || content === currentVersion.content) return
    setFailure(null)
    setReceipt(null)
    setPreview({
      action,
      baseVersionId,
      currentVersion,
      targetVersion: nextPatchVersion(currentVersion.version),
      content,
      validation: activeValidation,
    })
  }

  const handleRebase = () => {
    if (!canWrite || busy || !hasConflict) return
    const rebased = rebaseAssetDraft(asset.id, content)
    if (!rebased) {
      setFailure({ reason: '无法以最新版本重新建立草稿。本地正文仍保留，未执行提交。' })
      return
    }
    setValidation(rebased.validation)
    setPreview(null)
    setFailure(null)
    setReceipt(null)
  }

  const handleDownload = () => {
    const downloadContent = canWrite ? content : currentVersion.content
    const blob = new Blob([downloadContent], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = fileName
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
    setDownloadedName(fileName)
  }

  const handleConfirm = (confirmedDirectReason?: string) => {
    if (!preview || busy) return
    const confirmedPreview = preview
    const confirmedPendingVersion = confirmedPreview.action === 'review'
      ? assetVersions.find((version) =>
          version.assetId === asset.id
          && version.status === 'in_review'
          && version.parentId === confirmedPreview.currentVersion.id
          && version.content === confirmedPreview.content)
      : undefined
    if (confirmedPendingVersion) {
      setFailure({
        reason: `已有待审核版本 ${confirmedPendingVersion.version} 与当前正文相同，状态为待管理员审核。未重复创建版本；修改正文后需重新校验。`,
        invalidatesPreview: true,
      })
      return
    }
    if (!previewIsCurrent) return
    setBusy(true)
    setFailure(null)
    try {
      const saved = saveAssetDraft(asset.id, confirmedPreview.content, true)
      if (!saved) {
        setFailure({ reason: '提交前无法保存当前身份草稿，写入未执行。正文与输入原因均已保留。', invalidatesPreview: true })
        return
      }

      const latestValidation = validateAssetDraft(asset.id, confirmedPreview.content)
      if (!latestValidation) {
        setFailure({ reason: '提交前无法按最新权限复核正文，写入未执行。正文与输入原因均已保留。', invalidatesPreview: true })
        return
      }
      setValidation(latestValidation)
      if (!latestValidation.ok) {
        setFailure({ reason: '提交前最新校验未通过，写入未执行。请返回正文检查校验项。', invalidatesPreview: true })
        return
      }

      const result = submitAssetContent({
        content: confirmedPreview.content,
        baseVersionId: confirmedPreview.baseVersionId,
        summary: `更新 ${fileName} 正文（${confirmedPreview.currentVersion.version} → ${confirmedPreview.targetVersion}）`,
        source: 'content',
        directReason: confirmedDirectReason,
      })
      if (!result.ok) {
        setFailure({
          reason: writeErrorReasons[result.error],
          requestId: result.requestId,
          invalidatesPreview: result.error !== 'reason_required',
        })
        return
      }

      setReceipt({ version: result.version, requestId: result.requestId })
      setValidation(null)
      setPreview(null)
      setDirectReason('')
      setFailure(null)
      onCommitted()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="asset-content-panel">
      <section className="asset-content-file" aria-label="正文文件与草稿状态">
        <div className="asset-content-file__heading">
          <FileCode2 size={20} aria-hidden="true" />
          <div>
            <strong>{fileName}</strong>
            <p>{asset.kind === 'skill' ? 'Skill 正文' : 'Agent OpenCode Markdown'} · 当前版本 {currentVersion.version}</p>
          </div>
        </div>
        <button className="button secondary small-button" type="button" onClick={handleDownload}>
          <Download size={15} aria-hidden="true" />下载正文
        </button>
      </section>

      <div className="asset-content-meta">
        <span>基础版本：<strong>{baseVersion?.version ?? currentVersion.version}</strong></span>
        <span>当前身份：<strong>{roleProfile.name}（{roleProfile.employeeId}）</strong></span>
        <span className={hasUnsavedChanges ? 'asset-content-unsaved' : 'asset-content-saved'}>
          {hasUnsavedChanges ? '有未保存更改' : draft ? '草稿已保存' : '尚未创建草稿'}
        </span>
      </div>
      <p className="asset-content-draft-note">
        {draft
          ? `草稿最近更新于 ${formatDraftTime(draft.updatedAt)}，仅属于当前工号与此资产。`
          : canWrite
            ? '当前显示生效正文；第一次真实编辑才会创建草稿，仅打开页面不会写入草稿。'
            : '当前身份为只读，仅展示并下载当前生效正文，不读取其他身份的草稿。'}
      </p>

      {!canWrite && (
        <div className="asset-content-readonly" role="note">
          <ShieldCheck size={18} aria-hidden="true" />
          <div>
            <strong>只读正文预览</strong>
            <p>可查看和下载当前生效版本；不能编辑、校验或提交。Skill 的 ZIP 上传与封装仅作说明，本阶段不会读取本地 ZIP。</p>
          </div>
        </div>
      )}
      {canWrite && asset.kind === 'skill' && (
        <p className="asset-content-zip-note">本阶段直接编辑 SKILL.md；ZIP 上传与封装仅作只读说明，不提供“读取文件即成功”的上传按钮。</p>
      )}

      {canWrite && (
        <>
          <div className="asset-content-toolbar">
            <div className="asset-content-mode" role="group" aria-label="正文显示模式">
              <button type="button" aria-pressed={mode === 'edit'} className={mode === 'edit' ? 'active' : ''} onClick={() => setViewMode('edit')}>
                <Pencil size={15} aria-hidden="true" />编辑
              </button>
              <button type="button" aria-pressed={mode === 'preview'} className={mode === 'preview' ? 'active' : ''} onClick={() => setViewMode('preview')}>
                <Eye size={15} aria-hidden="true" />预览
              </button>
            </div>
            <div className="asset-content-actions">
              <button className="button secondary small-button" type="button" disabled={!draft || !hasUnsavedChanges || busy} onClick={handleSave}>
                <Save size={15} aria-hidden="true" />保存草稿
              </button>
              <button className="button secondary small-button" type="button" disabled={!draft || busy} onClick={handleValidate}>
                <ShieldCheck size={15} aria-hidden="true" />校验正文
              </button>
              <button
                className="button primary small-button"
                type="button"
                disabled={!activeValidation?.ok || hasConflict || Boolean(matchingPendingVersion) || !action || content === currentVersion.content || busy}
                onClick={handleOpenPreview}
              >
                预检并提交
              </button>
            </div>
          </div>
          <p className="asset-content-action-hint">
            {!draft
              ? '修改正文后可保存与校验。'
              : hasConflict
                ? '版本冲突未解决，可以保存和校验本地正文，但不能提交。'
                : matchingPendingVersion
                  ? `当前正文与待审核版本 ${matchingPendingVersion.version} 相同；修改正文后可重新校验并并行送审。`
                  : content === currentVersion.content
                    ? '正文与当前生效版本一致，无需提交重复变更。'
                    : activeValidation?.ok
                      ? action === 'direct'
                        ? '校验已通过；确认时须填写管理员直写原因。'
                        : action === 'review'
                          ? '校验已通过；提交后将生成 Mock 待审核版本，当前版本不变。'
                          : '校验已通过；提交后将生成新的 Mock 当前版本。'
                      : '保存草稿不会生成版本；通过全部校验后才能进入写入预览。'}
          </p>
        </>
      )}

      {matchingPendingVersion && (
        <div className="asset-content-readonly" role="note">
          <ShieldCheck size={18} aria-hidden="true" />
          <div>
            <strong>已有待审核版本 {matchingPendingVersion.version} · 状态：待管理员审核</strong>
            <p>该版本基于当前生效版本 {currentVersion.version}，正文与当前编辑内容相同，不会重复创建同 patch、同内容的待审版本。你仍可修改正文；内容不同后重新校验即可并行送审。</p>
          </div>
        </div>
      )}

      {hasConflict && (
        <section className="asset-content-conflict" aria-labelledby={`conflict-${asset.id}`}>
          <div className="asset-content-conflict__heading">
            <AlertTriangle size={20} aria-hidden="true" />
            <div>
              <strong id={`conflict-${asset.id}`}>基础版本已变化，提交已锁定</strong>
              <p>草稿基于 {baseVersion?.version ?? '历史版本'}，当前生效版本为 {currentVersion.version}。本地正文没有被覆盖；请核对差异后决定是否以最新版本重新建稿。</p>
            </div>
          </div>
          <VersionDiff
            before={currentVersion.content}
            after={content}
            beforeLabel={`当前 ${currentVersion.version}`}
            afterLabel="本地草稿（未提交）"
          />
          <button className="button secondary" type="button" disabled={!canWrite || busy} onClick={() => setRebaseOpen(true)}>
            以最新版本重新建立草稿
          </button>
        </section>
      )}

      {receipt && (
        <section className="asset-content-receipt" role="status" aria-live="polite">
          <CheckCircle2 size={20} aria-hidden="true" />
          <div>
            <strong>{receipt.version.status === 'in_review' ? `已创建 Mock 待审核版本 ${receipt.version.version}` : `已生成 Mock 当前版本 ${receipt.version.version}`}</strong>
            <p>{receipt.version.status === 'in_review' ? `当前生效版本仍为 ${currentVersion.version}，需管理员后续审核。` : '资产当前版本已更新；历史版本保持不变。'}</p>
            <code>Mock requestId：{receipt.requestId}</code>
          </div>
        </section>
      )}

      {!previewIsCurrent && failure && (
        <FailureNotice
          title="正文操作未完成"
          reason={failure.reason}
          requestId={failure.requestId}
          suggestion="编辑正文与已输入的直写原因仍保留；请核对权限、基础版本和校验结果后重新预检。"
        />
      )}

      <section className="asset-content-editor" aria-label={mode === 'edit' ? 'Markdown 正文编辑器' : 'Markdown 正文预览'}>
        {mode === 'edit' && canWrite ? (
          <>
            <label className="field-label" htmlFor={`asset-content-${asset.id}`}>Markdown 正文</label>
            <textarea
              id={`asset-content-${asset.id}`}
              className="field-textarea code asset-content-textarea"
              value={content}
              onChange={(event) => handleContentChange(event.target.value)}
              disabled={busy}
              spellCheck={false}
              aria-describedby={`asset-content-editor-hint-${asset.id}`}
            />
            <p id={`asset-content-editor-hint-${asset.id}`} className="asset-content-editor-hint">每次编辑立即保存到当前身份的未保存草稿；“保存草稿”才更新已保存快照，不会发布版本。</p>
          </>
        ) : (
          <pre className="asset-content-preview" tabIndex={0} role="region" aria-label={`${fileName} Markdown 源文本预览，可滚动查看`}>{canWrite ? content : currentVersion.content}</pre>
        )}
      </section>

      {activeValidation && (
        <section className="asset-content-validation" aria-labelledby={`validation-${asset.id}`}>
          <div className="asset-content-validation__heading">
            <ShieldCheck size={18} aria-hidden="true" />
            <h3 id={`validation-${asset.id}`}>校验结果</h3>
            <span className={activeValidation.ok ? 'passed' : 'failed'}>{activeValidation.ok ? '全部通过' : '存在未通过项'}</span>
          </div>
          <ul>
            {activeValidation.checks.map((check) => (
              <li key={check.id} className={check.ok ? 'passed' : 'failed'}>
                {check.ok ? <CheckCircle2 size={17} aria-hidden="true" /> : <XCircle size={17} aria-hidden="true" />}
                <div><strong>{check.label}<span>{check.ok ? '通过' : '未通过'}</span></strong><p>{check.detail}</p></div>
              </li>
            ))}
          </ul>
          <p className="asset-content-validation__hash">正文校验摘要 <code>{activeValidation.contentHash}</code></p>
        </section>
      )}
      {downloadedName && <p className="asset-content-download-status" role="status">已通过本地 Blob 生成下载：{downloadedName}。未上传或写入真实平台。</p>}

      {preview && (
        <WritePreview
          open={previewIsCurrent}
          onOpenChange={(open) => {
            if (!open) {
              setPreview(null)
              setDirectReason('')
            }
          }}
          asset={asset}
          action={preview.action}
          currentVersion={preview.currentVersion}
          targetVersion={preview.targetVersion}
          content={preview.content}
          validation={preview.validation}
          requiresDirectReason={preview.action === 'direct'}
          directReason={directReason}
          onDirectReasonChange={setDirectReason}
          busy={busy}
          error={failure?.requestId && previewIsCurrent ? { reason: failure.reason, requestId: failure.requestId } : null}
          onConfirm={handleConfirm}
        />
      )}

      <AlertDialog open={rebaseOpen} onOpenChange={setRebaseOpen}>
        <AlertDialogContent className="asset-content-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle>以 {currentVersion.version} 重新建立草稿？</AlertDialogTitle>
            <AlertDialogDescription>
              此操作会保留你当前的本地正文，并将其保存为当前身份在此资产上的已保存草稿；只把本次编辑的基础版本改为 {currentVersion.version}。不会直接发布或送审，也不会改写当前版本。确认后需要重新校验；取消则保留冲突与本地正文，不做任何覆盖。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="button secondary" disabled={busy}>取消，保留当前冲突</AlertDialogCancel>
            <AlertDialogAction className="button primary" disabled={busy} onClick={handleRebase}>保留本地正文并重新建稿</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
