import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { BarChart3, Bell, Bot, ChevronDown, CircleHelp, Command, Database, GitPullRequestArrow, LayoutDashboard, Menu, MoonStar, Network, Search, Settings2, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { StarMark } from './Brand'
import CandidateDrawer from './CandidateDrawer'
import FanoutDialog from './FanoutDialog'
import RoleSwitcher from './RoleSwitcher'
import { canAccess, navigationFor } from '@/domain/roles'
import { acknowledgementFor, visibleWorkbenchItems } from '@/domain/workbench'
import { useApp } from '@/store'

const AVAILABLE_ROUTES = ['/', '/iterations', '/memory', '/assets', '/distribution', '/agent-studio', '/usage', '/night']

const NAV_ICONS: Record<string, typeof LayoutDashboard> = {
  '/': LayoutDashboard,
  '/iterations': GitPullRequestArrow,
  '/memory': Sparkles,
  '/assets': Database,
  '/distribution': Network,
  '/agent-studio': Bot,
  '/usage': BarChart3,
  '/night': MoonStar,
}

const pageNames: Record<string, string> = {
  '/': '星轨总览', '/iterations': '迭代中心', '/memory': '记忆与文档', '/assets': '资产中心', '/distribution': '授权与分发', '/agent-studio': 'Agent 工作室', '/usage': '使用情况', '/night': '夜间观测',
}

export default function Layout() {
  const { candidates, assets, openCandidate, role, roleProfile, workbenchItems } = useApp()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const canManageIterations = canAccess(role, 'iteration:manage', { isOwner: true })
  const pending = candidates.filter((item) => item.status === 'pending').length
  const navigation = navigationFor(role).filter((item) => AVAILABLE_ROUTES.includes(item.to))
  const unreadNotices = visibleWorkbenchItems(workbenchItems, role, 'notice')
    .filter((item) => !acknowledgementFor(item, roleProfile.employeeId))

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
    ...(canManageIterations ? candidates.filter((item) => `${item.title}${item.asset}`.toLowerCase().includes(search.toLowerCase())).slice(0, 4).map((item) => ({ id: item.id, title: item.title, meta: `候选 · ${item.asset}`, action: () => openCandidate(item) })) : []),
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
          {navigation.map((item) => {
            const Icon = NAV_ICONS[item.to] ?? LayoutDashboard
            return <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={() => setMobileOpen(false)} className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}><Icon size={18} strokeWidth={1.8} /><span>{item.label}</span>{item.to === '/iterations' && pending > 0 && <b>{pending}</b>}</NavLink>
          })}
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
              <input ref={inputRef} value={search} onChange={(event) => setSearch(event.target.value)} onFocus={() => setSearchFocused(true)} onBlur={() => window.setTimeout(() => setSearchFocused(false), 160)} placeholder={canManageIterations ? '搜索资产、候选或会话…' : '搜索资产或会话…'} aria-label="全局搜索" />
              {search ? <button onClick={() => setSearch('')} aria-label="清空搜索"><X size={14} /></button> : <kbd>/</kbd>}
              {searchFocused && search && <div className="search-results">{searchResults.length ? searchResults.map((result) => <button key={result.id} onMouseDown={(event) => event.preventDefault()} onClick={() => { result.action(); setSearch('') }}><span>{result.title}</span><small>{result.meta}</small></button>) : <div className="search-empty">没有匹配结果，试试 Skill 名称</div>}</div>}
            </div>
            <span className="demo-badge">演示数据</span>
            <div className="popover-anchor">
              <button className="icon-button notification-button" aria-label="通知" aria-expanded={notificationsOpen} onClick={() => { setNotificationsOpen(!notificationsOpen); setProfileOpen(false) }}><Bell size={19} />{unreadNotices.length > 0 && <i />}</button>
              {notificationsOpen && <div className="header-popover notifications">
                <div className="popover-title">星轮来信<span>{unreadNotices.length} 条新消息</span></div>
                {unreadNotices.map((item) => <button key={item.id} onClick={() => { navigate(item.route); setNotificationsOpen(false) }}><Sparkles size={17} /><div><strong>{item.title}</strong><p>{item.description}</p><small>{item.createdAt}</small></div></button>)}
                {!unreadNotices.length && <div className="search-empty">当前没有新消息</div>}
              </div>}
            </div>
            <RoleSwitcher />
            <div className="popover-anchor">
              <button className="profile-button" onClick={() => { setProfileOpen(!profileOpen); setNotificationsOpen(false) }} aria-expanded={profileOpen}><span className="avatar">{roleProfile.name.slice(0, 1)}</span><span className="profile-copy"><strong>{roleProfile.name}</strong><small>{roleProfile.description}</small></span><ChevronDown size={14} /></button>
              {profileOpen && <div className="header-popover profile-menu"><div><strong>{roleProfile.name} · {roleProfile.employeeId}</strong><span>{roleProfile.description}</span></div><button onClick={() => { navigate('/agent-studio'); setProfileOpen(false) }}><Settings2 size={16} />个人 Agent 设置</button><button onClick={() => toast.info('演示空间使用模拟身份，无需退出登录')}><Command size={16} />当前为演示身份</button></div>}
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
