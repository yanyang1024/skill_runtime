import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Asset } from '../types.ts'
import {
  assetDraftKey,
  currentAssetVersion,
  descriptionFromContent,
  diffLines,
  nextPatchVersion,
  validateAssetContent,
  type AssetVersion,
} from './assetContent.ts'

const skill: Asset = {
  id: 'a1', name: 'common-data-query', kind: 'skill', description: '登记说明',
  version: 'v2.4.1', sha: '17b99c50', health: 'healthy', uses: 1, errors: 0,
  updatedAt: '今天', scope: 'RD 公共资产',
}

const agent: Asset = { ...skill, id: 'agent-1', kind: 'agent' }

const version = (id: string, status: AssetVersion['status']): AssetVersion => ({
  id, assetId: 'a1', version: 'v2.4.1', sha: 'abc12345', parentId: null,
  revision: 1, content: '---\ndescription: 正文说明\n---\n## 查询步骤',
  summary: '初始版本', authorEmployeeId: 'E925085', createdAt: '2026-12-01',
  status, source: 'initial', requestId: 'RQ-1',
})

test('description and patch version come from content and semantic versions', () => {
  assert.equal(descriptionFromContent('---\ndescription: 正文说明\n---\n正文', '登记说明'), '正文说明')
  assert.equal(descriptionFromContent('没有 frontmatter', '登记说明'), '登记说明')
  assert.equal(nextPatchVersion('v2.4.1'), 'v2.4.2')
  assert.throws(() => nextPatchVersion('草稿 12/10'))
})

test('description only reads a single-line value in the first frontmatter block', () => {
  assert.equal(descriptionFromContent('正文\n---\ndescription: 后面的说明\n---', '登记说明'), '登记说明')
  assert.equal(descriptionFromContent('---\ndescription: 第一行\n续行\n---\ndescription: 正文字段', '登记说明'), '第一行')
  assert.equal(descriptionFromContent('---\ndescription:\n---\n正文', '登记说明'), '登记说明')
})

test('description rejects YAML block scalar indicators', () => {
  for (const marker of ['|', '>', '|-', '|+', '>-', '>+', '|2', '>2-', '|-2', '>+2', '| # comment', '>- # comment']) {
    const content = `---\ndescription: ${marker}\n  多行说明\n---\n正文`
    assert.equal(descriptionFromContent(content, '登记说明'), '登记说明', marker)
  }
})

test('validation rejects YAML block scalar descriptions', () => {
  for (const marker of ['|', '>', '|-', '|+', '>-', '>+', '|2', '>2-', '|-2', '>+2', '| # comment', '>- # comment']) {
    const content = `---\ndescription: ${marker}\n  多行说明\n---\n## 使用说明\n调用工具并返回结果。`
    const result = validateAssetContent(skill, content)
    assert.equal(result.checks.find((check) => check.id === 'description')?.ok, false, marker)
    assert.equal(result.ok, false, marker)
  }
})

test('patch versions reject partial, prefixed, suffixed and whitespace-padded values', () => {
  assert.equal(nextPatchVersion('v0.0.9'), 'v0.0.10')
  for (const invalid of ['2.4.1', 'v2.4', 'v2.4.1-beta', ' v2.4.1', 'v2.4.1 ', 'V2.4.1']) {
    assert.throws(() => nextPatchVersion(invalid), /Invalid semantic version/, invalid)
  }
})

test('current version and draft keys are deterministic', () => {
  const versions = [version('AV-1', 'superseded'), { ...version('AV-2', 'current'), revision: 2 }]
  assert.equal(currentAssetVersion(versions, 'a1')?.id, 'AV-2')
  assert.equal(currentAssetVersion(versions, 'missing'), undefined)
  assert.equal(currentAssetVersion([version('AV-3', 'in_review')], 'a1'), undefined)
  assert.equal(assetDraftKey('E925085', 'a1'), 'E925085:a1')
})

test('diff marks added removed and retained lines without mutating inputs', () => {
  const before = '第一行\n第二行'
  const after = '第一行\n新第二行\n第三行'
  const result = diffLines(before, after)
  assert.deepEqual(result.map((line) => line.kind), ['same', 'remove', 'add', 'add'])
  assert.equal(before, '第一行\n第二行')
  assert.equal(after, '第一行\n新第二行\n第三行')
})

test('diff reports old and new line numbers for retained and changed lines', () => {
  assert.deepEqual(diffLines('第一行\n第二行', '第一行\n新第二行\n第三行'), [
    { kind: 'same', before: '第一行', after: '第一行', beforeNumber: 1, afterNumber: 1 },
    { kind: 'remove', before: '第二行', beforeNumber: 2 },
    { kind: 'add', after: '新第二行', afterNumber: 2 },
    { kind: 'add', after: '第三行', afterNumber: 3 },
  ])
  assert.deepEqual(diffLines('相同\n文本', '相同\n文本'), [
    { kind: 'same', before: '相同', after: '相同', beforeNumber: 1, afterNumber: 1 },
    { kind: 'same', before: '文本', after: '文本', beforeNumber: 2, afterNumber: 2 },
  ])
})

test('skill validation reports required sections and sensitive values', () => {
  const invalid = validateAssetContent(skill, '只有正文')
  assert.equal(invalid.ok, false)
  assert.ok(invalid.checks.some((check) => !check.ok))
  const valid = validateAssetContent(skill, '---\ndescription: 查询\n---\n## 使用说明\n调用工具并返回结果。')
  assert.equal(valid.ok, true)
})

test('agent validation requires primary mode and task routing', () => {
  const missingRouting = validateAssetContent(agent, '---\ndescription: 助手\nmode: primary\n---\n处理任务。')
  assert.equal(missingRouting.ok, false)
  assert.ok(missingRouting.checks.some((check) => check.id === 'agent-routing' && !check.ok))

  const wrongMode = validateAssetContent(agent, '---\ndescription: 助手\nmode: subagent\n---\n## 任务路由\n处理数据任务。')
  assert.equal(wrongMode.ok, false)
  assert.ok(wrongMode.checks.some((check) => check.id === 'agent-mode' && !check.ok))

  const valid = validateAssetContent(agent, '---\ndescription: 助手\nmode: primary\n---\n## 任务路由\n处理数据任务。')
  assert.equal(valid.ok, true)
})

test('validation rejects obvious secrets and returns a deterministic content hash', () => {
  const content = '---\ndescription: 查询\n---\n## 使用说明\napi_key: sk-live-1234567890'
  const first = validateAssetContent(skill, content)
  const second = validateAssetContent(skill, content)
  assert.equal(first.ok, false)
  assert.ok(first.checks.some((check) => check.id === 'sensitive-values' && !check.ok))
  assert.match(first.contentHash, /^[0-9a-f]{8}$/)
  assert.equal(second.contentHash, first.contentHash)
  assert.notEqual(validateAssetContent(skill, `${content}\n其他`).contentHash, first.contentHash)
})
