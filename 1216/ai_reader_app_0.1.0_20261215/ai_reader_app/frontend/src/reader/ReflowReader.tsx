import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Anchor, Annotation, Block, ContentResponse, Locator, SelectionState } from "../types";

interface Props {
  content: ContentResponse;
  annotations: Annotation[];
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onSelect: (selection: SelectionState) => void;
  onAnnotationClick: (id: string) => void;
  onPositionChange: (anchor: Anchor) => void;
  restoreAnchor: Anchor | null;
  jump: { locator: Locator; nonce: number } | null;
  activeAnnotationId?: string | null;
}

interface Segment {
  text: string;
  styles: string[];
  href?: string | null;
  annotation?: Annotation;
}

function buildSegments(block: Block, annotations: Annotation[]): Segment[] {
  const text = block.text || "";
  const len = text.length;
  if (!len) return [];
  const blockAnnotations = annotations.filter((ann) => ann.anchor?.kind === "text" && ann.anchor.ranges?.some((r) => r.block_id === block.id));
  const boundaries = new Set<number>([0, len]);
  for (const run of block.inline_runs || []) {
    if (run.start > 0 && run.start < len) boundaries.add(run.start);
    if (run.end > 0 && run.end < len) boundaries.add(run.end);
  }
  for (const ann of blockAnnotations) {
    for (const r of ann.anchor.ranges || []) {
      if (r.block_id !== block.id) continue;
      const start = Math.max(0, Math.min(len, r.start));
      const end = Math.max(start, Math.min(len, r.end));
      if (end > start) {
        boundaries.add(start);
        boundaries.add(end);
      }
    }
  }
  const points = Array.from(boundaries).sort((a, b) => a - b);
  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (b <= a) continue;
    const run = (block.inline_runs || []).find((r) => r.start <= a && r.end >= b);
    let annotation: Annotation | undefined;
    for (const ann of blockAnnotations) {
      const hit = (ann.anchor.ranges || []).some((r) => r.block_id === block.id && r.start <= a && r.end >= b);
      if (hit) {
        annotation = ann;
        break;
      }
    }
    segments.push({
      text: text.slice(a, b),
      styles: run?.styles || [],
      href: run?.href || null,
      annotation,
    });
  }
  return segments;
}

