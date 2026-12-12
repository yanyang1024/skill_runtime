import type { Asset, Candidate, MemoryEntry } from './types'

export const initialCandidates: Candidate[] = [
  {
    id: 'SK-2412', kind: 'skill', title: '修复数据查询失败后的重试路径', asset: 'common-data-query',
    summary: '在参数校验前补充空值检查，并为查询超时增加可恢复提示。改动仅涉及 SKILL.md，已通过本地规范复验。',
    source: '未修复错误归因', createdAt: '今天 04:18', confidence: '高', status: 'pending',
    evidence: [
      { label: 'ses_e7aceb…', detail: '调用数据查询时，2 次未修复错误均由空参数触发。', meta: 'bash · unfixed=2' },
      { label: 'ses_fed18c…', detail: '相同查询流程出现超时，原指引没有恢复步骤。', meta: 'timeout · unfixed=1' },
    ],
    metrics: [{ label: '证据会话', value: '3' }, { label: '未修复错误', value: '5' }, { label: '复验错误', value: '0', trend: '修复前 1' }],
    before: '## 查询步骤\n1. 接收用户给出的查询参数。\n2. 调用 common-data-service 查询。\n3. 返回查询结果。',
    after: '## 查询步骤\n1. 接收并校验查询参数；参数为空时先列出缺失项。\n2. 调用 common-data-service 查询。\n3. 若查询超时，保留参数并建议缩小时间范围后重试。\n4. 返回查询结果与执行状态。',
    files: ['SKILL.md'],
  },
  {
    id: 'ME-0847', kind: 'memory', title: '专业术语不确定时保留原文', asset: '我的长期记忆',
    summary: '当专业领域或业务术语含义不明确时，不推测扩写，直接引用原文，并在交付时标记待确认项。',
    source: '通用偏好归纳', createdAt: '今天 04:24', confidence: '高', status: 'pending',
    evidence: [
      { label: '偏好表达 #4', detail: '“后续访问 WAT 数据时，parameter_name 是代号，不要自行翻译。”', meta: '近 14 天 · 2 次表达' },
      { label: '偏好表达 #3', detail: '“专业名词不理解就直接引用原文。”', meta: '高信号会话' },
    ],
    metrics: [{ label: '证据次数', value: '2' }, { label: '适用范围', value: '全部 Agent' }, { label: '置信度', value: '高' }],
    before: '（新增一条长期协作偏好）',
    after: '遇到不熟悉的专业或业务术语时，保留原文，不做推测性翻译；影响任务执行时，将其列为待确认项。',
  },
  {
    id: 'AG-1206', kind: 'agent', title: '个人 Agent 草稿已更新', asset: 'personal-agent-E925085',
    summary: '基于近期使用轨迹，新增“技术资料处理”路由，并将常用技能收敛为 4 项明确许可。',
    source: '个人 Agent 夜间生成', createdAt: '今天 06:30', confidence: '高', status: 'pending',
    evidence: [
      { label: '使用轮廓 U1–U8', detail: '近 14 天 23 个会话，技术资料处理与数据提取占主要任务。', meta: '23 sessions · 9 active days' },
      { label: '已确认记忆 C2', detail: '交付技术内容时优先保留原始术语与可追溯来源。', meta: 'confirmed memory' },
    ],
    metrics: [{ label: '引用证据', value: '12' }, { label: '许可技能', value: '4' }, { label: '结构校验', value: '20 / 20', trend: '全部通过' }],
    before: '### 文档处理 → skill:tech-doc-rewriter\n- 按用户要求整理并改写技术资料。',
    after: '### 技术资料处理 → skill:tech-doc-didactic-rewriter\n- 保留专业术语原文，先梳理结构，再按目标读者改写。\n- 交付时附上信息来源与待确认项。\n<!-- evidence: U1,U2,U4,C2 -->',
    files: ['personal-agent-E925085.md'],
  },
  {
    id: 'ME-0843', kind: 'memory', title: '命令执行请求优先直接运行', asset: '我的长期记忆',
    summary: '当用户给出完整脚本或命令并明确要求执行时，直接运行并返回关键输出，不重复解释命令。',
    source: '高信号会话抽取', createdAt: '今天 03:48', confidence: '中', status: 'pending',
    evidence: [{ label: 'ses_ddd82b…', detail: '连续 3 次要求跳过命令说明，直接执行并展示结果。', meta: '用户明确偏好' }],
    metrics: [{ label: '命中会话', value: '3' }, { label: '敏感信息', value: '已过滤' }],
    before: '（新增一条执行偏好）', after: '用户给出完整且可执行的命令时，直接执行并优先返回结果；仅在存在安全风险或参数缺失时暂停确认。',
  },
  {
    id: 'SK-2408', kind: 'skill', title: '收敛 PDF 解析工具的适用边界', asset: 'pdf-ocr-parse',
    summary: '明确扫描件与文本型 PDF 的路由条件，减少错误调用 MinerU 导致的超时。',
    source: 'Skill 静态体检', createdAt: '昨天 05:52', confidence: '中', status: 'pending',
    evidence: [{ label: '静态检查', detail: 'description 未说明扫描件前置条件，存在路由歧义。', meta: 'check_skill.py · 1 warning' }],
    metrics: [{ label: '体检问题', value: '1' }, { label: '修改文件', value: '1' }],
    before: '用于解析 PDF 文档。', after: '用于解析文本型 PDF；扫描件先执行版面检测，再选择 OCR 流程。', files: ['SKILL.md'],
  },
  {
    id: 'ME-920031', kind: 'memory', title: '审阅结论优先标注风险等级', asset: '我的长期记忆', ownerEmployeeId: 'E920031',
    summary: '整理代码审阅结论时，先列出高风险问题，再补充一般建议与可选优化。',
    source: '个人偏好归纳', createdAt: '今天 05:12', confidence: '中', status: 'pending',
    evidence: [{ label: '偏好表达 #2', detail: '“先看必须修的风险，再看可选优化。”', meta: '近 7 天 · 2 次表达' }],
    metrics: [{ label: '证据次数', value: '2' }, { label: '适用范围', value: '全部 Agent' }],
    before: '（新增一条长期协作偏好）', after: '代码审阅结果按风险等级排序，高风险问题优先于一般建议。',
  },
]

