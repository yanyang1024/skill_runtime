import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { Bell, Bot, ChevronDown, CircleHelp, Command, Database, GitPullRequestArrow, LayoutDashboard, Menu, MoonStar, Network, Search, Settings2, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { StarMark } from './Brand'
import CandidateDrawer from './CandidateDrawer'
import FanoutDialog from './FanoutDialog'
import { useApp } from '@/store'

const navigation = [
  { to: '/', label: '星轨总览', icon: LayoutDashboard },
  { to: '/iterations', label: '迭代中心', icon: GitPullRequestArrow, count: true },
  { to: '/memory', label: '我的记忆', icon: Sparkles },
  { to: '/assets', label: '我的资产', icon: Database },
  { to: '/distribution', label: '授权与分发', icon: Network },
  { to: '/agent-studio', label: 'Agent 工作室', icon: Bot },
  { to: '/night', label: '夜间观测', icon: MoonStar },
]

const pageNames: Record<string, string> = {
  '/': '星轨总览', '/iterations': '迭代中心', '/memory': '我的记忆', '/assets': '我的资产', '/distribution': '授权与分发', '/agent-studio': 'Agent 工作室', '/night': '夜间观测',
}

export default function Layout() {
  const { candidates, assets, openCandidate } = useApp()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const pending = candidates.filter((item) => item.status === 'pending').length

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        event.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const searchResults = search.trim() ? [
    ...candidates.filter((item) => `${item.title}${item.asset}`.toLowerCase().includes(search.toLowerCase())).slice(0, 4).map((item) => ({ id: item.id, title: item.title, meta: `候选 · ${item.asset}`, action: () => openCandidate(item) })),
    ...assets.filter((item) => item.name.toLowerCase().includes(search.toLowerCase())).slice(0, 3).map((item) => ({ id: item.id, title: item.name, meta: `${item.kind === 'skill' ? 'Skill' : 'Agent'} · ${item.version}`, action: () => navigate(`/assets?open=${item.id}`) })),
  ] : []

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">跳到主要内容</a>
      {mobileOpen && <button className="sidebar-scrim" aria-label="关闭导航" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="brand-block">
          <NavLink to="/" className="brand-link" aria-label="星轮首页"><StarMark /><div><strong>星轮</strong><span>STELLAR LOOP</span></div></NavLink>
          <button className="mobile-close icon-button" onClick={() => setMobileOpen(false)} aria-label="关闭导航"><X size={19} /></button>
        </div>
        <div className="workspace-label"><span>个人治理空间</span><ChevronDown size={14} /></div>
        <nav className="main-nav" aria-label="主导航">
          {navigation.map((item) => <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={() => setMobileOpen(false)} className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}><item.icon size={18} strokeWidth={1.8} /><span>{item.label}</span>{item.count && pending > 0 && <b>{pending}</b>}</NavLink>)}
        </nav>
        <div className="sidebar-orbit" aria-hidden="true"><span className="orbit-ring one" /><span className="orbit-ring two" /><span className="orbit-star" /><span className="orbit-dot" /></div>
        <div className="sidebar-bottom">
          <div className="system-state"><span className="status-dot" /><div><strong>夜间引擎运行正常</strong><small>下次运行 · 明天 02:00</small></div></div>
          <button className="nav-item subtle" onClick={() => toast.info('使用 / 快速搜索；Esc 关闭弹层；所有写入均需二次确认。')}><CircleHelp size={18} /><span>帮助与快捷键</span></button>
        </div>
      </aside>

      <div className="main-frame">
        <header className="topbar">
          <div className="topbar-left"><button className="menu-button icon-button" onClick={() => setMobileOpen(true)} aria-label="打开导航"><Menu size={20} /></button><span className="page-breadcrumb">星轮<span>/</span>{pageNames[location.pathname] ?? '工作台'}</span></div>
          <div className="topbar-actions">
            <div className="global-search">
              <Search size={17} />
              <input ref={inputRef} value={search} onChange={(event) => setSearch(event.target.value)} onFocus={() => setSearchFocused(true)} onBlur={() => window.setTimeout(() => setSearchFocused(false), 160)} placeholder="搜索资产、候选或会话…" aria-label="全局搜索" />
              {search ? <button onClick={() => setSearch('')} aria-label="清空搜索"><X size={14} /></button> : <kbd>/</kbd>}
              {searchFocused && search && <div className="search-results">{searchResults.length ? searchResults.map((result) => <button key={result.id} onMouseDown={(event) => event.preventDefault()} onClick={() => { result.action(); setSearch('') }}><span>{result.title}</span><small>{result.meta}</small></button>) : <div className="search-empty">没有匹配结果，试试 Skill 名称</div>}</div>}
            </div>
            <span className="demo-badge">演示数据</span>
            <div className="popover-anchor">
              <button className="icon-button notification-button" aria-label="通知" onClick={() => { setNotificationsOpen(!notificationsOpen); setProfileOpen(false) }}><Bell size={19} /><i /></button>
              {notificationsOpen && <div className="header-popover notifications"><div className="popover-title">星轮来信<span>2 条新消息</span></div><button onClick={() => { navigate('/iterations'); setNotificationsOpen(false) }}><Sparkles size={17} /><div><strong>今晨新增 5 条候选</strong><p>Skill 修复、记忆偏好与 Agent 草稿已就绪</p><small>06:30</small></div></button><button onClick={() => { navigate('/night'); setNotificationsOpen(false) }}><GitPullRequestArrow size={17} /><div><strong>1 个 Skill 复验未通过</strong><p>候选未进入你的裁决队列，无需处理</p><small>04:18</small></div></button></div>}
            </div>
            <div className="popover-anchor">
              <button className="profile-button" onClick={() => { setProfileOpen(!profileOpen); setNotificationsOpen(false) }} aria-expanded={profileOpen}><span className="avatar">林</span><span className="profile-copy"><strong>林默</strong><small>资产 Owner</small></span><ChevronDown size={14} /></button>
              {profileOpen && <div className="header-popover profile-menu"><div><strong>林默 · E925085</strong><span>个人治理空间</span></div><button onClick={() => { navigate('/agent-studio'); setProfileOpen(false) }}><Settings2 size={16} />个人 Agent 设置</button><button onClick={() => toast.info('演示空间使用模拟身份，无需退出登录')}><Command size={16} />当前为演示身份</button></div>}
            </div>
          </div>
        </header>
        <main id="main-content" className="main-content"><Outlet /></main>
      </div>
      <CandidateDrawer />
      <FanoutDialog />
    </div>
  )
}
