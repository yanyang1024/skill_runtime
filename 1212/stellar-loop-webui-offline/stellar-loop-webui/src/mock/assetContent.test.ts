import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initialAssets } from '../data.ts'
import { currentAssetVersion, descriptionFromContent } from '../domain/assetContent.ts'
import { createInitialAssetVersionState } from './assetContent.ts'

test('every initial asset has exactly one current and two superseded versions', () => {
  const state = createInitialAssetVersionState(initialAssets)

  for (const asset of initialAssets) {
    const versions = state.versions.filter((version) => version.assetId === asset.id)
    assert.equal(versions.length, 3, asset.id)
    assert.equal(versions.filter((version) => version.status === 'current').length, 1, asset.id)
    assert.equal(versions.filter((version) => version.status === 'superseded').length, 2, asset.id)

    const ordered = [...versions].sort((left, right) => left.revision - right.revision)
    assert.deepEqual(ordered.map((version) => version.revision), [1, 2, 3], asset.id)
    assert.equal(ordered[0]?.parentId, null, asset.id)
    assert.equal(ordered[1]?.parentId, ordered[0]?.id, asset.id)
    assert.equal(ordered[2]?.parentId, ordered[1]?.id, asset.id)
  }
})

test('all three version bodies contain useful asset-specific and genuinely different content', () => {
  const state = createInitialAssetVersionState(initialAssets)

  for (const asset of initialAssets) {
    const versions = state.versions.filter((version) => version.assetId === asset.id)
    assert.equal(new Set(versions.map((version) => version.content)).size, 3, asset.id)

    for (const version of versions) {
      assert.match(version.content, new RegExp(asset.name), asset.id)
      assert.match(version.content, new RegExp(asset.description), asset.id)
      if (asset.kind === 'skill') {
        assert.match(version.content, /^## 使用说明$/m, asset.id)
      } else {
        assert.match(version.content, /^---\n/, asset.id)
        assert.match(version.content, /^mode: primary$/m, asset.id)
        assert.match(version.content, /^## 任务路由$/m, asset.id)
      }
    }
  }
})

test('personal agents receive independent semantic current versions instead of draft dates', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const personalAgents = initialAssets.filter((asset) => asset.kind === 'agent' && asset.scope.includes('个人'))
  assert.ok(personalAgents.length >= 2)

  for (const asset of personalAgents) {
    const current = currentAssetVersion(state.versions, asset.id)
    assert.ok(current, asset.id)
    assert.match(current.version, /^v\d+\.\d+\.\d+$/, asset.id)
    assert.doesNotMatch(current.version, /草稿/, asset.id)
    assert.notEqual(current.version, asset.version, asset.id)
  }
})

test('each current version has a matching registration audit and unique request id', () => {
  const state = createInitialAssetVersionState(initialAssets)
  const requestIds = new Set<string>()

  for (const asset of initialAssets) {
    const current = currentAssetVersion(state.versions, asset.id)
    assert.ok(current, asset.id)
    const audit = state.audits.find((item) => item.assetId === asset.id && item.requestId === current.requestId)
    assert.ok(audit, asset.id)
    assert.match(audit.summary, /登记/, asset.id)
    assert.equal(audit.actorEmployeeId, current.authorEmployeeId, asset.id)
    assert.equal(audit.at, current.createdAt, asset.id)

    for (const version of state.versions.filter((item) => item.assetId === asset.id)) {
      assert.equal(requestIds.has(version.requestId), false, version.requestId)
      requestIds.add(version.requestId)
    }
  }
})

test('current bodies provide the description required by asset metadata projection', () => {
  const snapshot = structuredClone(initialAssets)
  const state = createInitialAssetVersionState(initialAssets)

  for (const asset of initialAssets) {
    const current = currentAssetVersion(state.versions, asset.id)
    assert.ok(current, asset.id)
    assert.equal(descriptionFromContent(current.content, '登记说明'), asset.description, asset.id)
    assert.equal(current.sha.length, 8, asset.id)
    assert.equal(Number.isNaN(Date.parse(current.createdAt)), false, asset.id)
  }
  assert.deepEqual(initialAssets, snapshot)
})