export const initialAssets: Asset[] = [
  { id: 'a1', name: 'common-data-query', kind: 'skill', description: '研发公共数据查询与结果格式化', version: 'v2.4.1', sha: '17b99c50', health: 'attention', uses: 184, errors: 5, updatedAt: '今天 04:18', scope: 'RD 公共资产' },
  { id: 'a2', name: 'pdf-ocr-parse', kind: 'skill', description: 'PDF 文本提取、扫描件识别与结构化输出', version: 'v1.8.0', sha: '58c2a0be', health: 'attention', uses: 96, errors: 2, updatedAt: '昨天 05:52', scope: 'RD 公共资产' },
  { id: 'a3', name: 'tech-doc-didactic-rewriter', kind: 'skill', description: '面向不同读者重写技术资料并保留证据', version: 'v3.1.2', sha: '7392cbd7', health: 'healthy', uses: 72, errors: 0, updatedAt: '12 月 6 日', scope: '个人资产' },
  { id: 'a4', name: 'personal-agent-E925085', kind: 'agent', description: '技术资料处理、数据查询与研发协作的个人助手', version: '草稿 12/10', sha: 'e84a091c', health: 'draft', uses: 23, errors: 0, updatedAt: '今天 06:30', scope: '个人 Agent', skills: ['common-data-query', 'tech-doc-didactic-rewriter', 'pdf-ocr-parse', 'session-usage-analysis'] },
  { id: 'a5', name: 'rd-research-copilot', kind: 'agent', description: '研发知识检索、术语澄清与文档交付助手', version: 'v5.2.0', sha: 'c69d2a14', health: 'healthy', uses: 318, errors: 1, updatedAt: '12 月 8 日', scope: 'RD 公共资产', skills: ['common-data-query', 'kms-knowledgecard'] },
  { id: 'a6', name: 'personal-agent-E920031', kind: 'agent', description: '按风险等级组织代码审阅结论的个人助手', version: '草稿 12/11', sha: 'f31a920c', health: 'draft', uses: 8, errors: 0, updatedAt: '今天 05:12', scope: '个人 Agent', ownerEmployeeId: 'E920031', skills: ['review-risk-summary'] },
  { id: 'a7', name: 'review-risk-summary', kind: 'skill', description: '将代码审阅意见按风险与优先级整理', version: 'v0.3.0', sha: '2ca9031e', health: 'healthy', uses: 11, errors: 0, updatedAt: '12 月 11 日', scope: '个人资产', ownerEmployeeId: 'E920031' },
]

