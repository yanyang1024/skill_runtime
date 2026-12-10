import type { DistributionTask, FanoutMember, FanoutSkill } from './types'

export const baseMembers: FanoutMember[] = [
  { id: 'E925085', name: '林默', state: 'current', version: 'v3.1.2', owner: true },
  { id: 'E920031', name: '陈晨', state: 'missing' },
  { id: 'E920046', name: '周航', state: 'outdated', version: 'v2.8.0' },
  { id: 'E920055', name: '许宁', state: 'modified', version: '个人修改版' },
  { id: 'E921102', name: '沈佳', state: 'current', version: 'v3.1.2' },
  { id: 'E921236', name: '唐可', state: 'missing' },
  { id: 'E922014', name: '韩一', state: 'uncollectable' },
  { id: 'E922188', name: '罗成', state: 'outdated', version: 'v3.0.1' },
]

const members = () => baseMembers.map((member) => ({ ...member }))

export const initialDistributionSkills: FanoutSkill[] = [
  { id: 'dist-common', name: 'common-data-query', version: 'v2.4.1', sha: '17b99c50', size: '184 KB', mode: 'public', description: 'RD 公共域，全 RD 用户可直接使用', members: members().map((member) => ({ ...member, state: member.state === 'uncollectable' ? 'uncollectable' : 'current', version: 'v2.4.1' })) },
  { id: 'dist-tech-doc', name: 'tech-doc-didactic-rewriter', version: 'v3.1.2', sha: '7392cbd7', size: '326 KB', mode: 'personal_dist', description: 'RD 无同名 Skill，需要分发到成员个人库', members: members() },
  { id: 'dist-pdf', name: 'pdf-ocr-parse', version: 'v1.8.0', sha: '58c2a0be', size: '1.8 MB', mode: 'shadow_public', description: 'RD 有同名公共版，分发后成员使用个人库这份', members: members().map((member) => ({ ...member, state: member.state === 'missing' ? 'outdated' : member.state, version: member.version || 'v1.6.2' })) },
  { id: 'dist-session', name: 'session-usage-analysis', version: 'v1.3.0', sha: 'a01c94e2', size: '248 KB', mode: 'personal_dist', description: '仅随受限 Agent 分发，不进入 RD 公共快照', members: members().map((member, index) => ({ ...member, state: index < 2 ? 'current' : index === 7 ? 'outdated' : index === 6 ? 'uncollectable' : 'missing', version: index < 2 ? 'v1.3.0' : index === 7 ? 'v1.1.0' : undefined })) },
]

export const initialDistributionTasks: DistributionTask[] = [
  { id: 'FN-20261210-018', skill: 'tech-doc-didactic-rewriter', agent: 'rd-research-copilot', time: '今天 09:42', status: 'completed', success: 5, skipped: 1, scope: 'outdated' },
  { id: 'FN-20261210-017', skill: 'pdf-ocr-parse', agent: 'rd-research-copilot', time: '今天 09:18', status: 'attention', success: 4, skipped: 2, scope: 'missing' },
  { id: 'FN-20261209-011', skill: 'session-usage-analysis', agent: 'td2-sop-assistant', time: '昨天 16:27', status: 'completed', success: 12, skipped: 0, scope: 'all' },
]

export const agentProfiles = [
  { id: 'rd-research-copilot', name: 'rd-research-copilot', description: '研发知识检索、术语澄清与文档交付助手', group: '研发知识协作组', restricted: true, version: 'v5.2.0', sha: 'c69d2a14' },
  { id: 'td2-sop-assistant', name: 'td2-sop-assistant', description: 'TD2 标准作业流程检索与执行助手', group: 'TD2 工艺协作组', restricted: true, version: 'v3.6.1', sha: '91d20af8' },
  { id: 'general', name: 'general', description: '全域通用助手，使用通配技能许可', group: '全 RD 用户', restricted: false, version: 'v12.0', sha: '4c781be0' },
]
