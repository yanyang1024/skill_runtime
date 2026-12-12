export type WritePreviewAction = 'publish' | 'review' | 'direct' | 'restore'

export interface WritePreviewGuardInput {
  action: WritePreviewAction
  requiresDirectReason?: boolean
  directReason?: string
  hasSourceVersion?: boolean
  validationOk: boolean
  busy: boolean
  previewCurrent?: boolean
}

export function isDirectReasonRequired(
  action: WritePreviewAction,
  requiresDirectReason = false,
): boolean {
  return action === 'direct' || requiresDirectReason
}

export function canCloseWritePreview(busy: boolean): boolean {
  return !busy
}

export function canConfirmWritePreview({
  action,
  requiresDirectReason = false,
  directReason = '',
  hasSourceVersion = false,
  validationOk,
  busy,
  previewCurrent = true,
}: WritePreviewGuardInput): boolean {
  const reasonValid = !isDirectReasonRequired(action, requiresDirectReason) || Boolean(directReason.trim())
  const sourceValid = action !== 'restore' || hasSourceVersion
  return previewCurrent && !busy && validationOk && reasonValid && sourceValid
}
