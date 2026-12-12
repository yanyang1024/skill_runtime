import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router'
import { ArrowRight, CheckCircle2, ChevronRight, CircleAlert, Clock3, Code2, Database, GitCommitHorizontal, MoonStar, ShieldCheck, Sparkles } from 'lucide-react'
import CandidateCard from '@/components/CandidateCard'
import { TinyStar } from '@/components/Brand'
import WorkbenchItemCard from '@/components/WorkbenchItemCard'
import { nightTasks } from '@/data'
import { canAccess } from '@/domain/roles'
import { acknowledgementFor, resolutionFor, visibleWorkbenchItems, type WorkbenchItem } from '@/domain/workbench'
import { useApp } from '@/store'

function OrbitScene({ count, skills, memories, agents }: { count: number; skills: number; memories: number; agents: number }) {
  return (
    <div className="hero-orbit" aria-hidden="true">
      <TinyStar className="floating-star star-a" /><TinyStar className="floating-star star-b" /><TinyStar className="floating-star star-c" />
      <div className="orbit-path path-one"><i /></div><div className="orbit-path path-two"><i /></div>
      <div className="orbit-core"><span>{String(count).padStart(2, '0')}</span><small>{count ? '待你点亮' : '已全部点亮'}</small></div>
      <div className="orbit-label label-one"><Code2 size={14} /><span>{skills} 项修复</span></div>
      <div className="orbit-label label-two"><Sparkles size={14} /><span>{memories} 条记忆</span></div>
      <div className="orbit-label label-three"><GitCommitHorizontal size={14} /><span>{agents} 份草稿</span></div>
    </div>
  )
}

