import React, { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import type { Anchor, Annotation, ContentResponse, Locator, SelectionState } from "../types";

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

interface Cell {
  r: number;
  c: number;
  text: string;
  formula?: string | null;
}

interface Sheet {
  name: string;
  columns: number;
  rows: Cell[][];
  firstRow: number;
  firstCol: number;
  truncated: boolean;
}

const MAX_ROWS = 400;
const MAX_COLS = 60;

function cellText(cell: XLSX.CellObject | undefined): { text: string; formula?: string | null } {
  if (!cell) return { text: "" };
  const formula = cell.f ? `=${cell.f}` : null;
  if (cell.v === undefined || cell.v === null) {
    if (cell.f) return { text: `=${cell.f}（未计算）`, formula };
    if (cell.w) return { text: cell.w, formula };
    return { text: "", formula };
  }
  if (cell.v instanceof Date) return { text: cell.v.toISOString().slice(0, 10), formula };
  if (cell.w !== undefined) return { text: String(cell.w), formula };
  return { text: String(cell.v), formula };
}

function readWorkbook(data: ArrayBuffer): Sheet[] {
  const wb = XLSX.read(data, { type: "array", cellFormula: true, cellDates: true, cellNF: true });
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const ref = ws["!ref"];
    if (!ref) return { name, columns: 0, rows: [], firstRow: 0, firstCol: 0, truncated: false };
    const range = XLSX.utils.decode_range(ref);
    const firstRow = range.s.r;
    const firstCol = range.s.c;
    const rowEnd = Math.min(range.e.r, firstRow + MAX_ROWS - 1);
    const colEnd = Math.min(range.e.c, firstCol + MAX_COLS - 1);
    const rows: Cell[][] = [];
    for (let r = firstRow; r <= rowEnd; r += 1) {
      const row: Cell[] = [];
      for (let c = firstCol; c <= colEnd; c += 1) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const info = cellText(ws[addr]);
        row.push({ r, c, text: info.text, formula: info.formula });
      }
      rows.push(row);
    }
    return {
      name,
      columns: colEnd - firstCol + 1,
      rows,
      firstRow,
      firstCol,
      truncated: rowEnd < range.e.r || colEnd < range.e.c,
    };
  });
}

function rangeOf(a: { r: number; c: number }, b: { r: number; c: number }) {
  return {
    r1: Math.min(a.r, b.r),
    c1: Math.min(a.c, b.c),
    r2: Math.max(a.r, b.r),
    c2: Math.max(a.c, b.c),
  };
}

function coord(r: number, c: number): string {
  return `${XLSX.utils.encode_col(c)}${r + 1}`;
}

function rangeLabel(a: { r: number; c: number }, b: { r: number; c: number }): string {
  const { r1, c1, r2, c2 } = rangeOf(a, b);
  const start = coord(r1, c1);
  const end = coord(r2, c2);
  return start === end ? start : `${start}:${end}`;
}

function parseRange(range: string | undefined | null): { r1: number; c1: number; r2: number; c2: number } | null {
  if (!range) return null;
  try {
    const d = XLSX.utils.decode_range(range);
    return { r1: d.s.r, c1: d.s.c, r2: d.e.r, c2: d.e.c };
  } catch {
    return null;
  }
}

