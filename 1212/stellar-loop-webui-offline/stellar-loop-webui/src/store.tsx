import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { initialAssets, initialCandidates, initialMemories } from './data'
import { baseMembers, initialDistributionSkills, initialDistributionTasks } from './distribution-data'
import {
  canDecideCandidate,
  canManageDistribution,
  canManageIteration,
  canWriteMemory,
  ownerEmployeeIdFor,
  visibleAssets,
  visibleCandidates,
  visibleMemories,
  type AccessPrincipal,
} from './domain/access'
import {
  currentAssetVersion,
  descriptionFromContent,
  type AssetAudit,
  type AssetDraft,
  type AssetValidation,
  type AssetVersion,
} from './domain/assetContent'
import {
  reviewAssetVersion,
  submitAssetVersion,
  type AssetVersionState,
  type AssetWriteResult,
  type ReviewAssetVersionInput,
  type SubmitAssetVersionInput,
} from './domain/assetWorkflow'
import { applyCandidateDecision } from './domain/candidates'
import { canAccess, ROLE_PROFILES, type UserRole } from './domain/roles'
import { acknowledgeItem, resolveActionForCandidate, type WorkbenchItem } from './domain/workbench'
import { createInitialAssetVersionState } from './mock/assetContent'
import { initialWorkbenchItems } from './mock/workbench'
import { rebaseAssetDraftState, saveAssetDraftState, transactAssetWrite, validateAssetDraftState } from './store/assetContentState'
import type { Asset, Candidate, DistributionTask, FanoutScope, FanoutSkill, MemoryEntry } from './types'

interface ManualIterationInput {
  kind: 'skill' | 'agent'
  asset: string
  summary: string
  after: string
}

interface AppContextValue {
  role: UserRole
  roleProfile: (typeof ROLE_PROFILES)[number]
  setRole: (role: UserRole) => void
  workbenchItems: WorkbenchItem[]
  acknowledgeWorkbench: (id: string) => void
  candidates: Candidate[]
  activeCandidate: Candidate | null
  openCandidate: (candidate: Candidate) => void
  closeCandidate: () => void
  decideCandidate: (id: string, status: 'accepted' | 'dismissed', summary?: string) => boolean
  createManualIteration: (input: ManualIterationInput) => Candidate | null
  assets: Asset[]
  assetVersions: AssetVersion[]
  assetDrafts: AssetDraft[]
  assetAudits: AssetAudit[]
  saveAssetDraft: (assetId: string, content: string, saved: boolean) => AssetDraft | null
  rebaseAssetDraft: (assetId: string, content: string) => AssetDraft | null
  validateAssetDraft: (assetId: string, content: string) => AssetValidation | null
  submitAssetContent: (input: Omit<SubmitAssetVersionInput, 'asset' | 'principal' | 'now' | 'requestId'>) => AssetWriteResult
  reviewAsset: (input: Omit<ReviewAssetVersionInput, 'principal' | 'now' | 'requestId'>) => AssetWriteResult
  memories: MemoryEntry[]
  addMemory: (text: string, kind: MemoryEntry['kind'], scope: string) => void
  updateMemory: (id: string, text: string) => void
  toggleMemory: (id: string) => void
  distributionSkills: FanoutSkill[]
  activeFanout: FanoutSkill | null
  openFanout: (skill: FanoutSkill) => void
  closeFanout: () => void
  completeFanout: (skillId: string, scope: FanoutScope) => string
  distributionTasks: DistributionTask[]
  allowedUsers: string[]
  updateAllowedUsers: (users: string[]) => void
}

const AppContext = createContext<AppContextValue | null>(null)

function dateParts(date: Date) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  return {
    year: Number(value('year')),
    month: Number(value('month')),
    day: Number(value('day')),
    time: `${value('hour').padStart(2, '0')}:${value('minute').padStart(2, '0')}`,
  }
}

