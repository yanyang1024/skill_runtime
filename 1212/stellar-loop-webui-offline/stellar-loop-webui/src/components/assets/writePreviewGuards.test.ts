import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  canCloseWritePreview,
  canConfirmWritePreview,
  isDirectReasonRequired,
  type WritePreviewGuardInput,
} from './writePreviewGuards.ts'

const input = (overrides: Partial<WritePreviewGuardInput> = {}): WritePreviewGuardInput => ({
  action: 'publish',
  requiresDirectReason: false,
  directReason: '',
  hasSourceVersion: false,
  validationOk: true,
  busy: false,
  ...overrides,
})

test('direct actions and explicit policy require a non-blank direct reason', () => {
  assert.equal(isDirectReasonRequired('direct'), true)
  assert.equal(isDirectReasonRequired('publish', true), true)
  assert.equal(isDirectReasonRequired('review', true), true)
  assert.equal(isDirectReasonRequired('restore', true), true)
  assert.equal(isDirectReasonRequired('publish'), false)

  for (const directReason of ['', ' ', '\n\t  ']) {
    assert.equal(canConfirmWritePreview(input({ action: 'direct', directReason })), false)
    assert.equal(canConfirmWritePreview(input({ action: 'publish', requiresDirectReason: true, directReason })), false)
  }
  assert.equal(canConfirmWritePreview(input({ action: 'direct', directReason: '  治理确认  ' })), true)
  assert.equal(canConfirmWritePreview(input({ action: 'publish', directReason: '' })), true)
})

test('restore requires a source version without affecting other actions', () => {
  assert.equal(canConfirmWritePreview(input({ action: 'restore', hasSourceVersion: false })), false)
  assert.equal(canConfirmWritePreview(input({ action: 'restore', hasSourceVersion: true })), true)
  for (const action of ['publish', 'review', 'direct'] as const) {
    assert.equal(canConfirmWritePreview(input({ action, directReason: '原因', hasSourceVersion: false })), true)
  }
})

test('failed validation and busy state independently block confirmation', () => {
  assert.equal(canConfirmWritePreview(input({ validationOk: false })), false)
  assert.equal(canConfirmWritePreview(input({ busy: true })), false)
  assert.equal(canConfirmWritePreview(input({ validationOk: false, busy: true })), false)
  assert.equal(canConfirmWritePreview(input()), true)
})

test('close guard blocks every close request while busy', () => {
  assert.equal(canCloseWritePreview(true), false)
  assert.equal(canCloseWritePreview(false), true)
})

test('action switches recompute reason and restore guards from current inputs', () => {
  const shared = { directReason: '', hasSourceVersion: false, validationOk: true, busy: false }
  assert.equal(canConfirmWritePreview(input({ ...shared, action: 'publish' })), true)
  assert.equal(canConfirmWritePreview(input({ ...shared, action: 'direct' })), false)
  assert.equal(canConfirmWritePreview(input({ ...shared, action: 'restore' })), false)
  assert.equal(canConfirmWritePreview(input({ ...shared, action: 'review', requiresDirectReason: true })), false)
  assert.equal(canConfirmWritePreview(input({
    ...shared,
    action: 'restore',
    requiresDirectReason: true,
    directReason: '  回退说明 ',
    hasSourceVersion: true,
  })), true)
})


test('stale previews cannot confirm even with valid content and a retained reason', () => {
  assert.equal(canConfirmWritePreview(input({
    action: 'direct',
    directReason: '保留的治理原因',
    previewCurrent: false,
  } as Partial<WritePreviewGuardInput>)), false)
  assert.equal(canConfirmWritePreview(input({
    action: 'direct',
    directReason: '保留的治理原因',
    previewCurrent: true,
  } as Partial<WritePreviewGuardInput>)), true)
})
