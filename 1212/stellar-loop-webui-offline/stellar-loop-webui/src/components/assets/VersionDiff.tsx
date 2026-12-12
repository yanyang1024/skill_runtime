import { useMemo } from 'react'
import { FileDiff } from 'lucide-react'
import { diffLines } from '@/domain/assetContent'

export interface VersionDiffProps {
  before: string
  after: string
  beforeLabel: string
  afterLabel: string
}

const lineKind = {
  same: { sign: '=', label: '保留' },
  add: { sign: '+', label: '新增' },
  remove: { sign: '−', label: '删除' },
} as const

export default function VersionDiff({ before, after, beforeLabel, afterLabel }: VersionDiffProps) {
  const lines = useMemo(() => diffLines(before, after), [before, after])
  const hasChanges = lines.some((line) => line.kind !== 'same')
  const added = lines.filter((line) => line.kind === 'add').length
  const removed = lines.filter((line) => line.kind === 'remove').length

  return (
    <section className="asset-version-diff" aria-label={`${beforeLabel}与${afterLabel}的正文差异`}>
      <header className="asset-version-diff__header">
        <div className="asset-version-diff__labels">
          <span><small>基准版本</small><strong>{beforeLabel}</strong></span>
          <FileDiff size={17} aria-hidden="true" />
          <span><small>目标版本</small><strong>{afterLabel}</strong></span>
        </div>
        {hasChanges && (
          <p className="asset-version-diff__summary" aria-label={`新增 ${added} 行，删除 ${removed} 行`}>
            <span className="added">+ {added} 新增</span>
            <span className="removed">− {removed} 删除</span>
          </p>
        )}
      </header>

      {!hasChanges ? (
        <div className="asset-version-diff__empty" role="status">
          <FileDiff size={25} aria-hidden="true" />
          <strong>两个版本内容一致</strong>
          <p>{beforeLabel}与{afterLabel}没有正文差异，无需提交重复变更。</p>
        </div>
      ) : (
        <div
          className="asset-version-diff__scroll"
          role="region"
          tabIndex={0}
          aria-label={`${beforeLabel}与${afterLabel}的逐行差异，可滚动查看`}
        >
          <div className="asset-version-diff__table" role="table" aria-label="逐行正文差异">
            <div className="asset-version-diff__row asset-version-diff__row--head" role="row">
              <span role="columnheader">旧行</span>
              <span role="columnheader">新行</span>
              <span role="columnheader">标记</span>
              <span role="columnheader">正文内容</span>
            </div>
            {lines.map((line, index) => {
              const kind = lineKind[line.kind]
              const text = line.kind === 'remove' ? line.before : line.after
              return (
                <div
                  className={`asset-version-diff__row asset-version-diff__row--${line.kind}`}
                  role="row"
                  key={`${line.kind}-${line.beforeNumber ?? 0}-${line.afterNumber ?? 0}-${index}`}
                >
                  <span className="asset-version-diff__number" role="cell" aria-label={`旧行 ${line.beforeNumber ?? '无'}`}>
                    {line.beforeNumber ?? '—'}
                  </span>
                  <span className="asset-version-diff__number" role="cell" aria-label={`新行 ${line.afterNumber ?? '无'}`}>
                    {line.afterNumber ?? '—'}
                  </span>
                  <span className="asset-version-diff__sign" role="cell">
                    <span aria-hidden="true">{kind.sign}</span>
                    <span className="sr-only">{kind.label}</span>
                  </span>
                  <code role="cell" aria-label={`${kind.label}：${text || '空行'}`}>{text || ' '}</code>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
