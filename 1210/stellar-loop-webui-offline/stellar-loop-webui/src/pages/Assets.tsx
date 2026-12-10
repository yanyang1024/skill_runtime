import { useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { ArrowRight, Bot, Box, CheckCircle2, CircleAlert, Code2, Database, FileUp, GitBranch, GitPullRequestArrow, History, Pencil, Search, Send, ShieldCheck, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/store'
import type { Asset } from '@/types'

export default function Assets() {
  const { assets, candidates, updateAsset, createManualIteration, openCandidate, openFanout, distributionSkills } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const [kind, setKind] = useState<'all' | 'skill' | 'agent'>('all')
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'overview' | 'versions' | 'usage'>('overview')
  const [editing, setEditing] = useState(false)
  const [description, setDescription] = useState('')
  const [iterationMode, setIterationMode] = useState(false)
  const [goal, setGoal] = useState('')
  const [change, setChange] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const selected = assets.find((asset) => asset.id === searchParams.get('open')) ?? null

  const filtered = useMemo(() => assets.filter((asset) => (kind === 'all' || asset.kind === kind) && `${asset.name}${asset.description}`.toLowerCase().includes(query.toLowerCase())), [assets, kind, query])
  const close = () => { setSearchParams({}); setEditing(false); setIterationMode(false) }
  const open = (asset: Asset) => { setDescription(asset.description); setSearchParams({ open: asset.id }); setTab('overview') }
  const saveDescription = () => {
    if (!description.trim()) { toast.error('资产说明不能为空'); return }
    if (selected) updateAsset(selected.id, description.trim())
    setEditing(false)
    toast.success('资产说明已保存，版本记录已更新')
  }
  const createIteration = () => {
    if (!selected || !goal.trim() || !change.trim()) { toast.error('请补充迭代目标和验收标准'); return }
    const created = createManualIteration({ kind: selected.kind, asset: selected.name, summary: goal, after: change })
    close()
    toast.success('已从当前资产创建迭代')
    openCandidate(created)
  }
  const distributeSkill = (asset: Asset) => {
    const base = distributionSkills.find((skill) => skill.name === asset.name) ?? distributionSkills[1]
    openFanout({ ...base, id: base.name === asset.name ? base.id : `asset-${asset.id}`, name: asset.name, version: asset.version, sha: asset.sha, mode: asset.scope.includes('RD') ? 'shadow_public' : 'personal_dist', description: '从资产版本发起的用户组分发' })
  }

  return (
    <div className="page assets-page">
      <div className="page-title-row"><div><div className="title-with-icon"><Database size={24} /><h1>我的资产</h1></div><p>维护你负责的 Skill 与 Agent，看清版本、健康和每一次变化。</p></div><button className="button primary" onClick={() => fileRef.current?.click()}><Upload size={16} />上传新版本</button><input ref={fileRef} className="sr-only" type="file" accept=".zip,.md" onChange={(e) => { if (e.target.files?.[0]) toast.success(`已读取 ${e.target.files[0].name}，演示环境不会实际上传`) }} /></div>

      <section className="asset-overview-strip"><div><Box size={20} /><span>我负责的资产</span><strong>{assets.length}</strong></div><div><CheckCircle2 size={20} /><span>状态健康</span><strong>{assets.filter((a) => a.health === 'healthy').length}</strong></div><div><CircleAlert size={20} /><span>有待处理信号</span><strong>{assets.filter((a) => a.health === 'attention').length}</strong></div><div><GitBranch size={20} /><span>近 7 天版本变化</span><strong>8</strong></div></section>

      <section className="panel assets-list-panel">
        <div className="workbench-toolbar"><div className="segmented-control"><button className={kind === 'all' ? 'active' : ''} onClick={() => setKind('all')}>全部资产</button><button className={kind === 'skill' ? 'active' : ''} onClick={() => setKind('skill')}><Code2 size={15} />Skill</button><button className={kind === 'agent' ? 'active' : ''} onClick={() => setKind('agent')}><Bot size={15} />Agent</button></div><div className="small-search"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索名称或说明" aria-label="搜索资产" /></div></div>
        <div className="asset-table" role="table" aria-label="我的资产列表">
          <div className="asset-table-header" role="row"><span>资产</span><span>状态</span><span>近 14 天使用</span><span>版本</span><span>最近变化</span><span /></div>
          {filtered.map((asset) => <button className="asset-row" role="row" key={asset.id} onClick={() => open(asset)}><span className="asset-name-cell"><i className={`asset-symbol ${asset.kind}`}>{asset.kind === 'skill' ? <Code2 size={18} /> : <Bot size={18} />}</i><span><strong>{asset.name}</strong><small>{asset.description}</small></span></span><span><i className={`status-pill ${asset.health === 'healthy' ? 'success' : asset.health === 'draft' ? 'violet' : 'warning'}`}>{asset.health === 'healthy' ? '健康' : asset.health === 'draft' ? '有草稿' : '需关注'}</i></span><span className="usage-cell"><strong>{asset.uses}</strong><small>{asset.errors ? `${asset.errors} 个未修复错误` : '无未修复错误'}</small></span><span className="version-cell"><strong>{asset.version}</strong><small>{asset.sha}</small></span><span className="date-cell">{asset.updatedAt}</span><ArrowRight size={16} /></button>)}
        </div>
        {!filtered.length && <div className="empty-state"><Search size={28} /><strong>没有找到匹配的资产</strong><button className="text-button" onClick={() => { setQuery(''); setKind('all') }}>清除筛选</button></div>}
      </section>

      <Dialog open={Boolean(selected)} onOpenChange={(openState) => !openState && close()}><DialogContent className="asset-dialog !fixed !inset-y-0 !left-auto !right-0 !top-0 !h-[100dvh] !w-[min(720px,100vw)] !max-w-none !translate-x-0 !translate-y-0 !gap-0 !overflow-y-auto !rounded-none !border-y-0 !border-r-0 !p-0" showCloseButton={false}>
        {selected && <><div className="drawer-header"><div className="drawer-heading"><div className="drawer-kicker">{selected.kind === 'skill' ? <Code2 size={15} /> : <Bot size={15} />}{selected.scope}</div><DialogTitle>{selected.name}</DialogTitle><DialogDescription>{selected.version} · {selected.sha}</DialogDescription></div><button className="icon-button" onClick={close} aria-label="关闭资产详情"><X size={20} /></button></div>
        <div className="asset-drawer-body">
          <div className="asset-detail-metrics"><div><span>近 14 天调用</span><strong>{selected.uses}</strong></div><div><span>未修复错误</span><strong>{selected.errors}</strong></div><div><span>待处理候选</span><strong>{candidates.filter((c) => c.asset === selected.name && c.status === 'pending').length}</strong></div></div>
          <div className="drawer-tabs" role="tablist"><button role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}><Database size={16} />资产概览</button><button role="tab" aria-selected={tab === 'versions'} className={tab === 'versions' ? 'active' : ''} onClick={() => setTab('versions')}><History size={16} />版本历史</button><button role="tab" aria-selected={tab === 'usage'} className={tab === 'usage' ? 'active' : ''} onClick={() => setTab('usage')}><GitBranch size={16} />使用信号</button></div>
          {tab === 'overview' && <div className="asset-overview-content"><section><div className="section-title-line"><h3>资产说明</h3><button className="text-button" onClick={() => { if (!editing) setDescription(selected.description); setEditing(!editing) }}><Pencil size={14} />{editing ? '取消编辑' : '编辑'}</button></div>{editing ? <><textarea className="field-textarea" value={description} onChange={(e) => setDescription(e.target.value)} /><button className="button primary small-button mt-3" onClick={saveDescription}>保存说明</button></> : <p>{selected.description}</p>}</section>{selected.skills && <section><h3>技能许可</h3><div className="skill-chip-list">{selected.skills.map((skill) => <span key={skill}><ShieldCheck size={13} />{skill}</span>)}</div></section>}<section><h3>最近迭代</h3>{candidates.filter((c) => c.asset === selected.name).length ? candidates.filter((c) => c.asset === selected.name).map((c) => <button className="related-candidate" key={c.id} onClick={() => openCandidate(c)}><GitPullRequestArrow size={16} /><div><strong>{c.title}</strong><small>{c.createdAt} · {c.source}</small></div><ArrowRight size={15} /></button>) : <p className="muted-copy">暂无待处理候选，可以从真实使用问题出发手动创建。</p>}</section></div>}
          {tab === 'versions' && <div className="version-history">{[selected.version, 'v2.4.0', 'v2.3.2'].map((version, index) => <div key={version}><span className={`timeline-node ${index === 0 ? 'done' : ''}`} /><div><strong>{version}{index === 0 && <em>当前</em>}</strong><p>{index === 0 ? 'Owner 确认更新，输入快照匹配。' : index === 1 ? '补充异常处理与结果格式说明。' : '完成首次资产登记与技能绑定。'}</p><small>{index === 0 ? selected.updatedAt : `2026-12-0${5 - index}`} · 可查看差异或回滚</small></div></div>)}</div>}
          {tab === 'usage' && <div className="usage-signals"><div className="privacy-note"><ShieldCheck size={18} /><div><strong>只归因真正的资产问题</strong><p>已重试、用户中止、依赖缺失与网络超时不计入资产错误。</p></div></div><div className="signal-bars"><div><span>正常完成</span><i><b style={{ width: '88%' }} /></i><strong>88%</strong></div><div><span>重试后恢复</span><i><b style={{ width: '8%' }} /></i><strong>8%</strong></div><div><span>未修复错误</span><i><b className="warn" style={{ width: '4%' }} /></i><strong>4%</strong></div></div></div>}
        </div>
        <div className="drawer-footer"><button className="button secondary" onClick={() => fileRef.current?.click()}><FileUp size={16} />上传版本</button>{selected.kind === 'skill' && <button className="button secondary" onClick={() => distributeSkill(selected)}><Send size={15} />向用户组分发</button>}{selected.kind === 'agent' && <button className="button secondary" onClick={() => navigate(selected.scope.includes('个人') ? '/agent-studio' : '/distribution')}>{selected.scope.includes('个人') ? '打开工作室' : '授权与分发'}</button>}<button className="button primary" onClick={() => setIterationMode(true)}><GitPullRequestArrow size={16} />创建迭代</button></div>
        {iterationMode && <div className="inline-iteration-form"><div className="section-title-line"><h3>从 {selected.name} 创建迭代</h3><button className="icon-button" onClick={() => setIterationMode(false)} aria-label="关闭迭代表单"><X size={17} /></button></div><label className="field-label" htmlFor="asset-goal">迭代目标</label><textarea id="asset-goal" className="field-textarea" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="要解决的具体问题" /><label className="field-label" htmlFor="asset-change">修改内容或验收标准</label><textarea id="asset-change" className="field-textarea" value={change} onChange={(e) => setChange(e.target.value)} placeholder="怎样算这次迭代完成" /><button className="button primary" onClick={createIteration}>创建并预览<ArrowRight size={16} /></button></div>}</>}
      </DialogContent></Dialog>
    </div>
  )
}