export function SheetReader({
  docId,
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
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [activeName, setActiveName] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [anchorCell, setAnchorCell] = useState<{ r: number; c: number } | null>(null);
  const [focusCell, setFocusCell] = useState<{ r: number; c: number } | null>(null);
  const [flashRange, setFlashRange] = useState<{ sheet: string; r1: number; c1: number; r2: number; c2: number } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef<Record<string, HTMLTableCellElement | null>>({});
  const draggingRef = useRef(false);
  const anchorRef = useRef<{ r: number; c: number } | null>(null);
  const focusRef = useRef<{ r: number; c: number } | null>(null);
  const activeNameRef = useRef("");
  const jumpedRef = useRef(0);
  const restoredRef = useRef("");
  const flashTimer = useRef<number | null>(null);

  const revisionId = content.revision_id || undefined;
  const sheet = sheets.find((s) => s.name === activeName) || sheets[0];

  useEffect(() => {
    activeNameRef.current = activeName;
  }, [activeName]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/documents/${encodeURIComponent(docId)}/file`)
      .then((res) => {
        if (!res.ok) throw new Error(`文件读取失败 (${res.status})`);
        return res.arrayBuffer();
      })
      .then((buf) => {
        if (cancelled) return;
        const parsed = readWorkbook(buf);
        setSheets(parsed);
        setActiveName(parsed[0]?.name || "");
        setLoading(false);
        if (parsed[0]) onPositionChange({ kind: "sheet", revision_id: revisionId, sheet: parsed[0].name, cell: "A1" });
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || "表格加载失败");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  const annotationByCell = useMemo(() => {
    const map: Record<string, { id: string; color: string }> = {};
    for (const ann of annotations) {
      if (ann.anchor?.kind !== "sheet") continue;
      if (ann.anchor.sheet !== sheet?.name) continue;
      const rng = parseRange(ann.anchor.range || ann.anchor.cell);
      if (!rng) continue;
      let count = 0;
      for (let r = rng.r1; r <= rng.r2 && count < 800; r += 1) {
        for (let c = rng.c1; c <= rng.c2 && count < 800; c += 1) {
          map[`${r}:${c}`] = { id: ann.id, color: ann.color };
          count += 1;
        }
      }
    }
    return map;
  }, [annotations, sheet?.name]);

  const scrollToCell = (target: { r: number; c: number } | null, smooth = false) => {
    if (!target) return;
    const key = `${target.r}:${target.c}`;
    window.setTimeout(() => {
      cellRefs.current[key]?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "center", inline: "center" });
    }, 50);
  };

  const flashCell = (sheetName: string, range: { r1: number; c1: number; r2: number; c2: number } | null) => {
    if (!range) return;
    setFlashRange({ sheet: sheetName, ...range });
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashRange(null), 2000);
  };

  useEffect(() => {
    if (!jump || jump.nonce === jumpedRef.current) return;
    jumpedRef.current = jump.nonce;
    if (jump.locator.kind !== "sheet") return;
    const targetSheet = jump.locator.sheet || activeNameRef.current;
    const rng = parseRange(jump.locator.range);
    if (targetSheet) setActiveName(targetSheet);
    if (rng) {
      flashCell(targetSheet, rng);
      scrollToCell({ r: rng.r1, c: rng.c1 }, true);
    }
    window.setTimeout(() => scrollToCell(rng ? { r: rng.r1, c: rng.c1 } : null), 220);
  }, [jump]);

  useEffect(() => {
    if (!restoreAnchor || restoreAnchor.kind !== "sheet" || !sheets.length) return;
    const targetSheet = restoreAnchor.sheet || sheets[0].name;
    const key = `${content.revision_id || ""}:${targetSheet}:${restoreAnchor.cell || restoreAnchor.range || ""}`;
    if (restoredRef.current === key) return;
    restoredRef.current = key;
    setActiveName(targetSheet);
    const rng = parseRange(restoreAnchor.range || restoreAnchor.cell);
    if (rng) window.setTimeout(() => scrollToCell({ r: rng.r1, c: rng.c1 }), 120);
  }, [restoreAnchor, sheets, content.revision_id]);

  useEffect(() => {
    if (!activeAnnotationId) return;
    const ann = annotations.find((a) => a.id === activeAnnotationId);
    if (!ann || ann.anchor?.kind !== "sheet") return;
    const rng = parseRange(ann.anchor.range || ann.anchor.cell);
    if (ann.anchor.sheet) setActiveName(ann.anchor.sheet);
    flashCell(ann.anchor.sheet || activeNameRef.current, rng);
    if (rng) {
      scrollToCell({ r: rng.r1, c: rng.c1 }, true);
      window.setTimeout(() => scrollToCell({ r: rng.r1, c: rng.c1 }), 180);
    }
  }, [activeAnnotationId, annotations]);

  const buildSelection = () => {
    const a = anchorRef.current;
    const b = focusRef.current;
    const currentSheet = sheets.find((s) => s.name === activeNameRef.current);
    if (!a || !b || !currentSheet) return;
    const rng = rangeOf(a, b);
    const lines: string[] = [];
    let included = 0;
    for (let r = rng.r1; r <= rng.r2 && included < 140; r += 1) {
      for (let c = rng.c1; c <= rng.c2 && included < 140; c += 1) {
        const cell = currentSheet.rows[r - currentSheet.firstRow]?.[c - currentSheet.firstCol];
        if (cell?.text) {
          lines.push(`${coord(r, c)}: ${cell.text}`);
          included += 1;
        }
      }
    }
    const quote = lines.join("\n") || `${currentSheet.name}!${rangeLabel(a, b)}`;
    const range = rangeLabel(a, b);
    const first = cellRefs.current[`${rng.r1}:${rng.c1}`]?.getBoundingClientRect();
    const last = cellRefs.current[`${rng.r2}:${rng.c2}`]?.getBoundingClientRect();
    const rect = first && last
      ? { left: Math.min(first.left, last.left), top: Math.min(first.top, last.top), right: Math.max(first.right, last.right), bottom: Math.max(first.bottom, last.bottom) }
      : { left: window.innerWidth / 2 - 40, top: 180, right: window.innerWidth / 2 + 40, bottom: 210 };
    onSelect({
      anchor: { kind: "sheet", revision_id: revisionId, sheet: currentSheet.name, range, quote },
      quote,
      rect,
    });
    onPositionChange({ kind: "sheet", revision_id: revisionId, sheet: currentSheet.name, cell: coord(rng.r1, rng.c1) });
  };

  useEffect(() => {
    const handleUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      buildSelection();
    };
    window.addEventListener("mouseup", handleUp);
    return () => window.removeEventListener("mouseup", handleUp);
  });

  const onCellDown = (event: React.MouseEvent, r: number, c: number) => {
    if (event.button !== 0) return;
    event.preventDefault();
    draggingRef.current = true;
    anchorRef.current = { r, c };
    focusRef.current = { r, c };
    setAnchorCell({ r, c });
    setFocusCell({ r, c });
  };

  const onCellEnter = (r: number, c: number) => {
    if (!draggingRef.current) return;
    focusRef.current = { r, c };
    setFocusCell({ r, c });
  };

  const onCellDoubleClick = (r: number, c: number) => {
    const hit = annotationByCell[`${r}:${c}`];
    if (hit) onAnnotationClick(hit.id);
  };

  const selectedRange = anchorCell && focusCell ? rangeOf(anchorCell, focusCell) : null;
  const flashOnSheet = flashRange && flashRange.sheet === sheet?.name ? flashRange : null;

  return (
    <div className="sheet-reader" ref={gridRef}>
      {loading && <div className="reader-loading">正在读取工作簿…</div>}
      {error && (
        <div className="reader-error">
          <strong>表格无法打开</strong>
          <p>{error}</p>
        </div>
      )}
      {!loading && !error && sheet && (
        <>
          <div className="sheet-toolbar">
            <div className="sheet-tabs" role="tablist">
              {sheets.map((s) => (
                <button
                  key={s.name}
                  role="tab"
                  aria-selected={s.name === sheet.name}
                  className={s.name === sheet.name ? "sheet-tab active" : "sheet-tab"}
                  onClick={() => {
                    setActiveName(s.name);
                    onPositionChange({ kind: "sheet", revision_id: revisionId, sheet: s.name, cell: "A1" });
                  }}
                >
                  {s.name}
                </button>
              ))}
            </div>
            <div className="sheet-hint">拖拽或按住 Shift 选择单元格区域 · 双击高亮打开批注</div>
          </div>
          {sheet.truncated && <div className="sheet-warning">此工作表较大，当前仅显示前 {MAX_ROWS} 行、{MAX_COLS} 列。</div>}
          <div className="sheet-grid-wrap">
            <table className="sheet-grid" onMouseLeave={() => undefined}>
              <thead>
                <tr>
                  <th className="sheet-corner" />
                  {Array.from({ length: sheet.columns }, (_, i) => (
                    <th key={i} className="sheet-col-head">{XLSX.utils.encode_col(sheet.firstCol + i)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((row, ri) => (
                  <tr key={ri}>
                    <th className="sheet-row-head">{sheet.firstRow + ri + 1}</th>
                    {row.map((cell) => {
                      const key = `${cell.r}:${cell.c}`;
                      const isSelected =
                        selectedRange &&
                        cell.r >= selectedRange.r1 && cell.r <= selectedRange.r2 && cell.c >= selectedRange.c1 && cell.c <= selectedRange.c2;
                      const inFlash =
                        flashOnSheet &&
                        cell.r >= flashOnSheet.r1 && cell.r <= flashOnSheet.r2 && cell.c >= flashOnSheet.c1 && cell.c <= flashOnSheet.c2;
                      const ann = annotationByCell[key];
                      const classes = ["sheet-cell"];
                      if (isSelected) classes.push("selected");
                      if (inFlash) classes.push("flash");
                      if (ann) classes.push("annotated");
                      return (
                        <td
                          key={key}
                          ref={(el) => {
                            cellRefs.current[key] = el;
                          }}
                          className={classes.join(" ")}
                          title={cell.formula ? `公式：${cell.formula}` : undefined}
                          style={ann && !isSelected ? { background: `${ann.color}66` } : undefined}
                          onMouseDown={(event) => onCellDown(event, cell.r, cell.c)}
                          onMouseEnter={() => onCellEnter(cell.r, cell.c)}
                          onDoubleClick={() => onCellDoubleClick(cell.r, cell.c)}
                        >
                          {cell.text}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