export const initialMemories: MemoryEntry[] = [
  { id: 'm1', text: '交付数据分析结果时，优先给出结论，再补充口径和计算过程。', kind: '偏好', scope: '全部 Agent', source: '手动添加', active: true, updatedAt: '12 月 8 日' },
  { id: 'm2', text: '专业术语含义不确定时保留原文，不做推测性翻译。', kind: '偏好', scope: '全部 Agent', source: '从候选采纳', active: true, updatedAt: '12 月 6 日' },
  { id: 'm3', text: '常用 common-data-query 查询研发公共数据。', kind: '事实', scope: 'personal-agent', source: '使用轨迹确认', active: true, updatedAt: '12 月 4 日' },
  { id: 'm4', text: 'etch-domain-search 近期错误率偏高，使用前检查参数与环境。', kind: '陷阱', scope: 'etch-domain-search', source: '失败率聚合', active: false, updatedAt: '11 月 29 日' },
  { id: 'm5', text: '代码审阅先列必须修复的高风险问题，再列一般建议。', kind: '偏好', scope: '全部 Agent', source: '手动添加', active: true, updatedAt: '12 月 11 日', ownerEmployeeId: 'E920031' },
  { id: 'm6', text: '常用 review-risk-summary 整理个人代码审阅记录。', kind: '事实', scope: 'personal-agent', source: '使用轨迹确认', active: true, updatedAt: '12 月 10 日', ownerEmployeeId: 'E920031' },
]

export const nightTasks = [
  { time: '02:00', name: '资产快照与绑定校准', key: 'pull', duration: '2h 19m', status: 'done', detail: '拉取 74 个 Agent、59 个 Skill；同步 1,854 人个人库，errors=0。', output: 'snapshot · registry · owners' },
  { time: '03:30', name: '会话信号采集', key: 'usage', duration: '3m', status: 'done', detail: '完成 1,854 人会话摘要采集；未修复错误与环境错误已分型。', output: 'usage_signals' },
  { time: '03:45', name: '行为偏好抽取', key: 'preference', duration: '3m', status: 'done', detail: '111 位高信号用户、142 个会话，过滤后保留 42 条候选。', output: 'suggestions.jsonl' },
  { time: '04:10', name: 'Skill 归因与修订', key: 'revise', duration: '8m', status: 'attention', detail: '生成 4 个候选；1 个复验未通过，其余为无需修改。', output: 'skillrevise candidates' },
  { time: '04:20', name: '通用协作规则归纳', key: 'general', duration: '4m', status: 'done', detail: '30 人完成轮转归纳，生成 75 条候选，失败 0。', output: 'general preferences' },
  { time: '05:00', name: '长期记忆文档', key: 'memory', duration: '26m', status: 'done', detail: '60 / 60 人生成成功；文档仅落本地，等待用户确认。', output: 'MEMORY.md drafts' },
  { time: '05:10', name: 'Skill 静态体检', key: 'health', duration: '2m', status: 'done', detail: '检查 59 个公共 Skill，发现 33 个 error、8 个 warning。', output: 'skill_health report' },
  { time: '05:30', name: 'Skill 最小修复', key: 'fix', duration: '22m', status: 'done', detail: '10 个候选全部完成修订，复验后 error 清零。', output: 'skillfix candidates' },
  { time: '06:10', name: '个人 Agent 草稿', key: 'agent', duration: '20m', status: 'done', detail: '选中 52 人，生成 49 份；仅向 opt-in 用户推送，防覆盖手改版本。', output: 'personal agent drafts' },
]
