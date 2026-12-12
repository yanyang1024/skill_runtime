import { useId, useState } from 'react'
import { AlertCircle, ArrowLeft, Check, Copy, RotateCcw } from 'lucide-react'

export interface FailureNoticeProps {
  title: string
  reason: string
  requestId?: string
  suggestion?: string
  onRetry?: () => void
  onBack?: () => void
}

function restoreFocusAndSelection(
  activeElement: HTMLElement | null,
  inputSelection: { start: number; end: number; direction: 'forward' | 'backward' | 'none' } | null,
  ranges: Range[],
  anchor: { node: Node; offset: number } | null,
  focus: { node: Node; offset: number } | null,
) {
  if (activeElement?.isConnected) {
    try {
      activeElement.focus({ preventScroll: true })
      if (inputSelection && (activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement)) {
        activeElement.setSelectionRange(inputSelection.start, inputSelection.end, inputSelection.direction)
      }
    } catch {
      // A disconnected or non-focusable prior target must not break copy feedback.
    }
  }

  const selection = document.getSelection()
  if (!selection) return
  const restoreRanges = () => {
    selection.removeAllRanges()
    for (const range of ranges) selection.addRange(range)
  }

  try {
    if (anchor && focus && typeof selection.setBaseAndExtent === 'function') {
      selection.removeAllRanges()
      selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset)
    } else {
      restoreRanges()
    }
  } catch {
    try {
      restoreRanges()
    } catch {
      // Selection restoration is best-effort across browser implementations.
    }
  }
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Continue to the local selection-based fallback.
    }
  }

  const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const inputSelection = activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement
    ? {
        start: activeElement.selectionStart ?? 0,
        end: activeElement.selectionEnd ?? 0,
        direction: activeElement.selectionDirection ?? 'none',
      }
    : null
  const selection = document.getSelection()
  const ranges = selection
    ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index).cloneRange())
    : []
  const anchor = selection?.anchorNode ? { node: selection.anchorNode, offset: selection.anchorOffset } : null
  const focus = selection?.focusNode ? { node: selection.focusNode, offset: selection.focusOffset } : null

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    textarea.remove()
    restoreFocusAndSelection(activeElement, inputSelection, ranges, anchor, focus)
  }
}

export default function FailureNotice({
  title,
  reason,
  requestId,
  suggestion,
  onRetry,
  onBack,
}: FailureNoticeProps) {
  const titleId = useId()
  const [copyResult, setCopyResult] = useState<{ id: string; state: 'success' | 'error' } | null>(null)
  const copyState = copyResult && copyResult.id === requestId ? copyResult.state : 'idle'

  const handleCopy = async () => {
    if (!requestId) return
    const copied = await copyText(requestId)
    setCopyResult({ id: requestId, state: copied ? 'success' : 'error' })
  }

  return (
    <section className="failure-notice" role="alert" aria-live="assertive" aria-labelledby={titleId}>
      <AlertCircle className="failure-notice__icon" size={21} aria-hidden="true" />
      <div className="failure-notice__content">
        <strong id={titleId}>{title}</strong>
        <p className="failure-notice__reason">{reason}</p>
        {suggestion && <p className="failure-notice__suggestion"><b>修复建议：</b>{suggestion}</p>}

        {requestId && (
          <div className="failure-notice__request">
            <span>Mock requestId</span>
            <div>
              <code tabIndex={0} aria-label={`Mock requestId：${requestId}`}>{requestId}</code>
              <button className="button secondary small-button" type="button" onClick={handleCopy}>
                {copyState === 'success' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {copyState === 'success' ? '已复制' : '复制 requestId'}
              </button>
            </div>
            {copyState !== 'idle' && (
              <p className={`failure-notice__copy-status ${copyState}`} role="status" aria-live="polite">
                {copyState === 'success' ? 'requestId 已复制到剪贴板。' : '复制失败，请手动选择 requestId 并复制。'}
              </p>
            )}
          </div>
        )}

        {(onRetry || onBack) && (
          <div className="failure-notice__actions">
            {onBack && <button className="button secondary small-button" type="button" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" />返回编辑</button>}
            {onRetry && <button className="button primary small-button" type="button" onClick={onRetry}><RotateCcw size={14} aria-hidden="true" />重试写入</button>}
          </div>
        )}
      </div>
    </section>
  )
}
