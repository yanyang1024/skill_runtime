import type { Asset } from '../types.ts'

export type AssetVersionStatus = 'current' | 'superseded' | 'in_review' | 'rejected'
export type AssetVersionSource = 'initial' | 'content' | 'review' | 'admin_direct' | 'restore'

export interface AssetVersion {
  id: string
  assetId: string
  version: string
  sha: string
  parentId: string | null
  revision: number
  content: string
  summary: string
  authorEmployeeId: string
  createdAt: string
  status: AssetVersionStatus
  source: AssetVersionSource
  requestId: string
  restoreSourceVersionId?: string
  review?: { by: string; at: string; reason: string }
}

export interface AssetValidation {
  ok: boolean
  contentHash: string
  checks: { id: string; label: string; ok: boolean; detail: string }[]
}

export interface AssetDraft {
  employeeId: string
  assetId: string
  content: string
  savedContent: string
  baseVersionId: string
  updatedAt: string
  validation: AssetValidation | null
}

export interface AssetAudit {
  id: string
  assetId: string
  action: 'draft' | 'submit' | 'approve' | 'reject' | 'direct' | 'restore' | 'failure'
  actorEmployeeId: string
  at: string
  summary: string
  requestId: string
}

export interface DiffLine {
  kind: 'same' | 'add' | 'remove'
  before?: string
  after?: string
  beforeNumber?: number
  afterNumber?: number
}

function firstFrontmatter(content: string): { lines: string[]; body: string } | null {
  const lines = content.split(/\r?\n/)
  if (lines[0] !== '---') return null
  const closingIndex = lines.indexOf('---', 1)
  if (closingIndex === -1) return null
  return {
    lines: lines.slice(1, closingIndex),
    body: lines.slice(closingIndex + 1).join('\n'),
  }
}

