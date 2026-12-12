import { useState } from 'react'
import { Bot, Brain, Check, ChevronDown, Download, FileJson, FileText, Pencil, Plus, ShieldCheck, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import CandidateCard from '@/components/CandidateCard'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { canWriteMemory, type AccessPrincipal } from '@/domain/access'
import { canAccess } from '@/domain/roles'
import { downloadText } from '@/lib/download'
import { useApp } from '@/store'
import type { MemoryEntry } from '@/types'

function documentFor(memories: MemoryEntry[]) {
  if (!memories.length) return '# 用户长期协作记忆\n\n当前角色没有可查看的个人记忆。'
  return `# 用户长期协作记忆\n\n适用范围：跨项目通用的协作习惯、工作方式与信息需求。\n\n${memories.map((memory) => `- ${memory.text}`).join('\n')}`
}

export default function Memory() {
  const { memories, candidates, addMemory, updateMemory, toggleMemory, role, roleProfile } = useApp()
  const [tab, setTab] = useState<'entries' | 'candidates' | 'document'>('entries')
  const [enabled, setEnabled] = useState(true)
  const [filter, setFilter] = useState('全部')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [kind, setKind] = useState<MemoryEntry['kind']>('偏好')
  const [scope, setScope] = useState('全部 Agent')
  const [error, setError] = useState('')
  const principal: AccessPrincipal = { role, employeeId: roleProfile.employeeId }
  const canWritePersonal = canAccess(role, 'personal:write')
  const activeTab = !canWritePersonal && tab === 'candidates' ? 'entries' : tab
  const memoryCandidates = candidates.filter((candidate) => candidate.kind === 'memory')
  const filtered = memories.filter((memory) => filter === '全部' || memory.kind === filter)
  const memoryDoc = documentFor(memories)

  const openEditor = (memory?: MemoryEntry) => {
    setEditingId(memory?.id ?? null)
    setText(memory?.text ?? '')
    setKind(memory?.kind ?? '偏好')
    setScope(memory?.scope ?? '全部 Agent')
    setError('')
    setDialogOpen(true)
  }
  const save = () => {
    if (!canWritePersonal) { setError('当前角色为只读视图。'); return }
    if (text.trim().length < 6) { setError('请至少写 6 个字，让这条记忆足够明确。'); return }
    if (editingId) {
      const target = memories.find((memory) => memory.id === editingId)
      if (!target || !canWriteMemory(principal, target)) { setError('只能修改属于当前工号的记忆。'); return }
      updateMemory(editingId, text.trim())
    } else addMemory(text.trim(), kind, scope)
    setDialogOpen(false)
    toast.success(editingId ? '记忆已更新' : '记忆已添加并生效')
  }
  const exportMarkdown = () => {
    const content = `# 我的星轮记忆\n\n${memories.map((m) => `- [${m.active ? '生效' : '停用'}]（${m.kind}）${m.text}`).join('\n')}`
    downloadText('星轮-我的记忆.md', content, 'text/markdown;charset=utf-8')
    toast.success('Markdown 已导出')
  }

  return (
    <div className="page memory-page">
      <div className="page-title-row"><div><div className="title-with-icon"><Brain size={25} /><h1>我的记忆</h1></div><p>决定 Agent 记住什么，也决定哪些猜测不该成为记忆。</p></div><div className="flex gap-2">{canWritePersonal && <button className="button secondary" onClick={() => openEditor()}><Plus size={16} />添加记忆</button>}<button className="button primary" onClick={exportMarkdown}><Download size={16} />导出记忆</button></div></div>

      <section className="memory-hero">
        <div className="memory-hero-icon"><Sparkles size={25} /></div><div><h2>长期协作记忆{enabled ? '正在生效' : '已暂停'}</h2><p>{memories.filter((m) => m.active).length} 条生效记忆 · 带给 2 个 Agent · 仅保存协作偏好，不保存敏感值</p></div>
        {canWritePersonal && <button className={`switch-control ${enabled ? 'on' : ''}`} role="switch" aria-checked={enabled} onClick={() => { setEnabled(!enabled); toast.success(enabled ? '已暂停向 Agent 提供记忆' : '记忆已恢复生效') }}><span /></button>}
      </section>

      <details className="privacy-details"><summary><ShieldCheck size={17} />记忆如何被提取与使用？<ChevronDown size={16} /></summary><div><p><strong>候选不等于记忆。</strong>夜间任务只从明确偏好和高信号会话中生成候选，只有你确认后才会生效。</p><p><strong>敏感信息默认过滤。</strong>路径、密钥与个人敏感值不会进入长期记忆；你也可以随时停用或修改。</p></div></details>

      <div className="page-tabs" role="tablist"><button role="tab" aria-selected={activeTab === 'entries'} className={activeTab === 'entries' ? 'active' : ''} onClick={() => setTab('entries')}>我的记忆<span>{memories.length}</span></button>{canWritePersonal && <button role="tab" aria-selected={activeTab === 'candidates'} className={activeTab === 'candidates' ? 'active' : ''} onClick={() => setTab('candidates')}>推荐队列<span>{memoryCandidates.filter((c) => c.status === 'pending').length}</span></button>}<button role="tab" aria-selected={activeTab === 'document'} className={activeTab === 'document' ? 'active' : ''} onClick={() => setTab('document')}>记忆文档</button></div>

      {activeTab === 'entries' && <section className="panel memory-list-panel">
        <div className="list-filter-row"><span>按类型查看</span><div className="chip-group">{['全部', '偏好', '事实', '陷阱'].map((item) => <button key={item} className={filter === item ? 'active' : ''} onClick={() => setFilter(item)}>{item}</button>)}</div><button className="text-button" onClick={() => { downloadText('星轮-我的记忆.json', JSON.stringify(memories, null, 2), 'application/json'); toast.success('JSON 已导出') }}><FileJson size={15} />JSON</button></div>
        <div className="memory-list">{filtered.map((memory) => <article className={`memory-item ${!memory.active ? 'inactive' : ''}`} key={memory.id}><div className="memory-item-top"><span className={`memory-kind ${memory.kind}`}>{memory.kind}</span><span>{memory.scope}</span><i>·</i><span>{memory.source}</span>{canWriteMemory(principal, memory) && <div className="memory-actions"><button className="icon-button" onClick={() => openEditor(memory)} aria-label={`编辑记忆：${memory.text}`}><Pencil size={15} /></button><button className={`switch-control small ${memory.active ? 'on' : ''}`} role="switch" aria-checked={memory.active} aria-label="切换记忆生效状态" onClick={() => toggleMemory(memory.id)}><span /></button></div>}</div><p>{memory.text}</p><footer><span>{memory.active ? <><Check size={13} />正在带给 Agent</> : '已停用，不会带给 Agent'}</span><time>{memory.updatedAt}</time></footer></article>)}</div>
      </section>}

      {activeTab === 'candidates' && canWritePersonal && <div className="memory-candidate-layout"><section className="panel"><div className="panel-heading"><div><h2>等待你确认的偏好</h2><p>宁缺毋滥：最多保留 5 条待处理候选</p></div></div><div className="candidate-list spacious">{memoryCandidates.map((candidate) => <CandidateCard key={candidate.id} candidate={candidate} />)}</div></section><aside className="memory-aside"><Bot size={22} /><h3>为什么需要确认？</h3><p>单次请求不一定是长期偏好。星轮会结合多次表达与使用轨迹，但最终由你判断。</p><ul><li>采纳后才进入生效记忆</li><li>修改后保存，更贴近你的表达</li><li>关闭同类推荐，减少打扰</li></ul></aside></div>}

      {activeTab === 'document' && <section className="panel memory-document-panel"><div className="panel-heading"><div><h2>MEMORY.md</h2><p>由已确认记忆整理生成 · 最近更新于 12 月 10 日 05:26</p></div><button className="button secondary small-button" onClick={() => { downloadText('MEMORY.md', memoryDoc, 'text/markdown;charset=utf-8'); toast.success('MEMORY.md 已下载') }}><FileText size={15} />下载文档</button></div><div className="document-preview"><pre>{memoryDoc}</pre></div><div className="document-note"><Sparkles size={16} />文档是 Agent 实际读取的协作摘要；新增或修改记忆后，会在下一次整理时同步。</div></section>}

      <Dialog open={dialogOpen && canWritePersonal} onOpenChange={setDialogOpen}><DialogContent className="form-dialog"><DialogHeader><DialogTitle>{editingId ? '编辑这条记忆' : '添加一条记忆'}</DialogTitle><DialogDescription>写成明确、可执行的协作规则，避免只记录某一次任务。</DialogDescription></DialogHeader><div className="form-stack"><div><label className="field-label" htmlFor="memory-text">记忆内容</label><textarea id="memory-text" className="field-textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder="例如：交付分析结果时，先给结论，再补充数据口径。" />{error && <p className="field-error">{error}</p>}</div><div className="form-two-cols"><div><label className="field-label" htmlFor="memory-kind">类型</label><select id="memory-kind" value={kind} onChange={(e) => setKind(e.target.value as MemoryEntry['kind'])}><option>偏好</option><option>事实</option><option>陷阱</option></select></div><div><label className="field-label" htmlFor="memory-scope">适用范围</label><select id="memory-scope" value={scope} onChange={(e) => setScope(e.target.value)}><option>全部 Agent</option><option>personal-agent</option><option>rd-research-copilot</option></select></div></div></div><DialogFooter><button className="button secondary" onClick={() => setDialogOpen(false)}>取消</button><button className="button primary" onClick={save}>{editingId ? '保存修改' : '添加并生效'}<Check size={16} /></button></DialogFooter></DialogContent></Dialog>
    </div>
  )
}
