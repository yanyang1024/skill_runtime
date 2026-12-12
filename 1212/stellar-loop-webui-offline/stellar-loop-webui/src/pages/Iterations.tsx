import { useMemo, useState } from 'react'
import { Bot, CheckCircle2, ChevronDown, CircleDashed, Code2, Filter, GitPullRequestArrow, Plus, Search, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import CandidateCard from '@/components/CandidateCard'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/store'
import type { CandidateKind } from '@/types'

export default function Iterations() {
  const { candidates, assets, createManualIteration, openCandidate } = useApp()
  const [kind, setKind] = useState<'all' | CandidateKind>('all')
  const [status, setStatus] = useState<'all' | 'pending' | 'accepted' | 'dismissed'>('all')
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'queue' | 'board'>('queue')
  const [createOpen, setCreateOpen] = useState(false)
  const [assetId, setAssetId] = useState(assets.find((a) => a.kind === 'skill')?.id ?? '')
  const [summary, setSummary] = useState('')
  const [after, setAfter] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [previousAssets, setPreviousAssets] = useState(assets)
  const fallbackAssetId = assets.find((asset) => asset.kind === 'skill')?.id ?? assets[0]?.id ?? ''
  if (previousAssets !== assets) {
    setPreviousAssets(assets)
    if (!assets.some((asset) => asset.id === assetId)) setAssetId(fallbackAssetId)
  }

  const filtered = useMemo(() => candidates.filter((candidate) => (kind === 'all' || candidate.kind === kind) && (status === 'all' || candidate.status === status) && `${candidate.title}${candidate.asset}`.toLowerCase().includes(query.toLowerCase())), [candidates, kind, status, query])
  const pending = candidates.filter((c) => c.status === 'pending')

  const submit = () => {
    const nextErrors: Record<string, string> = {}
    if (!summary.trim()) nextErrors.summary = '请说明这次迭代想解决的问题。'
    if (!after.trim()) nextErrors.after = '请写下期望的修改内容或验收标准。'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    const asset = assets.find((item) => item.id === assetId)
    if (!asset) { toast.error('所选资产不可用，请重新选择'); return }
    const created = createManualIteration({ kind: asset.kind, asset: asset.name, summary, after })
    if (!created) { toast.error('当前角色无权为此资产创建迭代'); return }
    setCreateOpen(false)
    setSummary('')
    setAfter('')
    toast.success('手动迭代已创建，可继续补充证据并提交')
    openCandidate(created)
  }

  return (
    <div className="page iterations-page">
      <div className="page-title-row"><div><div className="title-with-icon"><GitPullRequestArrow size={24} /><h1>迭代中心</h1></div><p>把夜间候选与你的手动修改，放进同一条可追踪的迭代轨道。</p></div><button className="button primary" onClick={() => setCreateOpen(true)}><Plus size={17} />新建手动迭代</button></div>

      <section className="iteration-summary">
        <div><span>待裁决</span><strong>{pending.length}</strong><small>需要你的判断</small></div><div><span>本周已采纳</span><strong>{candidates.filter((c) => c.status === 'accepted').length + 7}</strong><small>4 项进入行为验证</small></div><div><span>验证后有效</span><strong>83%</strong><small>近 30 天采纳候选</small></div><div className="summary-quote"><Sparkles size={18} /><p>每条候选都保留证据、输入快照与回滚路径。你可以只采纳其中有把握的部分。</p></div>
      </section>

      <section className="panel iteration-workbench">
        <div className="workbench-toolbar">
          <div className="segmented-control" aria-label="候选类型"><button className={kind === 'all' ? 'active' : ''} onClick={() => setKind('all')}>全部<span>{candidates.length}</span></button><button className={kind === 'skill' ? 'active' : ''} onClick={() => setKind('skill')}><Code2 size={15} />Skill</button><button className={kind === 'memory' ? 'active' : ''} onClick={() => setKind('memory')}><Sparkles size={15} />记忆</button><button className={kind === 'agent' ? 'active' : ''} onClick={() => setKind('agent')}><Bot size={15} />Agent</button></div>
          <div className="toolbar-right"><div className="small-search"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索候选" aria-label="搜索候选" /></div><div className="select-wrap"><Filter size={15} /><select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="筛选状态"><option value="all">全部状态</option><option value="pending">待裁决</option><option value="accepted">已采纳</option><option value="dismissed">已关闭</option></select><ChevronDown size={14} /></div></div>
        </div>
        <div className="view-switch-row"><span>{filtered.length} 条迭代记录</span><div className="segmented-control small"><button className={view === 'queue' ? 'active' : ''} onClick={() => setView('queue')}>候选队列</button><button className={view === 'board' ? 'active' : ''} onClick={() => setView('board')}>迭代看板</button></div></div>

        {filtered.length === 0 ? <div className="empty-state large"><CircleDashed size={32} /><strong>没有符合条件的候选</strong><p>调整筛选条件，或创建一条手动迭代。</p><button className="button secondary" onClick={() => { setKind('all'); setStatus('all'); setQuery('') }}>清除筛选</button></div> : view === 'queue' ? <div className="candidate-list spacious">{filtered.map((candidate) => <CandidateCard key={candidate.id} candidate={candidate} />)}</div> : (
          <div className="iteration-board">
            {[
              { title: '待我裁决', icon: CircleDashed, items: filtered.filter((c) => c.status === 'pending') },
              { title: '待验证', icon: GitPullRequestArrow, items: filtered.filter((c) => c.status === 'accepted') },
              { title: '已关闭', icon: CheckCircle2, items: filtered.filter((c) => c.status === 'dismissed') },
            ].map((column) => <div className="board-column" key={column.title}><div className="board-heading"><column.icon size={16} /><strong>{column.title}</strong><span>{column.items.length}</span></div>{column.items.length ? column.items.map((candidate) => <CandidateCard key={candidate.id} candidate={candidate} compact />) : <div className="board-empty">暂无记录</div>}</div>)}
          </div>
        )}
      </section>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="form-dialog">
          <DialogHeader><DialogTitle>创建一次手动迭代</DialogTitle><DialogDescription>从你的资产出发，写清楚目标与验收方式。保存后仍可继续修改。</DialogDescription></DialogHeader>
          <div className="form-stack">
            <div><label className="field-label" htmlFor="iteration-asset">选择资产</label><div className="select-wrap full"><select id="iteration-asset" value={assetId} onChange={(e) => setAssetId(e.target.value)}>{assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.kind === 'skill' ? 'Skill' : 'Agent'} · {asset.name}</option>)}</select><ChevronDown size={15} /></div></div>
            <div><label className="field-label" htmlFor="iteration-goal">想解决什么问题？</label><textarea id="iteration-goal" className="field-textarea" placeholder="例如：查询失败时缺少可恢复的提示，希望减少用户重复操作。" value={summary} onChange={(e) => setSummary(e.target.value)} />{errors.summary && <p className="field-error">{errors.summary}</p>}</div>
            <div><label className="field-label" htmlFor="iteration-change">期望修改或验收标准</label><textarea id="iteration-change" className="field-textarea code" placeholder="例如：空参数时先列出缺失项；超时后保留上下文，并给出缩小查询范围的建议。" value={after} onChange={(e) => setAfter(e.target.value)} />{errors.after && <p className="field-error">{errors.after}</p>}</div>
          </div>
          <DialogFooter><button className="button secondary" onClick={() => setCreateOpen(false)}>取消</button><button className="button primary" onClick={submit}>创建并继续<GitPullRequestArrow size={16} /></button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
