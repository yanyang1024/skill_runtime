import type { UserRole } from './roles.ts'

export type WorkbenchAction = 'approve' | 'claim' | 'confirm' | 'rename' | 'missing_skill' | 'verify' | 'fanout_failure'
export type WorkbenchNotice = 'placement' | 'service_actions' | 'registry_sync' | 'delivery' | 'runtime_pending'

interface WorkbenchItemBase {
  id: string
  title: string
  description: string
  roles: UserRole[]
  route: string
  priority?: 'high' | 'normal'
  createdAt: string
}

export interface WorkbenchActionItem extends WorkbenchItemBase {
  kind: 'action'
  action: WorkbenchAction
  targetCandidateId?: string
  resolutions?: Record<string, { at: string }>
  notice?: never
  acks?: never
}

export interface WorkbenchNoticeItem extends WorkbenchItemBase {
  kind: 'notice'
  notice: WorkbenchNotice
  acks?: Record<string, { at: string }>
  action?: never
  targetCandidateId?: never
  resolutions?: never
}

export type WorkbenchItem = WorkbenchActionItem | WorkbenchNoticeItem

export function visibleWorkbenchItems(items: WorkbenchItem[], role: UserRole, kind: WorkbenchItem['kind']): WorkbenchItem[] {
  return items.filter((item) => item.kind === kind && item.roles.includes(role))
}

export function acknowledgementFor(item: WorkbenchItem, employeeId: string): { employeeId: string; at: string } | undefined {
  if (item.kind !== 'notice') return undefined
  const ack = item.acks?.[employeeId]
  return ack ? { employeeId, at: ack.at } : undefined
}

export function acknowledgeItem(items: WorkbenchItem[], id: string, employeeId: string, at: string): WorkbenchItem[] {
  return items.map((item) => item.id === id && item.kind === 'notice'
    ? { ...item, acks: { ...item.acks, [employeeId]: { at } } }
    : item)
}

export function resolutionFor(item: WorkbenchItem, employeeId: string): { employeeId: string; at: string } | undefined {
  if (item.kind !== 'action') return undefined
  const resolution = item.resolutions?.[employeeId]
  return resolution ? { employeeId, at: resolution.at } : undefined
}

export function resolveActionForCandidate(items: WorkbenchItem[], candidateId: string, employeeId: string, at: string): WorkbenchItem[] {
  return items.map((item) => item.kind === 'action' && item.targetCandidateId === candidateId
    ? { ...item, resolutions: { ...item.resolutions, [employeeId]: { at } } }
    : item)
}
