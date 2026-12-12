import type { Asset, Candidate, MemoryEntry } from '../types.ts'
import { canAccess, type UserRole } from './roles.ts'

export const DEFAULT_OWNER_EMPLOYEE_ID = 'E925085'

export interface AccessPrincipal {
  role: UserRole
  employeeId: string
}

interface OwnedObject {
  ownerEmployeeId?: string
}

export function ownerEmployeeIdFor(item: OwnedObject): string {
  return item.ownerEmployeeId ?? DEFAULT_OWNER_EMPLOYEE_ID
}

function isPersonalAsset(asset: Asset): boolean {
  return asset.scope.includes('个人')
}

function isRdAsset(asset: Asset): boolean {
  return asset.scope.includes('RD')
}

function owns(principal: AccessPrincipal, item: OwnedObject): boolean {
  return ownerEmployeeIdFor(item) === principal.employeeId
}

export function visibleAssets(items: Asset[], principal: AccessPrincipal): Asset[] {
  if (principal.role === 'admin') return items
  if (principal.role === 'leader') return items.filter(isRdAsset)
  if (principal.role === 'user') return items.filter((item) => owns(principal, item) && isPersonalAsset(item))
  return items.filter((item) => owns(principal, item))
}

export function visibleCandidates(items: Candidate[], principal: AccessPrincipal): Candidate[] {
  if (principal.role === 'admin') return items
  if (principal.role === 'leader') return []
  if (principal.role === 'user') return items.filter((item) => owns(principal, item) && item.kind === 'memory')
  return items.filter((item) => owns(principal, item))
}

export function visibleMemories(items: MemoryEntry[], principal: AccessPrincipal): MemoryEntry[] {
  if (principal.role === 'admin') return items
  if (principal.role === 'leader') return []
  return items.filter((item) => owns(principal, item))
}

export function canUpdateAsset(principal: AccessPrincipal, asset: Asset): boolean {
  if (principal.role === 'admin') return true
  if (principal.role === 'leader') return false
  if (principal.role === 'user') return owns(principal, asset) && isPersonalAsset(asset)
  return owns(principal, asset)
}

export function canDecideCandidate(principal: AccessPrincipal, candidate: Candidate): boolean {
  if (principal.role === 'admin') return true
  if (principal.role === 'leader') return false
  if (principal.role === 'user') return owns(principal, candidate) && candidate.kind === 'memory'
  return owns(principal, candidate)
}

export function canManageIteration(principal: AccessPrincipal, asset: Asset): boolean {
  return (principal.role === 'owner' || principal.role === 'admin')
    && canAccess(principal.role, 'iteration:manage')
    && canUpdateAsset(principal, asset)
}

export function canWriteMemory(principal: AccessPrincipal, memory: MemoryEntry): boolean {
  return canAccess(principal.role, 'personal:write') && owns(principal, memory)
}

export function canManageDistribution(principal: AccessPrincipal): boolean {
  return canAccess(principal.role, 'distribution:manage')
}
