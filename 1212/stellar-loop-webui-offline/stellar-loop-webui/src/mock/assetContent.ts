import type { Asset } from '../types.ts'
import { ownerEmployeeIdFor } from '../domain/access.ts'
import { validateAssetContent, type AssetVersion } from '../domain/assetContent.ts'
import type { AssetVersionState } from '../domain/assetWorkflow.ts'

const skillGuidance = [
  '按登记输入完成基础调用，并返回原始执行结果。',
  '先检查必填参数与适用边界，再以结构化字段返回结果和异常提示。',
  '统一输入校验、超时恢复与结果格式；交付时保留执行状态、来源和后续处理建议。',
]

const agentRoutes = [
  ['通用研发问题：先确认目标与上下文，再组织可执行的回答。'],
  [
    '通用研发问题：先确认目标与上下文，再组织可执行的回答。',
    '技术资料处理：保留专业术语和证据来源，按目标读者重组内容。',
  ],
  [
    '通用研发问题：先确认目标与上下文，再组织可执行的回答。',
    '技术资料处理：保留专业术语和证据来源，按目标读者重组内容。',
    '数据查询与协作：先校验参数和权限，再调用许可技能并说明结果与待确认项。',
  ],
]

function versionContent(asset: Asset, revision: number): string {
  const frontmatter = [
    '---',
    `description: ${asset.description}`,
    ...(asset.kind === 'agent' ? ['mode: primary'] : []),
    '---',
    `# ${asset.name}`,
    '',
  ]

  if (asset.kind === 'skill') {
    return [
      ...frontmatter,
      '## 使用说明',
      '',
      skillGuidance[revision - 1],
      '',
      `本说明适用于 ${asset.name}，调用结果应清晰标注来源与失败原因。`,
    ].join('\n')
  }

  const permittedSkills = revision === 3 && asset.skills?.length
    ? ['', `许可技能：${asset.skills.join('、')}。`]
    : []
  return [
    ...frontmatter,
    '## 任务路由',
    '',
    ...agentRoutes[revision - 1].map((route) => `- ${route}`),
    ...permittedSkills,
  ].join('\n')
}

export function createInitialAssetVersionState(assets: Asset[]): AssetVersionState {
  const versions: AssetVersion[] = assets.flatMap((asset, assetIndex) => {
    const currentVersion = asset.kind === 'agent' && asset.scope.includes('个人')
      ? 'v1.0.0'
      : asset.version

    return [1, 2, 3].map((revision): AssetVersion => {
      const content = versionContent(asset, revision)
      const semanticVersion = revision === 3 ? currentVersion : `v0.${revision}.0`
      return {
        id: `AV-${asset.id.toUpperCase()}-${revision}`,
        assetId: asset.id,
        version: semanticVersion,
        sha: validateAssetContent(asset, content).contentHash,
        parentId: revision === 1 ? null : `AV-${asset.id.toUpperCase()}-${revision - 1}`,
        revision,
        content,
        summary: ['完成资产正文初始登记', '补充输入校验与任务处理边界', '完善异常恢复、交付格式与技能路由'][revision - 1],
        authorEmployeeId: ownerEmployeeIdFor(asset),
        createdAt: `2026-12-${String(assetIndex + revision * 2).padStart(2, '0')}T0${revision}:00:00.000Z`,
        status: revision === 3 ? 'current' : 'superseded',
        source: 'initial',
        requestId: `RQ-INIT-${asset.id.toUpperCase()}-${revision}`,
      }
    })
  })

  const audits = assets.flatMap((asset) => {
    const current = versions.find((version) => version.assetId === asset.id && version.status === 'current')
    return current ? [{
      id: `AUD-${current.requestId}`,
      assetId: asset.id,
      action: 'submit' as const,
      actorEmployeeId: current.authorEmployeeId,
      at: current.createdAt,
      summary: `登记 ${asset.name} 当前版本 ${current.version}`,
      requestId: current.requestId,
    }] : []
  })

  return { versions, audits }
}
