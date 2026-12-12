export type UserRole = 'user' | 'owner' | 'admin' | 'leader'

export type Capability =
  | 'personal:write'
  | 'iteration:manage'
  | 'rd:write'
  | 'distribution:manage'
  | 'leader:dashboard'
  | 'admin:registry'
  | 'admin:people'
  | 'admin:audit'

export interface RoleProfile {
  id: UserRole
  name: string
  employeeId: string
  description: string
}

export interface AccessContext {
  isOwner?: boolean
}

export interface NavigationItem {
  to: string
  label: string
  capability?: Capability
}

export const ROLE_PROFILES: RoleProfile[] = [
  { id: 'owner', name: '林默', employeeId: 'E925085', description: '资产 Owner' },
  { id: 'admin', name: '周岚', employeeId: 'E900001', description: '平台管理员' },
  { id: 'leader', name: '顾远', employeeId: 'E800001', description: '领导只读视图' },
  { id: 'user', name: '陈晨', employeeId: 'E920031', description: '普通用户' },
]

const BASE: Capability[] = ['personal:write']
const OWNER: Capability[] = [...BASE, 'iteration:manage', 'rd:write', 'distribution:manage', 'admin:audit']
const ADMIN: Capability[] = [...OWNER, 'admin:registry', 'admin:people']
const LEADER: Capability[] = ['leader:dashboard']
const ROLE_CAPABILITIES: Record<UserRole, Capability[]> = {
  user: BASE,
  owner: OWNER,
  admin: ADMIN,
  leader: LEADER,
}

export function capabilitiesFor(role: UserRole): Capability[] {
  return [...ROLE_CAPABILITIES[role]]
}

export function canAccess(role: UserRole, capability: Capability, context: AccessContext = {}): boolean {
  if (!ROLE_CAPABILITIES[role].includes(capability)) return false
  if (role === 'owner' && capability === 'rd:write') return context.isOwner === true
  return true
}

export const NAV_ITEMS: NavigationItem[] = [
  { to: '/', label: '星轨总览' },
  { to: '/iterations', label: '迭代中心', capability: 'iteration:manage' },
  { to: '/memory', label: '记忆与文档' },
  { to: '/assets', label: '资产中心' },
  { to: '/distribution', label: '授权与分发', capability: 'distribution:manage' },
  { to: '/agent-studio', label: 'Agent 工作室' },
  { to: '/usage', label: '使用情况' },
  { to: '/night', label: '夜间观测' },
  { to: '/registry', label: 'RD 资产与快照', capability: 'admin:registry' },
  { to: '/people', label: '个人治理检索', capability: 'admin:people' },
  { to: '/audit', label: '操作流水', capability: 'admin:audit' },
]

export function navigationFor(role: UserRole): NavigationItem[] {
  return NAV_ITEMS.filter((item) => !item.capability || canAccess(role, item.capability, { isOwner: true }))
}
