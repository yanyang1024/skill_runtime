import React, { useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { TextLayer } from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Anchor, Annotation, ContentResponse, Locator, PageInfo, SelectionState } from "../types";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const BASE_SCALE = 1.28;
const PDF_ASSET_BASE = "/pdfjs/";

interface Props {
  docId: string;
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

interface PdfPageProps {
  pdfDoc: PDFDocumentProxy;
  pageInfo: PageInfo;
  revisionId?: string;
  annotations: Annotation[];
  scrollRoot: React.RefObject<HTMLDivElement | null>;
  onSelect: (selection: SelectionState) => void;
  onAnnotationClick: (id: string) => void;
  pulse: { rects: number[][]; nonce: number } | null;
}

function PdfPage({ pdfDoc, pageInfo, revisionId, annotations, scrollRoot, onSelect, onAnnotationClick, pulse }: PdfPageProps) {
  const pageNo = pageInfo.page;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState({ width: pageInfo.width * BASE_SCALE, height: pageInfo.height * BASE_SCALE });
  const [pulseVisible, setPulseVisible] = useState(false);
  const pulseTimer = useRef<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const root = scrollRoot.current || null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { root, rootMargin: "900px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRoot]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let textLayer: TextLayer | null = null;
    setError(null);
    (async () => {
      try {
        const page = await pdfDoc.getPage(pageNo);
        if (cancelled) return;
        const viewport = page.getViewport({ scale: BASE_SCALE });
        setSize({ width: viewport.width, height: viewport.height });
        const canvas = canvasRef.current;
        const textContainer = textRef.current;
        if (!canvas || !textContainer) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const renderParams: Record<string, unknown> = { canvasContext: ctx, viewport };
        if (dpr !== 1) renderParams.transform = [dpr, 0, 0, dpr, 0, 0];
        renderTask = page.render(renderParams as any);
        await renderTask.promise;
        if (cancelled) return;
        textContainer.replaceChildren();
        textLayer = new TextLayer({
          textContentSource: page.streamTextContent(),
          container: textContainer,
          viewport,
        });
        await textLayer.render();
        if (cancelled) return;
        // TextLayer computes its box with CSS round(); pin the exact pixel size
        // so selection boxes never depend on that newer CSS function.
        textContainer.style.width = `${viewport.width}px`;
        textContainer.style.height = `${viewport.height}px`;
        setRendered(true);
      } catch (err: any) {
        if (!cancelled && err?.name !== "RenderingCancelledException") {
          setError(err?.message || "这一页渲染失败");
        }
      }
    })();
    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        /* ignore */
      }
      try {
        textLayer?.cancel();
      } catch {
        /* ignore */
      }
    };
  }, [visible, pdfDoc, pageNo]);

  useEffect(() => {
    if (!pulse || !pulse.rects?.length) return;
    setPulseVisible(true);
    if (pulseTimer.current) window.clearTimeout(pulseTimer.current);
    pulseTimer.current = window.setTimeout(() => setPulseVisible(false), 2200);
    return () => {
      if (pulseTimer.current) window.clearTimeout(pulseTimer.current);
    };
    // Re-run only when a new jump happens; the parent re-renders on every
    // streamed token and would otherwise retrigger the pulse each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulse?.nonce]);

  const pageAnnotations = useMemo(
    () => annotations.filter((ann) => ann.anchor?.kind === "pdf" && ann.anchor.page === pageNo && (ann.anchor.rects?.length || 0) > 0),
    [annotations, pageNo],
  );

  const handleMouseUp = (event: React.MouseEvent) => {
    const pageEl = wrapRef.current;
    if (!pageEl) return;
    const pageRect = pageEl.getBoundingClientRect();
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      if (!pageEl.contains(range.commonAncestorContainer)) return;
      const quote = selection.toString().trim();
      if (!quote) return;
      const rects: number[][] = [];
      const clientRects = Array.from(range.getClientRects());
      for (const cr of clientRects) {
        const x0 = Math.max(pageRect.left, cr.left);
        const y0 = Math.max(pageRect.top, cr.top);
        const x1 = Math.min(pageRect.right, cr.right);
        const y1 = Math.min(pageRect.bottom, cr.bottom);
        if (x1 - x0 < 1 || y1 - y0 < 1) continue;
        rects.push([(x0 - pageRect.left) / pageRect.width, (y0 - pageRect.top) / pageRect.height, (x1 - pageRect.left) / pageRect.width, (y1 - pageRect.top) / pageRect.height]);
      }
      if (!rects.length) {
        const b = range.getBoundingClientRect();
        rects.push([
          Math.max(0, (b.left - pageRect.left) / pageRect.width),
          Math.max(0, (b.top - pageRect.top) / pageRect.height),
          Math.min(1, (b.right - pageRect.left) / pageRect.width),
          Math.min(1, (b.bottom - pageRect.top) / pageRect.height),
        ]);
      }
      const bounds = range.getBoundingClientRect();
      onSelect({
        anchor: { kind: "pdf", revision_id: revisionId, page: pageNo, rects, quote },
        quote,
        rect: { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom },
      });
      return;
    }
    // Collapsed selection: a click on an existing highlight opens its annotation.
    const x = (event.clientX - pageRect.left) / pageRect.width;
    const y = (event.clientY - pageRect.top) / pageRect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    const hit = pageAnnotations.find((ann) =>
      (ann.anchor.rects || []).some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]),
    );
    if (hit) onAnnotationClick(hit.id);
  };

  return (
    <div
      className="pdf-page"
      id={`pdf-page-${pageNo}`}
      data-pdf-page={pageNo}
      ref={wrapRef}
      style={{ width: size.width, height: size.height }}
      onMouseUp={handleMouseUp}
    >
      <canvas ref={canvasRef} className="pdf-canvas" />
      {!rendered && !error && <div className="pdf-page-loading">正在渲染第 {pageNo} 页…</div>}
      {error && <div className="pdf-page-error">第 {pageNo} 页：{error}</div>}
      <div className="pdf-highlights" aria-hidden="true">
        {pageAnnotations.map((ann) =>
          (ann.anchor.rects || []).map((r, i) => (
            <div
              key={`${ann.id}-${i}`}
              className="pdf-hl"
              style={{
                left: `${r[0] * 100}%`,
                top: `${r[1] * 100}%`,
                width: `${(r[2] - r[0]) * 100}%`,
                height: `${(r[3] - r[1]) * 100}%`,
                background: ann.color,
              }}
            />
          )),
        )}
        {pulseVisible &&
          pulse?.rects.map((r, i) => (
            <div
              key={`pulse-${i}`}
              className="pdf-hl pdf-pulse"
              style={{
                left: `${r[0] * 100}%`,
                top: `${r[1] * 100}%`,
                width: `${(r[2] - r[0]) * 100}%`,
                height: `${(r[3] - r[1]) * 100}%`,
              }}
            />
          ))}
      </div>
      <div
        ref={textRef}
        className="textLayer"
        style={{ "--total-scale-factor": BASE_SCALE, "--scale-round-x": "1px", "--scale-round-y": "1px" } as React.CSSProperties}
      />
    </div>
  );
}