function BlockView({
  block,
  annotations,
  onAnnotationClick,
}: {
  block: Block;
  annotations: Annotation[];
  onAnnotationClick: (id: string) => void;
}) {
  const segments = useMemo(() => buildSegments(block, annotations), [block, annotations]);
  const content = segments.map((seg, index) => {
    const annotation = seg.annotation;
    const className = [annotation ? "hl" : "", seg.styles.includes("code") ? "inline-code" : ""].filter(Boolean).join(" ");
    const style = annotation ? ({ "--hl": annotation.color } as React.CSSProperties) : undefined;
    const inner = seg.styles.includes("bold") ? <strong>{seg.text}</strong> : seg.styles.includes("italic") ? <em>{seg.text}</em> : seg.text;
    const withCode = seg.styles.includes("code") ? <code className="inline-code">{inner}</code> : inner;
    const node = seg.href ? (
      <a
        href={seg.href}
        target="_blank"
        rel="noopener noreferrer"
        className={className || undefined}
        style={style}
        onClick={(event) => {
          if (annotation) {
            event.preventDefault();
            event.stopPropagation();
            onAnnotationClick(annotation.id);
          }
        }}
      >
        {withCode}
      </a>
    ) : (
      <span
        key={index}
        className={className || undefined}
        style={style}
        onClick={
          annotation
            ? (event) => {
                event.stopPropagation();
                onAnnotationClick(annotation.id);
              }
            : undefined
        }
      >
        {withCode}
      </span>
    );
    return <React.Fragment key={index}>{node}</React.Fragment>;
  });

  if (block.kind === "table" && Array.isArray(block.meta?.rows)) {
    const rows: string[][] = block.meta.rows;
    return (
      <div className="block block-table" data-block-id={block.id}>
        <table>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const marker = block.kind === "list_item" ? block.meta?.marker || "•" : undefined;
  return (
    <div
      className={`block block-${block.kind}`}
      data-block-id={block.id}
      data-marker={marker}
      data-level={block.level || undefined}
    >
      {block.kind === "code" ? <pre>{block.text}</pre> : <div className="block-text">{content}</div>}
    </div>
  );
}

function findNearestBlock(container: HTMLElement, root: HTMLElement): string | null {
  const containerRect = container.getBoundingClientRect();
  const targetY = containerRect.top + Math.min(140, containerRect.height * 0.25);
  const blocks = Array.from(root.querySelectorAll<HTMLElement>("[data-block-id]"));
  let candidate: string | null = null;
  let lastTop = -Infinity;
  for (const el of blocks) {
    const rect = el.getBoundingClientRect();
    if (rect.top <= targetY && rect.top >= lastTop) {
      lastTop = rect.top;
      candidate = el.dataset.blockId || null;
    }
  }
  if (candidate) return candidate;
  return blocks[0]?.dataset.blockId || null;
}

export function ReflowReader({
  content,
  annotations,
  scrollRef,
  onSelect,
  onAnnotationClick,
  onPositionChange,
  restoreAnchor,
  jump,
  activeAnnotationId,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [focusBlock, setFocusBlock] = useState<string | null>(null);
  const lastSavedRef = useRef<string | null>(null);
  const jumpedRef = useRef<number>(0);
  const restoredRef = useRef<string>("");

  const revisionId = content.revision_id || undefined;
  const textAnnotations = useMemo(() => annotations.filter((a) => a.anchor?.kind === "text"), [annotations]);
  const flashAnnotation = (id: string) => {
    const ann = textAnnotations.find((a) => a.id === id);
    const blockId = ann?.anchor.ranges?.[0]?.block_id;
    if (blockId) {
      setFocusBlock(blockId);
      window.setTimeout(() => setFocusBlock(null), 1800);
    }
  };

  useEffect(() => {
    if (activeAnnotationId) flashAnnotation(activeAnnotationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAnnotationId]);

  useEffect(() => {
    if (!jump || jump.nonce === jumpedRef.current) return;
    jumpedRef.current = jump.nonce;
    if (jump.locator.kind !== "text" || !jump.locator.block_id) return;
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(jump.locator.block_id)}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setFocusBlock(jump.locator.block_id);
      window.setTimeout(() => setFocusBlock(null), 1800);
    }
  }, [jump]);

  useEffect(() => {
    if (!restoreAnchor || content.blocks.length === 0) return;
    const key = `${content.revision_id || ""}:${restoreAnchor.kind}`;
    if (restoredRef.current === key) return;
    const blockId = restoreAnchor.kind === "text" ? restoreAnchor.block_ids?.[0] || restoreAnchor.ranges?.[0]?.block_id : undefined;
    if (!blockId) return;
    restoredRef.current = key;
    window.setTimeout(() => {
      rootRef.current?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"]`)?.scrollIntoView({ block: "start" });
    }, 60);
  }, [restoreAnchor, content.revision_id, content.blocks.length]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const root = rootRef.current;
        if (!root) return;
        const id = findNearestBlock(scroller, root);
        if (id && id !== lastSavedRef.current) {
          lastSavedRef.current = id;
          onPositionChange({ kind: "text", revision_id: revisionId, block_ids: [id], quote: "" });
        }
      });
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [onPositionChange, revisionId, scrollRef, content.revision_id]);

  const handleMouseUp = () => {
    const selection = window.getSelection();
    const root = rootRef.current;
    if (!selection || !root || selection.isCollapsed || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;
    const quote = selection.toString().trim();
    if (!quote) return;
    const blockEls = Array.from(root.querySelectorAll<HTMLElement>("[data-block-id]"));
    const ranges: { block_id: string; start: number; end: number }[] = [];
    const tableBlockIds: string[] = [];
    for (const el of blockEls) {
      if (!range.intersectsNode(el)) continue;
      const blockId = el.dataset.blockId;
      if (!blockId) continue;
      // Table cells are rendered from structured rows, so their DOM text does
      // not map 1:1 to the stored plain-text offsets. Select the whole block.
      if (el.classList.contains("block-table")) {
        tableBlockIds.push(blockId);
        continue;
      }
      const blockLen = (el.textContent || "").length;
      let start = 0;
      let end = blockLen;
      if (el.contains(range.startContainer)) {
        const r = document.createRange();
        r.selectNodeContents(el);
        r.setEnd(range.startContainer, range.startOffset);
        start = r.toString().length;
      }
      if (el.contains(range.endContainer)) {
        const r = document.createRange();
        r.selectNodeContents(el);
        r.setEnd(range.endContainer, range.endOffset);
        end = r.toString().length;
      }
      if (end > start) ranges.push({ block_id: blockId, start, end });
    }
    if (!ranges.length && !tableBlockIds.length) return;
    const rect = range.getBoundingClientRect();
    onSelect({
      anchor: {
        kind: "text",
        revision_id: revisionId,
        ...(ranges.length ? { ranges } : {}),
        ...(tableBlockIds.length ? { block_ids: tableBlockIds } : {}),
        quote,
      },
      quote,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
    });
  };

  return (
    <div className="reflow-reader" ref={rootRef} onMouseUp={handleMouseUp}>
      <article className="reflow-page">
        {content.blocks.map((block) => (
          <div key={block.id} className={focusBlock === block.id ? "block-focus-wrap" : undefined}>
            <BlockView block={block} annotations={textAnnotations} onAnnotationClick={onAnnotationClick} />
          </div>
        ))}
      </article>
    </div>
  );
}
