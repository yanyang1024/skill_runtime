import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { initialAssets, initialCandidates, initialMemories } from './data'
import { baseMembers, initialDistributionSkills, initialDistributionTasks } from './distribution-data'
import type { Asset, Candidate, DistributionTask, FanoutScope, FanoutSkill, MemoryEntry } from './types'

interface ManualIterationInput {
  kind: 'skill' | 'agent'
  asset: string
  summary: string
  after: string
}

interface AppContextValue {
  candidates: Candidate[]
  activeCandidate: Candidate | null
  openCandidate: (candidate: Candidate) => void
  closeCandidate: () => void
  decideCandidate: (id: string, status: 'accepted' | 'dismissed', summary?: string) => void
  createManualIteration: (input: ManualIterationInput) => Candidate
  assets: Asset[]
  updateAsset: (id: string, description: string) => void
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

export function AppProvider({ children }: { children: ReactNode }) {
  const [candidates, setCandidates] = useState<Candidate[]>(initialCandidates)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [assets, setAssets] = useState<Asset[]>(initialAssets)
  const [memories, setMemories] = useState<MemoryEntry[]>(initialMemories)
  const [distributionSkills, setDistributionSkills] = useState<FanoutSkill[]>(initialDistributionSkills)
  const [activeFanout, setActiveFanout] = useState<FanoutSkill | null>(null)
  const [distributionTasks, setDistributionTasks] = useState<DistributionTask[]>(initialDistributionTasks)
  const [allowedUsers, setAllowedUsers] = useState<string[]>(baseMembers.map((member) => member.id))

  const activeCandidate = candidates.find((item) => item.id === activeId) ?? null

  const value = useMemo<AppContextValue>(() => ({
    candidates,
    activeCandidate,
    assets,
    memories,
    distributionSkills,
    activeFanout,
    distributionTasks,
    allowedUsers,
    openCandidate: (candidate) => setActiveId(candidate.id),
    closeCandidate: () => setActiveId(null),
    decideCandidate: (id, status, summary) => {
      const target = candidates.find((item) => item.id === id)
      setCandidates((items) => items.map((item) => item.id === id ? { ...item, status, summary: summary || item.summary } : item))
      if (target?.kind === 'memory' && status === 'accepted' && !memories.some((memory) => memory.text === (summary || target.summary))) {
        setMemories((items) => [{ id: `m${Date.now()}`, text: summary || target.summary, kind: '偏好', scope: '全部 Agent', source: '从候选采纳', active: true, updatedAt: '刚刚' }, ...items])
      }
    },
    createManualIteration: (input) => {
      const candidate: Candidate = {
        id: `MN-${Date.now().toString().slice(-6)}`, kind: input.kind, title: `手动迭代 · ${input.asset}`, asset: input.asset,
        summary: input.summary, source: 'Owner 手动创建', createdAt: '刚刚', confidence: '高', status: 'pending',
        evidence: [{ label: 'Owner 补充', detail: input.summary, meta: '手动迭代说明' }],
        metrics: [{ label: '迭代方式', value: '手动' }, { label: '当前阶段', value: '待修改' }], before: '当前线上版本', after: input.after,
      }
      setCandidates((items) => [candidate, ...items])
      return candidate
    },
    updateAsset: (id, description) => setAssets((items) => items.map((item) => item.id === id ? { ...item, description, updatedAt: '刚刚' } : item)),
    addMemory: (text, kind, scope) => setMemories((items) => [{ id: `m${Date.now()}`, text, kind, scope, source: '手动添加', active: true, updatedAt: '刚刚' }, ...items]),
    updateMemory: (id, text) => setMemories((items) => items.map((item) => item.id === id ? { ...item, text, updatedAt: '刚刚' } : item)),
    toggleMemory: (id) => setMemories((items) => items.map((item) => item.id === id ? { ...item, active: !item.active } : item)),
    openFanout: (skill) => setActiveFanout(skill),
    closeFanout: () => setActiveFanout(null),
    completeFanout: (skillId, scope) => {
      const skill = distributionSkills.find((item) => item.id === skillId) ?? activeFanout
      const taskId = `FN-${Date.now().toString().slice(-8)}`
      setDistributionSkills((items) => items.map((item) => item.id !== skillId ? item : {
        ...item,
        members: item.members.map((member) => {
          if (member.owner || member.state === 'uncollectable') return member
          const targeted = scope === 'all' || (scope === 'missing' && member.state === 'missing') || (scope === 'outdated' && (member.state === 'outdated' || member.state === 'modified'))
          return targeted ? { ...member, state: 'current', version: item.version } : member
        }),
      }))
      const targetCount = skill ? skill.members.filter((member) => !member.owner && member.state !== 'uncollectable' && (scope === 'all' || (scope === 'missing' && member.state === 'missing') || (scope === 'outdated' && (member.state === 'outdated' || member.state === 'modified')))).length : 0
      setDistributionTasks((items) => [{ id: taskId, skill: skill?.name ?? 'Skill', agent: 'rd-research-copilot', time: '刚刚', status: 'completed', success: targetCount, skipped: 1, scope }, ...items])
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
  }), [candidates, activeCandidate, assets, memories, distributionSkills, activeFanout, distributionTasks, allowedUsers])

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const context = useContext(AppContext)
  if (!context) throw new Error('useApp must be used within AppProvider')
  return context
}