export function PdfReader({
  docId,
  content,
  annotations,
  scrollRef,
  onSelect,
  onAnnotationClick,
  onPositionChange,
  restoreAnchor,
  jump,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastPageRef = useRef<number | null>(null);
  const jumpedRef = useRef(0);
  const restoredRef = useRef("");

  const pages = content.pages;

  useEffect(() => {
    let cancelled = false;
    setPdfDoc(null);
    setError(null);
    const task = pdfjsLib.getDocument({
      url: `/api/documents/${encodeURIComponent(docId)}/file`,
      cMapUrl: `${PDF_ASSET_BASE}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${PDF_ASSET_BASE}standard_fonts/`,
      wasmUrl: `${PDF_ASSET_BASE}wasm/`,
    });
    task.promise
      .then((doc) => {
        if (cancelled) return;
        setPdfDoc(doc);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || "PDF 加载失败");
      });
    return () => {
      cancelled = true;
      void task.destroy();
    };
  }, [docId]);

  useEffect(() => {
    if (!jump || jump.nonce === jumpedRef.current) return;
    jumpedRef.current = jump.nonce;
    if (jump.locator.kind !== "pdf" || !jump.locator.page) return;
    const el = document.getElementById(`pdf-page-${jump.locator.page}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [jump]);

  useEffect(() => {
    if (!restoreAnchor || restoreAnchor.kind !== "pdf" || !restoreAnchor.page) return;
    const key = `${content.revision_id || ""}:${restoreAnchor.page}`;
    if (restoredRef.current === key) return;
    restoredRef.current = key;
    window.setTimeout(() => {
      document.getElementById(`pdf-page-${restoreAnchor.page}`)?.scrollIntoView({ block: "start" });
    }, 80);
  }, [restoreAnchor, content.revision_id]);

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
        const containerRect = scroller.getBoundingClientRect();
        const targetY = containerRect.top + 120;
        let current: number | null = null;
        let lastTop = -Infinity;
        root.querySelectorAll<HTMLElement>("[data-pdf-page]").forEach((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.top <= targetY && rect.top >= lastTop) {
            lastTop = rect.top;
            current = Number(el.dataset.pdfPage);
          }
        });
        if (current === null) current = pages[0]?.page ?? null;
        if (current !== null && current !== lastPageRef.current) {
          lastPageRef.current = current;
          onPositionChange({ kind: "pdf", revision_id: content.revision_id || undefined, page: current });
        }
      });
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [scrollRef, onPositionChange, content.revision_id, pages]);

  if (error) {
    return (
      <div className="reader-error">
        <strong>PDF 无法打开</strong>
        <p>{error}</p>
      </div>
    );
  }

  return (
    <div className="pdf-reader" ref={rootRef}>
      {!pdfDoc && <div className="reader-loading">正在加载 PDF…</div>}
      <div className="pdf-pages">
        {pdfDoc &&
          pages.map((pageInfo) => (
            <PdfPage
              key={pageInfo.page}
              pdfDoc={pdfDoc}
              pageInfo={pageInfo}
              revisionId={content.revision_id || undefined}
              annotations={annotations}
              scrollRoot={scrollRef}
              onSelect={onSelect}
              onAnnotationClick={onAnnotationClick}
              pulse={
                jump && jump.locator.kind === "pdf" && jump.locator.page === pageInfo.page
                  ? { rects: jump.locator.rects || [], nonce: jump.nonce }
                  : null
              }
            />
          ))}
      </div>
      {pdfDoc && pages.length === 0 && <div className="reader-empty">这份 PDF 没有可渲染的页面。</div>}
    </div>
  );
}
