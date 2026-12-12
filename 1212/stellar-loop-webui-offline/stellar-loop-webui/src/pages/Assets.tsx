import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import {
  ArrowRight,
  Bot,
  Box,
  CheckCircle2,
  CircleAlert,
  ClipboardList,
  Code2,
  Database,
  FileCode2,
  GitBranch,
  GitPullRequestArrow,
  History,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import AssetAuditPanel from '@/components/assets/AssetAuditPanel'
import AssetContentPanel from '@/components/assets/AssetContentPanel'
import AssetVersionsPanel from '@/components/assets/AssetVersionsPanel'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { canManageDistribution, canManageIteration, canUpdateAsset, type AccessPrincipal } from '@/domain/access'
import { useApp } from '@/store'
import type { Asset } from '@/types'

const assetTabs = [
  { id: 'overview', label: '概览', icon: Database },
  { id: 'content', label: '正文', icon: FileCode2 },
  { id: 'versions', label: '版本', icon: History },
  { id: 'usage', label: '使用信号', icon: GitBranch },
  { id: 'audit', label: '变更审计', icon: ClipboardList },
] as const

type AssetDrawerTab = (typeof assetTabs)[number]['id']

export default function Assets() {
  const {
    assets,
    assetVersions,
    candidates,
    createManualIteration,
    openCandidate,
    openFanout,
    distributionSkills,
    role,
    roleProfile,
  } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const [kind, setKind] = useState<'all' | 'skill' | 'agent'>('all')
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<AssetDrawerTab>('overview')
  const [iterationMode, setIterationMode] = useState(false)
  const [goal, setGoal] = useState('')
  const [change, setChange] = useState('')
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const selected = assets.find((asset) => asset.id === searchParams.get('open')) ?? null
  const selectedCurrentVersion = selected
    ? assetVersions.find((version) => version.assetId === selected.id && version.status === 'current')
    : undefined
  const principal: AccessPrincipal = { role, employeeId: roleProfile.employeeId }
  const canEditSelected = selected ? canUpdateAsset(principal, selected) : false
  const canIterateSelected = selected ? canManageIteration(principal, selected) : false
  const canDistribute = canManageDistribution(principal)

  const filtered = useMemo(() => assets.filter((asset) => (kind === 'all' || asset.kind === kind) && `${asset.name}${asset.description}`.toLowerCase().includes(query.toLowerCase())), [assets, kind, query])

  const close = () => {
    setSearchParams({})
    setIterationMode(false)
  }
  const open = (asset: Asset) => {
    setSearchParams({ open: asset.id })
    setTab('overview')
    setIterationMode(false)
  }
  const activateTab = (nextTab: AssetDrawerTab) => {
    setTab(nextTab)
    const nextIndex = assetTabs.findIndex((item) => item.id === nextTab)
    requestAnimationFrame(() => tabRefs.current[nextIndex]?.focus())
  }
  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | undefined
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = assetTabs.length - 1
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + assetTabs.length) % assetTabs.length
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % assetTabs.length
    if (nextIndex === undefined) return
    event.preventDefault()
    activateTab(assetTabs[nextIndex].id)
  }
  const handleCommitted = () => {
    if (!selected) return
    activateTab('versions')
  }
  const createIteration = () => {
    if (!selected || !goal.trim() || !change.trim()) { toast.error('请补充迭代目标和验收标准'); return }
    if (!canIterateSelected) { toast.error('当前角色无权为此资产创建迭代'); return }
    const created = createManualIteration({ kind: selected.kind, asset: selected.name, summary: goal, after: change })
    if (!created) { toast.error('当前角色无权为此资产创建迭代'); return }
    close()
    toast.success('已从当前资产创建迭代')
    openCandidate(created)
  }
  const distributeSkill = (asset: Asset) => {
    if (!canDistribute) return
    const base = distributionSkills.find((skill) => skill.name === asset.name) ?? distributionSkills[1]
    openFanout({ ...base, id: base.name === asset.name ? base.id : `asset-${asset.id}`, name: asset.name, version: asset.version, sha: asset.sha, mode: asset.scope.includes('RD') ? 'shadow_public' : 'personal_dist', description: '从资产版本发起的用户组分发' })
  }

  return (
    <div className="page assets-page">
      <div className="page-title-row">
        <div>
          <div className="title-with-icon"><Database size={24} /><h1>我的资产</h1></div>
          <p>维护你负责的 Skill 与 Agent，看清版本、健康和每一次变化。正文编辑从资产详情的“正文”Tab 进入。</p>
        </div>
      </div>

      <section className="asset-overview-strip"><div><Box size={20} /><span>我负责的资产</span><strong>{assets.length}</strong></div><div><CheckCircle2 size={20} /><span>状态健康</span><strong>{assets.filter((a) => a.health === 'healthy').length}</strong></div><div><CircleAlert size={20} /><span>有待处理信号</span><strong>{assets.filter((a) => a.health === 'attention').length}</strong></div><div><GitBranch size={20} /><span>近 7 天版本变化</span><strong>8</strong></div></section>

      <section className="panel assets-list-panel">
        <div className="workbench-toolbar"><div className="segmented-control"><button className={kind === 'all' ? 'active' : ''} onClick={() => setKind('all')}>全部资产</button><button className={kind === 'skill' ? 'active' : ''} onClick={() => setKind('skill')}><Code2 size={15} />Skill</button><button className={kind === 'agent' ? 'active' : ''} onClick={() => setKind('agent')}><Bot size={15} />Agent</button></div><div className="small-search"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索名称或说明" aria-label="搜索资产" /></div></div>
        <div className="asset-table" role="table" aria-label="我的资产列表">
          <div className="asset-table-header" role="row"><span>资产</span><span>状态</span><span>近 14 天使用</span><span>版本</span><span>最近变化</span><span /></div>
          {filtered.map((asset) => <button className="asset-row" role="row" key={asset.id} onClick={() => open(asset)}><span className="asset-name-cell"><i className={`asset-symbol ${asset.kind}`}>{asset.kind === 'skill' ? <Code2 size={18} /> : <Bot size={18} />}</i><span><strong>{asset.name}</strong><small>{asset.description}</small></span></span><span><i className={`status-pill ${asset.health === 'healthy' ? 'success' : asset.health === 'draft' ? 'violet' : 'warning'}`}>{asset.health === 'healthy' ? '健康' : asset.health === 'draft' ? '有草稿' : '需关注'}</i></span><span className="usage-cell"><strong>{asset.uses}</strong><small>{asset.errors ? `${asset.errors} 个未修复错误` : '无未修复错误'}</small></span><span className="version-cell"><strong>{asset.version}</strong><small>{asset.sha}</small></span><span className="date-cell">{asset.updatedAt}</span><ArrowRight size={16} /></button>)}
        </div>
        {!filtered.length && <div className="empty-state"><Search size={28} /><strong>没有找到匹配的资产</strong><button className="text-button" onClick={() => { setQuery(''); setKind('all') }}>清除筛选</button></div>}
      </section>

      <Dialog open={Boolean(selected)} onOpenChange={(openState) => !openState && close()}>
        <DialogContent className="asset-dialog !fixed !inset-y-0 !left-auto !right-0 !top-0 !h-[100dvh] !w-[min(720px,100vw)] !max-w-none !translate-x-0 !translate-y-0 !gap-0 !overflow-y-auto !rounded-none !border-y-0 !border-r-0 !p-0" showCloseButton={false}>
          {selected && <>
            <div className="drawer-header"><div className="drawer-heading"><div className="drawer-kicker">{selected.kind === 'skill' ? <Code2 size={15} /> : <Bot size={15} />}{selected.scope}</div><DialogTitle>{selected.name}</DialogTitle><DialogDescription>{selected.version} · {selected.sha}</DialogDescription></div><button className="icon-button" onClick={close} aria-label="关闭资产详情"><X size={20} /></button></div>
            <div className="asset-drawer-body">
              <div className="asset-detail-metrics"><div><span>近 14 天调用</span><strong>{selected.uses}</strong></div><div><span>未修复错误</span><strong>{selected.errors}</strong></div><div><span>待处理候选</span><strong>{candidates.filter((c) => c.asset === selected.name && c.status === 'pending').length}</strong></div></div>

              <div className="drawer-tabs asset-drawer-tabs" role="tablist" aria-label="资产详情">
                {assetTabs.map((item, index) => {
                  const Icon = item.icon
                  return (
                    <button
                      key={item.id}
                      ref={(node) => { tabRefs.current[index] = node }}
                      id={`asset-tab-${selected.id}-${item.id}`}
                      role="tab"
                      aria-selected={tab === item.id}
                      aria-controls={`asset-panel-${selected.id}-${item.id}`}
                      tabIndex={tab === item.id ? 0 : -1}
                      className={tab === item.id ? 'active' : ''}
                      onClick={() => activateTab(item.id)}
                      onKeyDown={(event) => handleTabKeyDown(event, index)}
                    >
                      <Icon size={16} aria-hidden="true" />{item.label}
                    </button>
                  )
                })}
              </div>

              <div className="asset-drawer-tabpanel" id={`asset-panel-${selected.id}-overview`} role="tabpanel" aria-labelledby={`asset-tab-${selected.id}-overview`} hidden={tab !== 'overview'}>
                <div className="asset-overview-content">
                  <section><div className="section-title-line"><h3>资产说明</h3></div><p>{selected.description}</p><small className="asset-overview-source">说明来自当前正文 frontmatter；缺少时保留登记说明。</small></section>
                  <section><h3>登记与状态</h3><dl className="asset-registration-list"><div><dt>Owner 工号</dt><dd>{selected.ownerEmployeeId ?? 'E925085'}</dd></div><div><dt>作用域</dt><dd>{selected.scope}</dd></div><div><dt>健康状态</dt><dd>{selected.health === 'healthy' ? '健康' : selected.health === 'draft' ? '有草稿' : '需关注'}</dd></div><div><dt>当前版本</dt><dd>{selected.version} · <code>{selected.sha}</code></dd></div></dl></section>
                  {selected.skills && <section><h3>技能许可</h3><div className="skill-chip-list">{selected.skills.map((skill) => <span key={skill}><ShieldCheck size={13} />{skill}</span>)}</div></section>}
                  <section><h3>最近迭代</h3>{candidates.filter((c) => c.asset === selected.name).length ? candidates.filter((c) => c.asset === selected.name).map((c) => <button className="related-candidate" key={c.id} onClick={() => openCandidate(c)}><GitPullRequestArrow size={16} /><div><strong>{c.title}</strong><small>{c.createdAt} · {c.source}</small></div><ArrowRight size={15} /></button>) : <p className="muted-copy">暂无待处理候选，可以从真实使用问题出发手动创建。</p>}</section>
                </div>
              </div>

              <div className="asset-drawer-tabpanel" id={`asset-panel-${selected.id}-content`} role="tabpanel" aria-labelledby={`asset-tab-${selected.id}-content`} hidden={tab !== 'content'}>
                {selectedCurrentVersion ? (
                  <AssetContentPanel
                    key={`${selected.id}:${roleProfile.employeeId}`}
                    asset={selected}
                    currentVersion={selectedCurrentVersion}
                    canWrite={canEditSelected}
                    onCommitted={handleCommitted}
                  />
                ) : <div className="asset-stage-note" role="alert"><History size={19} /><div><strong>当前版本正文不可用</strong><p>无法安全读取或写入此资产，请关闭详情后重试。</p></div></div>}
              </div>

              <div className="asset-drawer-tabpanel" id={`asset-panel-${selected.id}-versions`} role="tabpanel" aria-labelledby={`asset-tab-${selected.id}-versions`} hidden={tab !== 'versions'} tabIndex={0}>
                {selectedCurrentVersion ? (
                  <AssetVersionsPanel
                    key={`${selected.id}:${roleProfile.employeeId}`}
                    asset={selected}
                    currentVersion={selectedCurrentVersion}
                    canWrite={canEditSelected}
                  />
                ) : <div className="asset-stage-note" role="alert"><History size={19} /><div><strong>版本记录不可用</strong><p>无法安全读取此资产的版本链，请关闭详情后重试。</p></div></div>}
              </div>

              <div className="asset-drawer-tabpanel" id={`asset-panel-${selected.id}-usage`} role="tabpanel" aria-labelledby={`asset-tab-${selected.id}-usage`} hidden={tab !== 'usage'} tabIndex={0}>
                <div className="usage-signals"><div className="privacy-note"><ShieldCheck size={18} /><div><strong>只归因真正的资产问题</strong><p>已重试、用户中止、依赖缺失与网络超时不计入资产错误。</p></div></div><div className="signal-bars"><div><span>正常完成</span><i><b style={{ width: '88%' }} /></i><strong>88%</strong></div><div><span>重试后恢复</span><i><b style={{ width: '8%' }} /></i><strong>8%</strong></div><div><span>未修复错误</span><i><b className="warn" style={{ width: '4%' }} /></i><strong>4%</strong></div></div></div>
              </div>

              <div className="asset-drawer-tabpanel" id={`asset-panel-${selected.id}-audit`} role="tabpanel" aria-labelledby={`asset-tab-${selected.id}-audit`} hidden={tab !== 'audit'} tabIndex={0}>
                <AssetAuditPanel assetId={selected.id} />
              </div>
            </div>

            <div className="drawer-footer">
              {canEditSelected && tab !== 'content' && <button className="button secondary" onClick={() => activateTab('content')}><FileCode2 size={16} />编辑正文</button>}
              {!canEditSelected && selected.kind === 'skill' && <span className="asset-zip-note">ZIP 上传与封装仅作说明；可在正文 Tab 预览并下载 SKILL.md。</span>}
              {canDistribute && selected.kind === 'skill' && <button className="button secondary" onClick={() => distributeSkill(selected)}><Send size={15} />向用户组分发</button>}
              {selected.kind === 'agent' && (selected.scope.includes('个人') || canDistribute) && <button className="button secondary" onClick={() => navigate(selected.scope.includes('个人') ? '/agent-studio' : '/distribution')}>{selected.scope.includes('个人') ? '打开工作室' : '授权与分发'}</button>}
              {canIterateSelected && <button className="button primary" onClick={() => setIterationMode(true)}><GitPullRequestArrow size={16} />创建迭代</button>}
            </div>
            {iterationMode && canIterateSelected && <div className="inline-iteration-form"><div className="section-title-line"><h3>从 {selected.name} 创建迭代</h3><button className="icon-button" onClick={() => setIterationMode(false)} aria-label="关闭迭代表单"><X size={17} /></button></div><label className="field-label" htmlFor="asset-goal">迭代目标</label><textarea id="asset-goal" className="field-textarea" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="要解决的具体问题" /><label className="field-label" htmlFor="asset-change">修改内容或验收标准</label><textarea id="asset-change" className="field-textarea" value={change} onChange={(e) => setChange(e.target.value)} placeholder="怎样算这次迭代完成" /><button className="button primary" onClick={createIteration}>创建并预览<ArrowRight size={16} /></button></div>}
          </>}
        </DialogContent>
      </Dialog>
    </div>
  )
}
