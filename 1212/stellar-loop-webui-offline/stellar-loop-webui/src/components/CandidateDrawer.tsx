import { useState } from 'react'
import { ArrowRight, Check, CheckCircle2, ChevronRight, Clock3, FileCode2, GitCompareArrows, ShieldCheck, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/store'
import type { Candidate } from '@/types'

const kindMap = {
  skill: { label: 'Skill 迭代', action: '提交修复审核', success: '候选已提交审核，可在迭代中心继续验证' },
  memory: { label: '记忆候选', action: '采纳这条记忆', success: '记忆已生效，将带给适用范围内的 Agent' },
  agent: { label: 'Agent 草稿', action: '采用这份草稿', success: '草稿已采用，发布前仍可在 Agent 工作室修改' },
}

export default function CandidateDrawer() {
  const { activeCandidate } = useApp()
  if (!activeCandidate) return null
  return <CandidateDialog key={activeCandidate.id} candidate={activeCandidate} />
}

function CandidateDialog({ candidate }: { candidate: Candidate }) {
  const { closeCandidate, decideCandidate } = useApp()
  const [tab, setTab] = useState<'diff' | 'evidence' | 'version'>('diff')
  const [confirm, setConfirm] = useState<'accept' | 'dismiss' | null>(null)
  const [editing, setEditing] = useState(false)
  const [editedSummary, setEditedSummary] = useState(candidate.summary)
  const [busy, setBusy] = useState(false)
  const config = kindMap[candidate.kind]

  const decide = (status: 'accepted' | 'dismissed') => {
    setBusy(true)
    window.setTimeout(() => {
      const decided = decideCandidate(candidate.id, status, editedSummary)
      setBusy(false)
      setConfirm(null)
      if (!decided) { toast.error('当前角色无权处理此候选'); closeCandidate(); return }
      toast.success(status === 'accepted' ? config.success : '已放入不再推荐，源证据仍会保留')
      if (status === 'accepted') closeCandidate()
    }, 450)
  }

  return (
    <Dialog open={Boolean(candidate)} onOpenChange={(open) => !open && closeCandidate()}>
      <DialogContent className="candidate-dialog !fixed !inset-y-0 !left-auto !right-0 !top-0 !h-[100dvh] !w-[min(820px,100vw)] !max-w-none !translate-x-0 !translate-y-0 !grid-rows-[auto_1fr_auto] !gap-0 !overflow-hidden !rounded-none !border-y-0 !border-r-0 !p-0" showCloseButton={false}>
        <div className="drawer-header">
          <div className="drawer-heading">
            <div className="drawer-kicker"><Sparkles size={14} />{config.label}<span>·</span>{candidate.id}</div>
            <DialogTitle>{candidate.title}</DialogTitle>
            <DialogDescription>{candidate.asset} · {candidate.source}</DialogDescription>
          </div>
          <button className="icon-button" onClick={closeCandidate} aria-label="关闭候选详情"><X size={20} /></button>
        </div>

        <div className="drawer-scroll">
          <div className="drawer-summary">
            <div className="flex items-center justify-between gap-4">
              <span className="section-label">候选说明</span>
              <button className="text-button" onClick={() => setEditing(!editing)}>{editing ? '取消修改' : '改一下再采纳'}</button>
            </div>
            {editing ? (
              <div className="mt-3">
                <label className="field-label" htmlFor="candidate-summary">修改候选内容</label>
                <textarea id="candidate-summary" className="field-textarea min-h-28" value={editedSummary} onChange={(event) => setEditedSummary(event.target.value)} />
              </div>
            ) : <p>{editedSummary}</p>}
          </div>

          <div className="metric-strip">
            {candidate.metrics.map((metric) => <div key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong>{metric.trend && <small>{metric.trend}</small>}</div>)}
          </div>

          <div className="drawer-tabs" role="tablist" aria-label="候选详情">
            <button role="tab" aria-selected={tab === 'diff'} className={tab === 'diff' ? 'active' : ''} onClick={() => setTab('diff')}><GitCompareArrows size={16} />变更预览</button>
            <button role="tab" aria-selected={tab === 'evidence'} className={tab === 'evidence' ? 'active' : ''} onClick={() => setTab('evidence')}><ShieldCheck size={16} />证据与归因</button>
            <button role="tab" aria-selected={tab === 'version'} className={tab === 'version' ? 'active' : ''} onClick={() => setTab('version')}><Clock3 size={16} />版本信息</button>
          </div>

          {tab === 'diff' && (
            <div className="diff-view" role="tabpanel">
              <div className="diff-column before"><div className="diff-title"><span>当前版本</span><small>BASE</small></div><pre>{candidate.before}</pre></div>
              <div className="diff-column after"><div className="diff-title"><span>候选版本</span><small>PROPOSED</small></div><pre>{candidate.after}</pre></div>
              {candidate.files && <div className="changed-files"><FileCode2 size={15} />变更文件：{candidate.files.join('、')}<span>仅候选，不会直接覆盖线上版本</span></div>}
            </div>
          )}

          {tab === 'evidence' && (
            <div className="evidence-list" role="tabpanel">
              <div className="privacy-note"><ShieldCheck size={18} /><div><strong>证据已脱敏，归因范围可控</strong><p>仅展示工具级失败元数据与明确偏好表达；环境错误不计入资产问题。</p></div></div>
              {candidate.evidence.map((item) => <div className="evidence-item" key={item.label}><div><span>{item.label}</span><small>{item.meta}</small></div><p>{item.detail}</p><button className="text-button" onClick={() => toast.info('演示环境未连接原始会话，仅展示脱敏摘要')}>查看脱敏片段<ChevronRight size={14} /></button></div>)}
            </div>
          )}

          {tab === 'version' && (
            <div className="version-panel" role="tabpanel">
              <dl><div><dt>候选编号</dt><dd>{candidate.id}</dd></div><div><dt>生成来源</dt><dd>{candidate.source}</dd></div><div><dt>生成时间</dt><dd>{candidate.createdAt}</dd></div><div><dt>输入快照</dt><dd>20261210_0200</dd></div><div><dt>版本状态</dt><dd>输入版本匹配 · 无漂移</dd></div><div><dt>写入策略</dt><dd>Owner 确认后进入审核 / 验证</dd></div></dl>
            </div>
          )}
        </div>

        <div className="drawer-footer">
          {candidate.status !== 'pending' ? (
            <div className="decided-note"><CheckCircle2 size={18} />该候选已{candidate.status === 'accepted' ? '采纳' : '关闭'}<button className="text-button" onClick={closeCandidate}>返回列表</button></div>
          ) : confirm ? (
            <div className="confirm-write">
              <div><strong>{confirm === 'accept' ? '确认这次写入？' : '不再推荐这条候选？'}</strong><p>{confirm === 'accept' ? '确认后才会进入下一流程，原始版本始终可回滚。' : '候选会关闭，但证据与审计记录仍然保留。'}</p></div>
              <div className="flex gap-2"><button className="button secondary" disabled={busy} onClick={() => setConfirm(null)}>返回</button><button className="button primary" disabled={busy} onClick={() => decide(confirm === 'accept' ? 'accepted' : 'dismissed')}>{busy ? '提交中…' : confirm === 'accept' ? '确认写入' : '确认关闭'}<ArrowRight size={16} /></button></div>
            </div>
          ) : (
            <><button className="button ghost danger-text" onClick={() => setConfirm('dismiss')}>不用这条</button><div className="flex gap-2"><button className="button secondary" onClick={closeCandidate}>稍后处理</button><button className="button primary" onClick={() => setConfirm('accept')}><Check size={16} />{config.action}</button></div></>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
