import { ArrowUpRight, Bot, Brain, Check, Code2, Sparkles } from 'lucide-react'
import type { Candidate } from '@/types'
import { useApp } from '@/store'

const icons = { skill: Code2, memory: Brain, agent: Bot }
const labels = { skill: 'Skill 修复', memory: '记忆偏好', agent: 'Agent 草稿' }

export default function CandidateCard({ candidate, compact = false }: { candidate: Candidate; compact?: boolean }) {
  const { openCandidate } = useApp()
  const Icon = icons[candidate.kind]
  return (
    <button className={`candidate-card ${candidate.kind} ${compact ? 'compact' : ''} ${candidate.status !== 'pending' ? 'decided' : ''}`} onClick={() => openCandidate(candidate)}>
      <span className="candidate-icon"><Icon size={19} strokeWidth={1.8} /></span>
      <span className="candidate-copy">
        <span className="candidate-meta"><b>{labels[candidate.kind]}</b><i>·</i>{candidate.createdAt}{candidate.status === 'accepted' && <em><Check size={12} />已采纳</em>}</span>
        <strong>{candidate.title}</strong>
        {!compact && <span className="candidate-description">{candidate.summary}</span>}
        <span className="candidate-asset"><Sparkles size={12} />{candidate.asset}</span>
      </span>
      <span className="candidate-side"><small>{candidate.confidence}置信</small><ArrowUpRight size={18} /></span>
    </button>
  )
}
