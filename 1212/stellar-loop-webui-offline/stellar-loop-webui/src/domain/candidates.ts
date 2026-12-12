import type { Candidate } from '../types.ts'

export function applyCandidateDecision(items: Candidate[], id: string, status: 'accepted' | 'dismissed', summary?: string): Candidate[] {
  return items.map((item) => item.id === id
    ? { ...item, status, summary: summary || item.summary }
    : item)
}
