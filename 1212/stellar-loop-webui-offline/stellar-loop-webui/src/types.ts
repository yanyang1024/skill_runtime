export type CandidateKind = 'memory' | 'skill' | 'agent'
export type CandidateStatus = 'pending' | 'accepted' | 'dismissed'

export interface Candidate {
  id: string
  kind: CandidateKind
  title: string
  asset: string
  summary: string
  source: string
  createdAt: string
  confidence: '高' | '中'
  status: CandidateStatus
  evidence: { label: string; detail: string; meta: string }[]
  metrics: { label: string; value: string; trend?: string }[]
  before: string
  after: string
  files?: string[]
  ownerEmployeeId?: string
}

export interface Asset {
  id: string
  name: string
  kind: 'skill' | 'agent'
  description: string
  version: string
  sha: string
  health: 'healthy' | 'attention' | 'draft'
  uses: number
  errors: number
  updatedAt: string
  scope: string
  skills?: string[]
  ownerEmployeeId?: string
}

export interface MemoryEntry {
  id: string
  text: string
  kind: '偏好' | '事实' | '陷阱'
  scope: string
  source: string
  active: boolean
  updatedAt: string
  ownerEmployeeId?: string
}

export type FanoutMode = 'public' | 'personal_dist' | 'shadow_public'
export type FanoutScope = 'all' | 'missing' | 'outdated'
export type MemberState = 'current' | 'missing' | 'outdated' | 'modified' | 'uncollectable'

export interface FanoutMember {
  id: string
  name: string
  state: MemberState
  version?: string
  owner?: boolean
}

export interface FanoutSkill {
  id: string
  name: string
  version: string
  sha: string
  size: string
  mode: FanoutMode
  description: string
  members: FanoutMember[]
}

export interface DistributionTask {
  id: string
  skill: string
  agent: string
  time: string
  status: 'completed' | 'running' | 'attention'
  success: number
  skipped: number
  scope: FanoutScope
}