export default function Overview() {
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchItem['kind']>('action')
  const [acknowledgementMessage, setAcknowledgementMessage] = useState('')
  const actionTabRef = useRef<HTMLButtonElement>(null)
  const noticeTabRef = useRef<HTMLButtonElement>(null)
  const { role, roleProfile, workbenchItems, acknowledgeWorkbench, candidates, openCandidate, assets, memories } = useApp()
  const navigate = useNavigate()
  const canManageIterations = canAccess(role, 'iteration:manage', { isOwner: true })
  const primaryRoute = role === 'leader' ? '/usage' : '/memory'
  const pending = canManageIterations ? candidates.filter((item) => item.status === 'pending') : []
  const next = pending[0]
  const isPending = (item: WorkbenchItem) => !(item.kind === 'action'
    ? resolutionFor(item, roleProfile.employeeId)
    : acknowledgementFor(item, roleProfile.employeeId))
  const actionPendingCount = visibleWorkbenchItems(workbenchItems, role, 'action').filter(isPending).length
  const noticePendingCount = visibleWorkbenchItems(workbenchItems, role, 'notice').filter(isPending).length

  useEffect(() => {
    if (acknowledgementMessage) noticeTabRef.current?.focus()
  }, [acknowledgementMessage])

  const activateWorkbenchTab = (tab: WorkbenchItem['kind']) => {
    setWorkbenchTab(tab)
    requestAnimationFrame(() => (tab === 'action' ? actionTabRef.current : noticeTabRef.current)?.focus())
  }
  const handleWorkbenchTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    let nextTab: WorkbenchItem['kind'] | undefined
    if (event.key === 'Home') nextTab = 'action'
    if (event.key === 'End') nextTab = 'notice'
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') nextTab = workbenchTab === 'action' ? 'notice' : 'action'
    if (!nextTab) return
    event.preventDefault()
    activateWorkbenchTab(nextTab)
  }
  const handleAcknowledge = (id: string) => {
    const item = workbenchItems.find((workbenchItem) => workbenchItem.id === id)
    acknowledgeWorkbench(id)
    setAcknowledgementMessage(item ? `已确认“${item.title}”，可在已确认区域查看。` : '通知已确认，可在已确认区域查看。')
  }

  return (
    <div className="page overview-page">
      <section className="welcome-hero">
        <div className="hero-copy">
          <div className="hero-eyebrow"><span className="status-dot" />12 月 10 日 · 夜间迭代已完成</div>
          <h1>早上好，{roleProfile.name}。<br /><span>{canManageIterations ? (pending.length ? `今晨有 ${pending.length} 颗新星待你点亮。` : '今晨的候选已全部点亮。') : role === 'leader' ? '查看个人能力与只读使用情况。' : '从你的记忆与文档继续今天的工作。'}</span></h1>
          <p>{canManageIterations ? '星轮从你的真实协作中找到了可改进的片段。证据已整理好，是否写入，由你决定。' : role === 'leader' ? '夜间运行信息保持只读，使用情况与个人工作入口已为你整理好。' : '夜间运行信息保持只读，你可以继续完善个人记忆、文档与资产。'}</p>
          <div className="hero-actions">
            {canManageIterations ? <button className="button primary large" disabled={!next} onClick={() => next && openCandidate(next)}>{next ? '开始今日裁决' : '今日裁决已完成'}<ArrowRight size={17} /></button> : <button className="button primary large" onClick={() => navigate(primaryRoute)}>{role === 'leader' ? '查看使用情况' : '进入记忆与文档'}<ArrowRight size={17} /></button>}
            <button className="button ghost large" onClick={() => navigate('/night')}><MoonStar size={17} />查看夜间报告</button>
          </div>
        </div>
        {canManageIterations && <OrbitScene count={pending.length} skills={pending.filter((item) => item.kind === 'skill').length} memories={pending.filter((item) => item.kind === 'memory').length} agents={pending.filter((item) => item.kind === 'agent').length} />}
      </section>

      <section className="signal-ribbon" aria-label="今日治理摘要">
        {canManageIterations ? <div><span className="ribbon-icon violet"><Sparkles size={18} /></span><p>待我裁决<strong>{pending.length}</strong></p><small>较昨日 +2</small></div> : <div><span className="ribbon-icon violet"><Sparkles size={18} /></span><p>{role === 'leader' ? '使用视图' : '个人记忆文档'}<strong>{role === 'leader' ? '只读' : memories.filter((m) => m.active).length}</strong></p><small>{role === 'leader' ? '查看个人使用情况' : '进入记忆与文档继续处理'}</small></div>}
        <div><span className="ribbon-icon blue"><Code2 size={18} /></span><p>我负责的资产<strong>{assets.length}</strong></p><small>{assets.filter((a) => a.health === 'healthy').length} 个状态健康</small></div>
        <div><span className="ribbon-icon green"><CheckCircle2 size={18} /></span><p>已生效记忆<strong>{memories.filter((m) => m.active).length}</strong></p><small>带给 2 个 Agent</small></div>
        <div><span className="ribbon-icon orange"><Clock3 size={18} /></span><p>夜间采集会话<strong>1,854</strong></p><small>03:33 完成</small></div>
      </section>

      <section className="panel workbench-panel">
        <p className="sr-only" aria-live="polite" aria-atomic="true">{acknowledgementMessage}</p>
        <div className="page-tabs" role="tablist">
          <button ref={actionTabRef} id="workbench-tab-action" role="tab" aria-selected={workbenchTab === 'action'} aria-controls="workbench-panel-action" tabIndex={workbenchTab === 'action' ? 0 : -1} className={workbenchTab === 'action' ? 'active' : ''} onClick={() => setWorkbenchTab('action')} onKeyDown={handleWorkbenchTabKeyDown}>待我处理<span>{actionPendingCount}</span></button>
          <button ref={noticeTabRef} id="workbench-tab-notice" role="tab" aria-selected={workbenchTab === 'notice'} aria-controls="workbench-panel-notice" tabIndex={workbenchTab === 'notice' ? 0 : -1} className={workbenchTab === 'notice' ? 'active' : ''} onClick={() => setWorkbenchTab('notice')} onKeyDown={handleWorkbenchTabKeyDown}>变化与告知<span>{noticePendingCount}</span></button>
        </div>
        {(['action', 'notice'] as const).map((kind) => {
          const panelItems = visibleWorkbenchItems(workbenchItems, role, kind)
          const panelPendingItems = panelItems.filter(isPending)
          const panelCompletedItems = panelItems.filter((item) => !isPending(item))
          return (
            <div key={kind} className="workbench-tabpanel" id={`workbench-panel-${kind}`} role="tabpanel" aria-labelledby={`workbench-tab-${kind}`} hidden={workbenchTab !== kind}>
              <div className="workbench-list">
                {panelPendingItems.map((item) => <WorkbenchItemCard key={item.id} item={item} onAcknowledge={handleAcknowledge} />)}
                {panelPendingItems.length === 0 && <div className="empty-state"><strong>当前没有未处理事项</strong><p>{roleProfile.name} 的这一队列已经清空。</p></div>}
              </div>
              {panelCompletedItems.length > 0 && <details className="acknowledged-items"><summary>查看{kind === 'action' ? '已处理' : '已确认'} {panelCompletedItems.length} 条</summary><div className="workbench-list">{panelCompletedItems.map((item) => <WorkbenchItemCard key={item.id} item={item} onAcknowledge={handleAcknowledge} />)}</div></details>}
            </div>
          )
        })}
      </section>

      <div className={`overview-grid${canManageIterations ? '' : ' without-candidates'}`}>
        {canManageIterations && <section className="panel candidates-panel">
          <div className="panel-heading"><div><h2>今晨新候选</h2><p>按证据强度与影响范围排序</p></div><button className="text-link" onClick={() => navigate('/iterations')}>全部候选<ArrowRight size={15} /></button></div>
          <div className="candidate-list">{pending.slice(0, 3).map((candidate) => <CandidateCard key={candidate.id} candidate={candidate} compact />)}</div>
          {!pending.length && <div className="empty-state"><CheckCircle2 size={28} /><strong>今日候选已全部处理</strong><p>新的候选会在明晨夜间任务后出现。</p></div>}
        </section>}

        <section className="panel night-mini-panel">
          <div className="panel-heading"><div><h2>昨夜星轨</h2><p>9 个环节 · 06:30 完成</p></div><span className="status-pill success"><span />运行正常</span></div>
          <div className="mini-timeline">
            {nightTasks.filter((_, index) => [0, 1, 3, 5, 8].includes(index)).map((task) => <button key={task.key} onClick={() => navigate(`/night?task=${task.key}`)}><time>{task.time}</time><span className={`timeline-node ${task.status}`} /><div><strong>{task.name}</strong><small>{task.output}</small></div><ChevronRight size={15} /></button>)}
          </div>
          <div className="night-note"><ShieldCheck size={16} /><span>自动任务只生成候选，不会直接改写你的资产。</span></div>
        </section>
      </div>

      <section className="panel asset-pulse-panel">
        <div className="panel-heading"><div><h2>资产脉搏</h2><p>需要关注的资产与最近变化</p></div><button className="text-link" onClick={() => navigate('/assets')}>管理我的资产<ArrowRight size={15} /></button></div>
        <div className="asset-pulse-grid">
          {assets.slice(0, 3).map((asset) => <button className="asset-pulse-item" key={asset.id} onClick={() => navigate(`/assets?open=${asset.id}`)}><span className={`asset-symbol ${asset.kind}`}><Database size={18} /></span><div><strong>{asset.name}</strong><small>{asset.scope} · {asset.version}</small></div><span className={`health-text ${asset.health}`}>{asset.health === 'healthy' ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}{asset.health === 'healthy' ? '健康' : asset.health === 'draft' ? '有草稿' : `${asset.errors} 个待修复`}</span></button>)}
        </div>
      </section>
    </div>
  )
}