function formatAssetUpdatedAt(createdAt: string): string {
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return createdAt
  const target = dateParts(date)
  const today = dateParts(new Date())
  const targetDay = Date.UTC(target.year, target.month - 1, target.day)
  const todayDay = Date.UTC(today.year, today.month - 1, today.day)
  const daysAgo = Math.round((todayDay - targetDay) / 86_400_000)
  if (daysAgo === 0) return `今天 ${target.time}`
  if (daysAgo === 1) return `昨天 ${target.time}`
  return `${target.month} 月 ${target.day} 日`
}

function projectAssetMetadata(assets: Asset[], versions: AssetVersion[]): Asset[] {
  return assets.map((asset) => {
    const current = currentAssetVersion(versions, asset.id)
    if (!current) return asset
    return {
      ...asset,
      description: descriptionFromContent(current.content, asset.description),
      version: current.version,
      sha: current.sha,
      updatedAt: formatAssetUpdatedAt(current.createdAt),
    }
  })
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [role, setRoleState] = useState<UserRole>('owner')
  const [workbenchItems, setWorkbenchItems] = useState<WorkbenchItem[]>(initialWorkbenchItems)
  const [candidateItems, setCandidateItems] = useState<Candidate[]>(initialCandidates)
  const candidateItemsRef = useRef(candidateItems)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [assetVersionState, setAssetVersionState] = useState<AssetVersionState>(() => createInitialAssetVersionState(initialAssets))
  const assetVersionStateRef = useRef(assetVersionState)
  const [assetDraftItems, setAssetDraftItems] = useState<AssetDraft[]>([])
  const assetDraftItemsRef = useRef(assetDraftItems)
  const assetRequestCounterRef = useRef(0)
  const [memoryItems, setMemoryItems] = useState<MemoryEntry[]>(initialMemories)
  const [distributionSkills, setDistributionSkills] = useState<FanoutSkill[]>(initialDistributionSkills)
  const [activeFanout, setActiveFanout] = useState<FanoutSkill | null>(null)
  const [distributionTasks, setDistributionTasks] = useState<DistributionTask[]>(initialDistributionTasks)
  const [allowedUsers, setAllowedUsers] = useState<string[]>(baseMembers.map((member) => member.id))

  const roleProfile = ROLE_PROFILES.find((profile) => profile.id === role) ?? ROLE_PROFILES[0]
  const principal = useMemo<AccessPrincipal>(() => ({ role, employeeId: roleProfile.employeeId }), [role, roleProfile.employeeId])
  const principalRef = useRef(principal)
  const assetItems = useMemo(() => projectAssetMetadata(initialAssets, assetVersionState.versions), [assetVersionState.versions])
  const assets = useMemo(() => visibleAssets(assetItems, principal), [assetItems, principal])
  const visibleAssetIds = useMemo(() => new Set(assets.map((asset) => asset.id)), [assets])
  const assetVersions = useMemo(() => assetVersionState.versions.filter((version) => visibleAssetIds.has(version.assetId)), [assetVersionState.versions, visibleAssetIds])
  const assetAudits = useMemo(() => assetVersionState.audits.filter((audit) => visibleAssetIds.has(audit.assetId)), [assetVersionState.audits, visibleAssetIds])
  const assetDrafts = useMemo(() => assetDraftItems.filter((draft) => draft.employeeId === principal.employeeId && visibleAssetIds.has(draft.assetId)), [assetDraftItems, principal.employeeId, visibleAssetIds])
  const candidates = useMemo(() => visibleCandidates(candidateItems, principal), [candidateItems, principal])
  const memories = useMemo(() => visibleMemories(memoryItems, principal), [memoryItems, principal])
  const activeCandidate = candidates.find((item) => item.id === activeId && canDecideCandidate(principal, item)) ?? null
  const visibleActiveFanout = canManageDistribution(principal) ? activeFanout : null

  const setRole = useCallback((nextRole: UserRole) => {
    const nextProfile = ROLE_PROFILES.find((profile) => profile.id === nextRole) ?? ROLE_PROFILES[0]
    principalRef.current = { role: nextRole, employeeId: nextProfile.employeeId }
    setActiveId(null)
    setActiveFanout(null)
    setRoleState(nextRole)
  }, [])

  const acknowledgeWorkbench = useCallback((id: string) => {
    const at = new Date().toISOString()
    setWorkbenchItems((items) => {
      const currentPrincipal = principalRef.current
      const target = items.find((item) => item.id === id)
      if (!target || target.kind !== 'notice' || !target.roles.includes(currentPrincipal.role)) return items
      return acknowledgeItem(items, id, currentPrincipal.employeeId, at)
    })
  }, [])

  const nextAssetRequestId = useCallback(() => {
    assetRequestCounterRef.current += 1
    return `RQ-ASSET-${assetRequestCounterRef.current.toString().padStart(6, '0')}`
  }, [])

  const saveAssetDraft = useCallback((assetId: string, content: string, saved: boolean): AssetDraft | null => {
    const state = assetVersionStateRef.current
    const now = new Date().toISOString()
    const requestId = saved ? nextAssetRequestId() : undefined
    const result = saveAssetDraftState(
      assetDraftItemsRef.current,
      state,
      projectAssetMetadata(initialAssets, state.versions),
      principalRef.current,
      assetId,
      content,
      saved,
      now,
      requestId,
    )
    if (!result) return null
    assetDraftItemsRef.current = result.drafts
    setAssetDraftItems(result.drafts)
    if (result.state !== state) {
      assetVersionStateRef.current = result.state
      setAssetVersionState(result.state)
    }
    return result.draft
  }, [nextAssetRequestId])

  const rebaseAssetDraft = useCallback((assetId: string, content: string): AssetDraft | null => {
    const state = assetVersionStateRef.current
    const result = rebaseAssetDraftState(
      assetDraftItemsRef.current,
      state,
      projectAssetMetadata(initialAssets, state.versions),
      principalRef.current,
      assetId,
      content,
      new Date().toISOString(),
    )
    if (!result) return null
    assetDraftItemsRef.current = result.drafts
    setAssetDraftItems(result.drafts)
    return result.draft
  }, [])

  const validateAssetDraft = useCallback((assetId: string, content: string): AssetValidation | null => {
    const state = assetVersionStateRef.current
    const result = validateAssetDraftState(
      assetDraftItemsRef.current,
      projectAssetMetadata(initialAssets, state.versions),
      principalRef.current,
      assetId,
      content,
      new Date().toISOString(),
    )
    if (!result) return null
    assetDraftItemsRef.current = result.drafts
    setAssetDraftItems(result.drafts)
    return result.validation
  }, [])

  const submitAssetContent = useCallback((input: Omit<SubmitAssetVersionInput, 'asset' | 'principal' | 'now' | 'requestId'>): AssetWriteResult => {
    const requestId = nextAssetRequestId()
    const principal = principalRef.current
    const now = new Date().toISOString()
    const state = assetVersionStateRef.current
    const baseVersion = state.versions.find((version) => version.id === input.baseVersionId)
    const asset = projectAssetMetadata(initialAssets, state.versions).find((item) => item.id === baseVersion?.assetId)
    const transaction = transactAssetWrite(state, initialAssets, principal, (latest) => {
      if (!asset) return { ok: false, error: 'not_found', requestId, state: latest }
      return submitAssetVersion(latest, {
        ...input,
        asset,
        principal,
        now,
        requestId,
      })
    }, { assetId: asset?.id, operation: 'submit', now, requestId })
    let rebased: ReturnType<typeof rebaseAssetDraftState> = null
    if (transaction.result.ok) {
      rebased = rebaseAssetDraftState(
        assetDraftItemsRef.current,
        transaction.nextState,
        projectAssetMetadata(initialAssets, transaction.nextState.versions),
        principal,
        transaction.result.version.assetId,
        transaction.result.version.content,
        now,
      )
      if (rebased) assetDraftItemsRef.current = rebased.drafts
    }
    assetVersionStateRef.current = transaction.nextState
    setAssetVersionState(transaction.nextState)
    if (rebased) setAssetDraftItems(rebased.drafts)
    return transaction.result
  }, [nextAssetRequestId])

  const reviewAsset = useCallback((input: Omit<ReviewAssetVersionInput, 'principal' | 'now' | 'requestId'>): AssetWriteResult => {
    const requestId = nextAssetRequestId()
    const principal = principalRef.current
    const now = new Date().toISOString()
    const state = assetVersionStateRef.current
    const target = state.versions.find((version) => version.id === input.versionId)
    const transaction = transactAssetWrite(state, initialAssets, principal, (latest) =>
      reviewAssetVersion(latest, {
        ...input,
        principal,
        now,
        requestId,
      }), { assetId: target?.assetId, operation: 'review', now, requestId })
    assetVersionStateRef.current = transaction.nextState
    setAssetVersionState(transaction.nextState)
    return transaction.result
  }, [nextAssetRequestId])

  const value = useMemo<AppContextValue>(() => ({
    role,
    roleProfile,
    setRole,
    workbenchItems,
    acknowledgeWorkbench,
    candidates,
    activeCandidate,
    assets,
    assetVersions,
    assetDrafts,
    assetAudits,
    saveAssetDraft,
    rebaseAssetDraft,
    validateAssetDraft,
    submitAssetContent,
    reviewAsset,
    memories,
    distributionSkills,
    activeFanout: visibleActiveFanout,
    distributionTasks,
    allowedUsers,
    openCandidate: (candidate) => {
      const target = candidateItemsRef.current.find((item) => item.id === candidate.id)
      setActiveId(target && canDecideCandidate(principalRef.current, target) ? target.id : null)
    },
    closeCandidate: () => setActiveId(null),
    decideCandidate: (id, status, summary) => {
      const currentPrincipal = principalRef.current
      const currentCandidates = candidateItemsRef.current
      const target = currentCandidates.find((item) => item.id === id)
      if (!target || !canDecideCandidate(currentPrincipal, target)) {
        setActiveId(null)
        return false
      }
      const nextSummary = summary || target.summary
      const at = new Date().toISOString()
      const nextCandidates = applyCandidateDecision(currentCandidates, id, status, nextSummary)
      candidateItemsRef.current = nextCandidates
      setCandidateItems(nextCandidates)
      setWorkbenchItems((items) => resolveActionForCandidate(items, id, currentPrincipal.employeeId, at))
      if (target.kind === 'memory' && status === 'accepted') {
        const candidateOwner = ownerEmployeeIdFor(target)
        setMemoryItems((items) => items.some((memory) => ownerEmployeeIdFor(memory) === candidateOwner && memory.text === nextSummary) ? items : [{
          id: `m${Date.now()}`, text: nextSummary, kind: '偏好', scope: '全部 Agent', source: '从候选采纳', active: true, updatedAt: '刚刚', ownerEmployeeId: candidateOwner,
        }, ...items])
      }
      return true
    },
    createManualIteration: (input) => {
      const targetAsset = assetItems.find((item) => item.name === input.asset)
      if (!targetAsset || !canManageIteration(principalRef.current, targetAsset)) return null
      const candidate: Candidate = {
        id: `MN-${Date.now().toString().slice(-6)}`, kind: input.kind, title: `手动迭代 · ${input.asset}`, asset: input.asset,
        summary: input.summary, source: 'Owner 手动创建', createdAt: '刚刚', confidence: '高', status: 'pending',
        evidence: [{ label: 'Owner 补充', detail: input.summary, meta: '手动迭代说明' }],
        metrics: [{ label: '迭代方式', value: '手动' }, { label: '当前阶段', value: '待修改' }], before: '当前线上版本', after: input.after,
        ownerEmployeeId: ownerEmployeeIdFor(targetAsset),
      }
      const nextCandidates = [candidate, ...candidateItemsRef.current]
      candidateItemsRef.current = nextCandidates
      setCandidateItems(nextCandidates)
      return candidate
    },
    addMemory: (text, kind, scope) => {
      const currentPrincipal = principalRef.current
      if (!canAccess(currentPrincipal.role, 'personal:write')) return
      setMemoryItems((items) => [{ id: `m${Date.now()}`, text, kind, scope, source: '手动添加', active: true, updatedAt: '刚刚', ownerEmployeeId: currentPrincipal.employeeId }, ...items])
    },
    updateMemory: (id, text) => {
      const target = memoryItems.find((item) => item.id === id)
      if (!target || !canWriteMemory(principalRef.current, target)) return
      setMemoryItems((items) => items.map((item) => item.id === id ? { ...item, text, updatedAt: '刚刚' } : item))
    },
    toggleMemory: (id) => {
      const target = memoryItems.find((item) => item.id === id)
      if (!target || !canWriteMemory(principalRef.current, target)) return
      setMemoryItems((items) => items.map((item) => item.id === id ? { ...item, active: !item.active } : item))
    },
    openFanout: (skill) => {
      if (!canManageDistribution(principalRef.current)) {
        setActiveFanout(null)
        return
      }
      setActiveFanout(skill)
    },
    closeFanout: () => setActiveFanout(null),
    completeFanout: (skillId, scope) => {
      if (!canManageDistribution(principalRef.current)) return ''
      const skill = distributionSkills.find((item) => item.id === skillId) ?? (activeFanout?.id === skillId ? activeFanout : null)
      if (!skill) return ''
      const taskId = `FN-${Date.now().toString().slice(-8)}`
      setDistributionSkills((items) => items.map((item) => item.id !== skillId ? item : {
        ...item,
        members: item.members.map((member) => {
          if (member.owner || member.state === 'uncollectable') return member
          const targeted = scope === 'all' || (scope === 'missing' && member.state === 'missing') || (scope === 'outdated' && (member.state === 'outdated' || member.state === 'modified'))
          return targeted ? { ...member, state: 'current', version: item.version } : member
        }),
      }))
      const targetCount = skill.members.filter((member) => !member.owner && member.state !== 'uncollectable' && (scope === 'all' || (scope === 'missing' && member.state === 'missing') || (scope === 'outdated' && (member.state === 'outdated' || member.state === 'modified')))).length
      setDistributionTasks((items) => [{ id: taskId, skill: skill.name, agent: 'rd-research-copilot', time: '刚刚', status: 'completed', success: targetCount, skipped: 1, scope }, ...items])
      if (activeFanout?.id === skillId) {
        setActiveFanout((current) => current ? { ...current, members: current.members.map((member) => {
          if (member.owner || member.state === 'uncollectable') return member
          const targeted = scope === 'all' || (scope === 'missing' && member.state === 'missing') || (scope === 'outdated' && (member.state === 'outdated' || member.state === 'modified'))
          return targeted ? { ...member, state: 'current', version: current.version } : member
        }) } : current)
      }
      return taskId
    },
    updateAllowedUsers: (users) => {
      if (!canManageDistribution(principalRef.current)) return
      setAllowedUsers(users)
      setDistributionSkills((items) => items.map((skill) => ({
        ...skill,
        members: users.map((id) => {
          const existing = skill.members.find((member) => member.id === id)
          return existing ?? {
            id,
            name: '新成员',
            state: skill.mode === 'public' ? 'current' : 'missing',
            version: skill.mode === 'public' ? skill.version : undefined,
          }
        }),
      })))
    },
  }), [role, roleProfile, setRole, workbenchItems, acknowledgeWorkbench, candidates, activeCandidate, assets, assetVersions, assetDrafts, assetAudits, saveAssetDraft, rebaseAssetDraft, validateAssetDraft, submitAssetContent, reviewAsset, memories, distributionSkills, visibleActiveFanout, distributionTasks, allowedUsers, assetItems, memoryItems, activeFanout])

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const context = useContext(AppContext)
  if (!context) throw new Error('useApp must be used within AppProvider')
  return context
}
