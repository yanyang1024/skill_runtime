import { useMemo } from 'react'
import {
  AlertCircle,
  Check,
  ClipboardList,
  FilePenLine,
  GitPullRequestArrow,
  History,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import type { AssetAudit } from '@/domain/assetContent'
import { useApp } from '@/store'

export interface AssetAuditPanelProps {
  assetId: string
}

const actionLabels: Record<AssetAudit['action'], string> = {
  draft: '保存草稿',
  submit: '提交正文',
  approve: '批准版本',
  reject: '驳回版本',
  direct: '管理员直写',
  restore: '创建回退',
  failure: '写入失败',
}

const actionIcons = {
  draft: FilePenLine,
  submit: Send,
  approve: Check,
  reject: XCircle,
  direct: ShieldCheck,
  restore: History,
  failure: AlertCircle,
} satisfies Record<AssetAudit['action'], typeof FilePenLine>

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

export default function AssetAuditPanel({ assetId }: AssetAuditPanelProps) {
  const { assetAudits } = useApp()
  const audits = useMemo(() => assetAudits
    .filter((audit) => audit.assetId === assetId)
    .sort((left, right) => {
      const timeDifference = new Date(right.at).getTime() - new Date(left.at).getTime()
      return Number.isNaN(timeDifference) || timeDifference === 0
        ? right.id.localeCompare(left.id)
        : timeDifference
    }), [assetAudits, assetId])

  return (
    <section className="asset-audit-panel" aria-labelledby={`asset-audit-title-${assetId}`}>
      <div className="asset-version-section-heading">
        <ClipboardList size={18} aria-hidden="true" />
        <div><h3 id={`asset-audit-title-${assetId}`}>资产变更审计</h3><p>仅显示当前可见资产在真实 Store 中的记录，按发生时间倒序排列；不推断或补造事件。</p></div>
      </div>

      {!audits.length ? (
        <div className="asset-audit-empty" role="status">
          <ClipboardList size={26} aria-hidden="true" />
          <strong>此资产尚无变更审计记录</strong>
          <p>保存草稿、提交、批准、驳回、管理员直写、回退或失败事件真实写入 Store 后，才会在这里显示。</p>
        </div>
      ) : (
        <ol className="asset-audit-list">
          {audits.map((audit) => {
            const Icon = actionIcons[audit.action]
            return (
              <li className={`asset-audit-item asset-audit-item--${audit.action}`} key={audit.id}>
                <div className="asset-audit-item__icon"><Icon size={17} aria-hidden="true" /></div>
                <div className="asset-audit-item__content">
                  <header>
                    <div><span className="asset-audit-action">{audit.action} · {actionLabels[audit.action]}</span><h4>{actionLabels[audit.action]}</h4></div>
                    <time dateTime={audit.at}>{formatTime(audit.at)}</time>
                  </header>
                  <p>{audit.summary || '未提供摘要'}</p>
                  <dl>
                    <div><dt>操作工号</dt><dd>{audit.actorEmployeeId}</dd></div>
                    <div><dt>审计 ID</dt><dd><code>{audit.id}</code></dd></div>
                    <div><dt>requestId</dt><dd><code>{audit.requestId}</code></dd></div>
                  </dl>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      <p className="asset-audit-footnote"><GitPullRequestArrow size={14} aria-hidden="true" />此面板为只读视图；版本写入、审核结论和失败原因以 Store 的实际返回为准。</p>
    </section>
  )
}