function frontmatterValue(lines: string[], key: string): string | undefined {
  const prefix = `${key}:`
  const line = lines.find((item) => item.trimStart().startsWith(prefix))
  const value = line?.trimStart().slice(prefix.length).trim()
  if (value && /^[|>](?:[1-9][+-]?|[+-][1-9]?)?(?:[ \t]+#.*)?$/.test(value)) return undefined
  return value
}

export function descriptionFromContent(content: string, fallback: string): string {
  const frontmatter = firstFrontmatter(content)
  if (!frontmatter) return fallback
  return frontmatterValue(frontmatter.lines, 'description') || fallback
}

export function nextPatchVersion(version: string): string {
  const match = /^v(\d+)\.(\d+)\.(\d+)$/.exec(version)
  if (!match) throw new Error(`Invalid semantic version: ${version}`)
  return `v${match[1]}.${match[2]}.${(BigInt(match[3]) + 1n).toString()}`
}

function contentLines(content: string): string[] {
  return content === '' ? [] : content.split(/\r?\n/)
}

export function diffLines(before: string, after: string): DiffLine[] {
  const beforeLines = contentLines(before)
  const afterLines = contentLines(after)
  const lengths = Array.from({ length: beforeLines.length + 1 }, () =>
    Array<number>(afterLines.length + 1).fill(0),
  )

  for (let beforeIndex = beforeLines.length - 1; beforeIndex >= 0; beforeIndex -= 1) {
    for (let afterIndex = afterLines.length - 1; afterIndex >= 0; afterIndex -= 1) {
      lengths[beforeIndex][afterIndex] = beforeLines[beforeIndex] === afterLines[afterIndex]
        ? lengths[beforeIndex + 1][afterIndex + 1] + 1
        : Math.max(lengths[beforeIndex + 1][afterIndex], lengths[beforeIndex][afterIndex + 1])
    }
  }

  const result: DiffLine[] = []
  let beforeIndex = 0
  let afterIndex = 0
  while (beforeIndex < beforeLines.length || afterIndex < afterLines.length) {
    if (
      beforeIndex < beforeLines.length
      && afterIndex < afterLines.length
      && beforeLines[beforeIndex] === afterLines[afterIndex]
    ) {
      result.push({
        kind: 'same',
        before: beforeLines[beforeIndex],
        after: afterLines[afterIndex],
        beforeNumber: beforeIndex + 1,
        afterNumber: afterIndex + 1,
      })
      beforeIndex += 1
      afterIndex += 1
    } else if (
      afterIndex === afterLines.length
      || (beforeIndex < beforeLines.length
        && lengths[beforeIndex + 1][afterIndex] >= lengths[beforeIndex][afterIndex + 1])
    ) {
      result.push({
        kind: 'remove',
        before: beforeLines[beforeIndex],
        beforeNumber: beforeIndex + 1,
      })
      beforeIndex += 1
    } else {
      result.push({
        kind: 'add',
        after: afterLines[afterIndex],
        afterNumber: afterIndex + 1,
      })
      afterIndex += 1
    }
  }
  return result
}

function contentHash(content: string): string {
  let hash = 2166136261
  for (let index = 0; index < content.length; index += 1) {
    hash = Math.imul(hash ^ content.charCodeAt(index), 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function hasSensitiveValue(content: string): boolean {
  return /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/.test(content)
    || /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/.test(content)
    || /\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret|password|passwd)\s*[:=]\s*["']?[A-Za-z0-9][A-Za-z0-9_+./=-]{11,}/i.test(content)
}

export function validateAssetContent(asset: Asset, content: string): AssetValidation {
  const frontmatter = firstFrontmatter(content)
  const description = frontmatter ? frontmatterValue(frontmatter.lines, 'description') : undefined
  const body = frontmatter ? frontmatter.body : content
  const checks: AssetValidation['checks'] = [
    {
      id: 'description',
      label: 'Frontmatter description',
      ok: Boolean(description),
      detail: description ? '已提供单行 description。' : '首个 frontmatter 块必须包含非空 description。',
    },
    {
      id: 'body',
      label: '非空正文',
      ok: body.trim().length > 0,
      detail: body.trim() ? '正文非空。' : '请填写正文内容。',
    },
  ]

  if (asset.kind === 'skill') {
    const hasUsage = /^##[ \t]+使用说明[ \t]*$/m.test(body)
    checks.push({
      id: 'skill-usage',
      label: 'Skill 使用说明',
      ok: hasUsage,
      detail: hasUsage ? '已提供使用说明章节。' : 'Skill 正文必须包含“## 使用说明”章节。',
    })
  } else {
    const primaryMode = frontmatter ? frontmatterValue(frontmatter.lines, 'mode') === 'primary' : false
    const hasRouting = /^##[ \t]+任务路由[ \t]*$/m.test(body)
    checks.push(
      {
        id: 'agent-mode',
        label: 'Agent 主模式',
        ok: primaryMode,
        detail: primaryMode ? '已设置 mode: primary。' : 'Agent frontmatter 必须设置 mode: primary。',
      },
      {
        id: 'agent-routing',
        label: 'Agent 任务路由',
        ok: hasRouting,
        detail: hasRouting ? '已提供任务路由章节。' : 'Agent 正文必须包含“## 任务路由”章节。',
      },
    )
  }

  const sensitive = hasSensitiveValue(content)
  checks.push({
    id: 'sensitive-values',
    label: '敏感值检查',
    ok: !sensitive,
    detail: sensitive ? '检测到疑似密钥、令牌或密码，请移除敏感值。' : '未检测到明显敏感值。',
  })

  return {
    ok: checks.every((check) => check.ok),
    contentHash: contentHash(content),
    checks,
  }
}

export function currentAssetVersion(
  versions: readonly AssetVersion[],
  assetId: string,
): AssetVersion | undefined {
  return versions.find((version) => version.assetId === assetId && version.status === 'current')
}

export function assetDraftKey(employeeId: string, assetId: string): string {
  return `${employeeId}:${assetId}`
}
