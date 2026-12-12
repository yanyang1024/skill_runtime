import type { WorkbenchItem } from '../domain/workbench.ts'

export const initialWorkbenchItems: WorkbenchItem[] = [
  { id: 'A-001', kind: 'action', action: 'verify', targetCandidateId: 'SK-2408', title: '验证 PDF 解析修复', description: 'pdf-ocr-parse · 行为验证已等待 2 小时', roles: ['owner', 'admin'], route: '/iterations', priority: 'high', createdAt: '今天 08:20' },
  { id: 'A-002', kind: 'action', action: 'approve', targetCandidateId: 'SK-2412', title: '批准公共 Skill 上线', description: 'common-data-query · v2.4.2', roles: ['admin'], route: '/iterations', priority: 'high', createdAt: '今天 08:35' },
  { id: 'A-003', kind: 'action', action: 'missing_skill', targetCandidateId: 'AG-1206', title: '补齐悬空技能引用', description: 'personal-agent-E925085 · pdf-ocr-parse', roles: ['owner', 'admin'], route: '/assets?open=a4', createdAt: '今天 08:42' },
  { id: 'N-001', kind: 'notice', notice: 'delivery', title: '个人文档草稿已生成', description: 'MEMORY.md 与 Personal_Agent.md 等待可用性确认', roles: ['user', 'owner', 'admin', 'leader'], route: '/memory', createdAt: '今天 06:30' },
  { id: 'N-002', kind: 'notice', notice: 'placement', title: 'Skill 已完成用户组分发', description: 'tech-doc-didactic-rewriter · 2 成功，1 跳过', roles: ['owner', 'admin'], route: '/distribution', createdAt: '今天 08:50' },
  { id: 'N-003', kind: 'notice', notice: 'registry_sync', title: '平台资产快照有变化', description: '新增 2 个 Agent，修改 4 个 Skill', roles: ['admin'], route: '/night', createdAt: '今天 09:05' },
]
