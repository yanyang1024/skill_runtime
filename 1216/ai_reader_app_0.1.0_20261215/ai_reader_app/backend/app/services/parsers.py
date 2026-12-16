from __future__ import annotations

import io
import math
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from itertools import zip_longest
from pathlib import Path
from typing import Any

from bs4 import BeautifulSoup, NavigableString, Tag
from markdown_it import MarkdownIt

from ..logging_config import get_logger

logger = get_logger("parsers")


class ParseError(RuntimeError):
    pass


@dataclass
class ParseResult:
    title: str | None
    blocks: list[dict[str, Any]] = field(default_factory=list)
    pages: list[dict[str, Any]] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)


def _clean(text: str) -> str:
    return re.sub(r"[ \t]+\n", "\n", text).strip("\n")


# ---------------------------------------------------------------------------
# Markdown


def _attr(token: Any, name: str) -> str | None:
    try:
        return token.attrGet(name)
    except Exception:
        attrs = getattr(token, "attrs", None) or {}
        return attrs.get(name)


def _safe_href(href: str | None) -> str | None:
    if not href:
        return None
    value = href.strip()
    if value.startswith(("http://", "https://", "mailto:")):
        return value
    return None


def _inline_from_md(children: list[Any] | None) -> tuple[str, list[dict[str, Any]]]:
    parts: list[str] = []
    runs: list[dict[str, Any]] = []
    styles: list[str] = []
    href: str | None = None
    pos = 0

    def add(value: str) -> None:
        nonlocal pos
        if not value:
            return
        start = pos
        pos += len(value)
        parts.append(value)
        if styles or href:
            runs.append({"start": start, "end": pos, "styles": list(styles), "href": href})

    for child in children or []:
        kind = child.type
        if kind in ("text", "code_inline"):
            add(child.content or "")
        elif kind == "softbreak":
            add("\n")
        elif kind == "hardbreak":
            add("\n")
        elif kind == "strong_open":
            styles.append("bold")
        elif kind == "strong_close":
            if "bold" in styles:
                styles.remove("bold")
        elif kind == "em_open":
            styles.append("italic")
        elif kind == "em_close":
            if "italic" in styles:
                styles.remove("italic")
        elif kind == "s_open":
            styles.append("strike")
        elif kind == "s_close":
            if "strike" in styles:
                styles.remove("strike")
        elif kind == "link_open":
            href = _safe_href(_attr(child, "href"))
        elif kind == "link_close":
            href = None
        elif kind == "image":
            add(child.content or "")
        elif kind == "html_inline":
            raw = (child.content or "").strip().lower()
            if raw in ("<br>", "<br/>", "<br />"):
                add("\n")
            # Other inline HTML is intentionally dropped; blocks are rendered from runs.
        elif kind == "html_block":
            continue
    return "".join(parts), runs


def parse_markdown(path: Path, filename: str) -> ParseResult:
    text = path.read_text(encoding="utf-8", errors="replace")
    md = MarkdownIt("commonmark", {"html": False, "linkify": False, "typographer": False}).enable("table").enable("strikethrough")
    tokens = md.parse(text)
    blocks: list[dict[str, Any]] = []
    title: str | None = None
    i = 0
    list_stack: list[dict[str, Any]] = []
    in_list_item = 0
    quote_depth = 0
    while i < len(tokens):
        tok = tokens[i]
        t = tok.type
        if t in ("bullet_list_open", "ordered_list_open"):
            list_stack.append({"ordered": t == "ordered_list_open", "n": int(tok.attrGet("start") or 1) if t == "ordered_list_open" else 1})
        elif t in ("bullet_list_close", "ordered_list_close"):
            if list_stack:
                list_stack.pop()
        elif t == "list_item_open":
            in_list_item += 1
        elif t == "list_item_close":
            in_list_item = max(0, in_list_item - 1)
        elif t == "blockquote_open":
            quote_depth += 1
        elif t == "blockquote_close":
            quote_depth = max(0, quote_depth - 1)
        elif t == "heading_open" and i + 1 < len(tokens) and tokens[i + 1].type == "inline":
            level = int(tok.tag[1]) if len(tok.tag) > 1 and tok.tag[1].isdigit() else 2
            body, runs = _inline_from_md(tokens[i + 1].children)
            body = _clean(body)
            if body:
                blocks.append({"kind": "heading", "level": level, "text": body, "inline_runs": runs, "meta": {"heading_level": level}})
                if title is None and level == 1:
                    title = body[:200]
            i += 2
        elif t == "inline":
            body, runs = _inline_from_md(tok.children)
            body = _clean(body)
            if body:
                if quote_depth:
                    kind, meta = "quote", {}
                elif in_list_item:
                    kind = "list_item"
                    marker = ""
                    if list_stack:
                        top = list_stack[-1]
                        marker = f"{top['n']}." if top["ordered"] else "•"
                        top["n"] += 1
                    meta = {"marker": marker}
                else:
                    kind, meta = "paragraph", {}
                blocks.append({"kind": kind, "level": 0, "text": body, "inline_runs": runs, "meta": meta})
        elif t in ("fence", "code_block"):
            body = (tok.content or "").rstrip("\n")
            if body:
                blocks.append({"kind": "code", "level": 0, "text": body, "inline_runs": [], "meta": {"lang": (tok.info or "").strip()}})
        elif t == "table_open":
            rows: list[list[str]] = []
            j = i + 1
            current: list[str] = []
            while j < len(tokens) and tokens[j].type != "table_close":
                cell_tok = tokens[j]
                if cell_tok.type == "tr_open":
                    current = []
                elif cell_tok.type == "tr_close":
                    rows.append(current)
                elif cell_tok.type == "inline":
                    body, _ = _inline_from_md(cell_tok.children)
                    current.append(_clean(body).replace("\n", " "))
                j += 1
            if rows:
                rendered = "\n".join(" | ".join(row) for row in rows)
                blocks.append({"kind": "table", "level": 0, "text": rendered, "inline_runs": [], "meta": {"rows": rows}})
            i = j
        i += 1
    for ordinal, block in enumerate(blocks):
        block["ordinal"] = ordinal
    return ParseResult(title=title or Path(filename).stem, blocks=blocks, pages=[], metadata={"source_format": "markdown"})


# ---------------------------------------------------------------------------
# HTML


_BLOCK_TAGS = ["h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "pre", "blockquote", "table", "dt", "dd", "figcaption"]
_DROP_TAGS = ["script", "style", "noscript", "template", "iframe", "object", "embed", "svg", "canvas", "form", "link", "meta", "base"]


def _inline_from_tag(tag: Tag) -> tuple[str, list[dict[str, Any]]]:
    parts: list[str] = []
    runs: list[dict[str, Any]] = []
    pos = 0
    styles_stack: list[list[str]] = []
    href_stack: list[str | None] = []

    style_map = {"b": "bold", "strong": "bold", "i": "italic", "em": "italic", "code": "code", "s": "strike", "strike": "strike", "del": "strike", "u": "underline"}
    skip_names = {"script", "style", "noscript", "template"}

    def current_styles() -> list[str]:
        out: list[str] = []
        for group in styles_stack:
            for s in group:
                if s not in out:
                    out.append(s)
        return out

    def current_href() -> str | None:
        for value in reversed(href_stack):
            if value:
                return value
        return None

    def walk(node: Any) -> None:
        nonlocal pos
        if isinstance(node, NavigableString):
            text = str(node)
            if not text:
                return
            text = re.sub(r"\s+", " ", text)
            if not text:
                return
            start = pos
            pos += len(text)
            parts.append(text)
            styles = current_styles()
            href = current_href()
            if styles or href:
                runs.append({"start": start, "end": pos, "styles": styles, "href": href})
            return
        if not isinstance(node, Tag):
            return
        name = (node.name or "").lower()
        if name in skip_names:
            return
        if name == "br":
            start = pos
            parts.append("\n")
            pos += 1
            return
        if name in style_map:
            styles_stack.append([style_map[name]])
        if name == "a":
            href_stack.append(_safe_href(node.get("href")))
        for child in node.children:
            walk(child)
        if name == "a":
            href_stack.pop()
        if name in style_map:
            styles_stack.pop()

    walk(tag)
    text = re.sub(r"[ \t]+\n", "\n", "".join(parts))
    text = re.sub(r"[ \t]{2,}", " ", text).strip()
    # Runs were computed on the pre-strip string; simplest safe path is to
    # rebuild plain text style runs only when stripping did not shift offsets.
    raw = "".join(parts)
    if text != raw.strip():
        # Re-map by trimming leading/trailing whitespace from runs.
        lead = len(raw) - len(raw.lstrip())
        tail = len(raw.rstrip())
        shifted: list[dict[str, Any]] = []
        for run in runs:
            start = max(run["start"], lead)
            end = min(run["end"], tail)
            if end > start:
                shifted.append({**run, "start": start - lead, "end": end - lead})
        runs = shifted
    return text, runs


def parse_html(path: Path, filename: str) -> ParseResult:
    raw = path.read_text(encoding="utf-8", errors="replace")
    soup = BeautifulSoup(raw, "html.parser")
    for tag in soup(_DROP_TAGS):
        tag.decompose()
    title = None
    if soup.title and soup.title.get_text(strip=True):
        title = soup.title.get_text(" ", strip=True)[:200]
    body = soup.body or soup
    candidates: list[Tag] = []
    for tag in body.find_all(_BLOCK_TAGS):
        # Only the outermost block candidate is emitted, so a <p> inside <li>
        # or <blockquote> is not duplicated.
        parent = tag.parent
        nested = False
        while parent is not None and parent is not body:
            if isinstance(parent, Tag) and parent.name in _BLOCK_TAGS:
                nested = True
                break
            parent = parent.parent
        if not nested:
            candidates.append(tag)

    blocks: list[dict[str, Any]] = []
    for tag in candidates:
        name = tag.name.lower()
        meta: dict[str, Any] = {}
        runs: list[dict[str, Any]] = []
        if name == "table":
            rows: list[list[str]] = []
            for tr in tag.find_all("tr"):
                cells = [re.sub(r"\s+", " ", cell.get_text(" ", strip=True)) for cell in tr.find_all(["th", "td"], recursive=False)]
                if cells:
                    rows.append(cells)
            if not rows:
                continue
            text = "\n".join(" | ".join(row) for row in rows)
            kind, level = "table", 0
            meta = {"rows": rows}
        elif name == "pre":
            text = tag.get_text().rstrip("\n")
            kind, level = "code", 0
        elif name == "blockquote":
            text, runs = _inline_from_tag(tag)
            kind, level = "quote", 0
        elif name == "li":
            text, runs = _inline_from_tag(tag)
            kind, level = "list_item", 0
            meta = {"marker": "•"}
        elif name.startswith("h") and len(name) == 2 and name[1].isdigit():
            level = int(name[1])
            text, runs = _inline_from_tag(tag)
            kind = "heading"
            meta = {"heading_level": level}
            if title is None and level == 1:
                title = text[:200]
        else:
            text, runs = _inline_from_tag(tag)
            kind, level = {"dt": "paragraph", "dd": "paragraph", "figcaption": "paragraph"}.get(name, "paragraph"), 0
        text = _clean(text)
        if not text:
            continue
        blocks.append({"kind": kind, "level": level, "text": text, "inline_runs": runs, "meta": meta})

    if not blocks:
        text = body.get_text("\n", strip=True)
        if text:
            blocks.append({"kind": "paragraph", "level": 0, "text": text, "inline_runs": [], "meta": {}})

    for ordinal, block in enumerate(blocks):
        block["ordinal"] = ordinal
    return ParseResult(title=title or Path(filename).stem, blocks=blocks, pages=[], metadata={"source_format": "html"})


# ---------------------------------------------------------------------------
# PDF


def parse_pdf(path: Path, filename: str, ocr: Any | None = None) -> ParseResult:
    try:
        import pymupdf
    except Exception as exc:  # pragma: no cover
        raise ParseError("PyMuPDF 不可用") from exc

    try:
        doc = pymupdf.open(str(path))
    except Exception as exc:
        raise ParseError(f"无法打开 PDF: {exc}") from exc
    if doc.needs_pass:
        doc.close()
        raise ParseError("PDF 已加密，当前不支持打开")

    pages: list[dict[str, Any]] = []
    raw_blocks: list[dict[str, Any]] = []
    all_sizes: list[float] = []
    try:
        for page_index, page in enumerate(doc):
            page_no = page_index + 1
            rect = page.rect
            width = float(rect.width) or 1.0
            height = float(rect.height) or 1.0
            rotation = float(page.rotation or 0)
            pages.append({"page": page_no, "width": width, "height": height, "rotation": rotation})
            try:
                data = page.get_text("dict")
            except Exception:
                data = {"blocks": []}
            page_has_text = False
            for block in data.get("blocks", []):
                if block.get("type") != 0:
                    continue
                lines = []
                max_size = 0.0
                for line in block.get("lines", []):
                    spans = line.get("spans", [])
                    line_text = "".join(str(span.get("text") or "") for span in spans)
                    if line_text:
                        lines.append(line_text)
                    for span in spans:
                        size = float(span.get("size") or 0)
                        if size > 0:
                            max_size = max(max_size, size)
                            all_sizes.append(size)
                text = _clean("\n".join(lines))
                if not text:
                    continue
                page_has_text = True
                bbox = block.get("bbox") or (0, 0, 0, 0)
                try:
                    r = pymupdf.Rect(bbox)
                    if rotation:
                        r = r * page.rotation_matrix
                    nx0 = min(1.0, max(0.0, float(r.x0) / width))
                    ny0 = min(1.0, max(0.0, float(r.y0) / height))
                    nx1 = min(1.0, max(0.0, float(r.x1) / width))
                    ny1 = min(1.0, max(0.0, float(r.y1) / height))
                    norm_bbox = [nx0, ny0, nx1, ny1]
                except Exception:
                    norm_bbox = [0.0, 0.0, 1.0, 1.0]
                raw_blocks.append(
                    {
                        "text": text,
                        "page": page_no,
                        "bbox": norm_bbox,
                        "font_size": max_size,
                        "line_count": len(lines),
                    }
                )
            if not page_has_text:
                pages[-1]["needs_ocr"] = True
        try:
            info = doc.metadata or {}
        except Exception:
            info = {}
        try:
            outline_raw = doc.get_toc(simple=True)[:300]
        except Exception:
            outline_raw = []
    finally:
        doc.close()

    all_sizes_sorted = sorted(all_sizes)
    median_size = all_sizes_sorted[len(all_sizes_sorted) // 2] if all_sizes_sorted else 11.0
    max_size = all_sizes_sorted[-1] if all_sizes_sorted else 11.0
    blocks: list[dict[str, Any]] = []
    for raw in raw_blocks:
        kind, level = "paragraph", 0
        if (
            raw["font_size"] >= max(12.0, median_size * 1.25)
            and raw["font_size"] >= max_size * 0.88
            and len(raw["text"]) <= 160
            and raw["line_count"] <= 3
        ):
            kind, level = "heading", 2
        blocks.append(
            {
                "kind": kind,
                "level": level,
                "text": raw["text"],
                "inline_runs": [],
                "page": raw["page"],
                "bbox": raw["bbox"],
                "meta": {"font_size": round(raw["font_size"], 2)},
            }
        )

    title = (info.get("title") or "").strip() or None
    metadata: dict[str, Any] = {"source_format": "pdf"}
    outline = []
    for entry in outline_raw:
        if len(entry) >= 3 and entry[2] and entry[2] > 0:
            outline.append({"level": int(entry[0]), "title": str(entry[1]), "page": int(entry[2])})
    metadata["outline"] = outline
    ocr_needed = [p["page"] for p in pages if p.get("needs_ocr")]
    applied_ocr_pages: set[int] = set()
    if ocr_needed and ocr is not None:
        try:
            ocr_result = ocr.recognize(str(path), pages=ocr_needed)
            for item in (getattr(ocr_result, "blocks", None) or []):
                text = _clean(str(item.get("text") or ""))
                if not text:
                    continue
                page_no = int(item.get("page") or 0)
                if page_no not in ocr_needed:
                    continue
                bbox = item.get("bbox")
                norm_bbox = None
                if isinstance(bbox, (list, tuple)) and len(bbox) >= 4:
                    try:
                        norm_bbox = [min(1.0, max(0.0, float(v))) for v in bbox[:4]]
                    except Exception:
                        norm_bbox = None
                blocks.append(
                    {
                        "kind": str(item.get("kind") or "paragraph"),
                        "level": int(item.get("level") or 0),
                        "text": text,
                        "inline_runs": [],
                        "page": page_no,
                        "bbox": norm_bbox,
                        "meta": {"ocr": True, "confidence": item.get("confidence"), "source": "ocr"},
                    }
                )
                applied_ocr_pages.add(page_no)
            if applied_ocr_pages:
                # Stable sort keeps parser reading order within normal pages and
                # inserts OCR blocks into their page position for mixed documents.
                blocks.sort(key=lambda blk: blk.get("page") or 0)
                metadata["ocr_applied_pages"] = sorted(applied_ocr_pages)
        except Exception as exc:  # OCR failure must not hide readable text pages
            metadata["ocr_error"] = f"{type(exc).__name__}: {exc}"[:500]
    metadata["ocr_pages"] = [p for p in ocr_needed if p not in applied_ocr_pages]
    for ordinal, block in enumerate(blocks):
        block["ordinal"] = ordinal
    if not title:
        title = next((b["text"] for b in blocks if b["kind"] == "heading" and b.get("text")), None)
    # The document object is closed; metadata was copied out above.
    return ParseResult(title=title or Path(filename).stem, blocks=blocks, pages=pages, metadata=metadata)


def _parse_pdf_fallback(path: Path, filename: str) -> ParseResult:
    try:
        from pypdf import PdfReader
    except Exception as exc:
        raise ParseError("无法解析 PDF") from exc
    try:
        reader = PdfReader(str(path))
    except Exception as exc:
        raise ParseError(f"无法打开 PDF: {exc}") from exc
    if reader.is_encrypted:
        raise ParseError("PDF 已加密，当前不支持打开")
    pages: list[dict[str, Any]] = []
    blocks: list[dict[str, Any]] = []
    for index, page in enumerate(reader.pages):
        page_no = index + 1
        box = page.mediabox
        width = float(box.width) or 1.0
        height = float(box.height) or 1.0
        pages.append({"page": page_no, "width": width, "height": height, "rotation": float(page.get("/Rotate", 0) or 0)})
        text = _clean(page.extract_text() or "")
        if text:
            blocks.append(
                {
                    "kind": "paragraph",
                    "level": 0,
                    "text": text,
                    "inline_runs": [],
                    "page": page_no,
                    "bbox": [0.0, 0.0, 1.0, 1.0],
                    "meta": {"fallback": True},
                    "ordinal": len(blocks),
                }
            )
    return ParseResult(title=Path(filename).stem, blocks=blocks, pages=pages, metadata={"source_format": "pdf", "outline": []})


# ---------------------------------------------------------------------------
# Excel (xlsx/xlsm). Legacy .xls is intentionally not advertised.


def _cell_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, datetime):
        return value.isoformat(sep=" ", timespec="seconds")
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, float) and math.isfinite(value) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def parse_xlsx(path: Path, filename: str) -> ParseResult:
    try:
        from openpyxl import load_workbook
    except Exception as exc:  # pragma: no cover
        raise ParseError("openpyxl 不可用") from exc
    try:
        # Content-addressed blobs have no file extension; openpyxl rejects an
        # extension-less path, so hand it a seekable stream instead.
        data = path.read_bytes()
        wb_f = load_workbook(io.BytesIO(data), data_only=False, read_only=True)
        wb_v = load_workbook(io.BytesIO(data), data_only=True, read_only=True)
    except Exception as exc:
        raise ParseError(f"无法打开 Excel 文件: {exc}") from exc

    blocks: list[dict[str, Any]] = []
    sheets: list[dict[str, Any]] = []
    cells = 0
    try:
        for ws_f in wb_f.worksheets:
            ws_v = wb_v[ws_f.title]
            sheet = ws_f.title
            sheets.append({"name": sheet, "rows": ws_f.max_row or 0, "columns": ws_f.max_column or 0})
            f_rows = ws_f.iter_rows()
            v_rows = ws_v.iter_rows()
            for row_f, row_v in zip_longest(f_rows, v_rows):
                for cell_f, cell_v in zip_longest(row_f or (), row_v or ()):
                    if cell_f is None and cell_v is None:
                        continue
                    formula_raw = getattr(cell_f, "value", None) if cell_f is not None else None
                    cached_raw = getattr(cell_v, "value", None) if cell_v is not None else None
                    formula = formula_raw if isinstance(formula_raw, str) and formula_raw.startswith("=") else None
                    if formula:
                        cached_text = _cell_text(cached_raw)
                        if cached_text:
                            text = cached_text
                        else:
                            text = f"={formula.lstrip('=')}（公式未计算）"
                    else:
                        text = _cell_text(cached_raw if cached_raw is not None else formula_raw)
                    if text == "":
                        continue
                    coord = getattr(cell_f, "coordinate", None) or getattr(cell_v, "coordinate", None)
                    row_idx = getattr(cell_f, "row", None) or getattr(cell_v, "row", None)
                    col_idx = getattr(cell_f, "column", None) or getattr(cell_v, "column", None)
                    blocks.append(
                        {
                            "kind": "cell",
                            "level": 0,
                            "text": text,
                            "inline_runs": [],
                            "page": None,
                            "bbox": None,
                            "sheet": sheet,
                            "cell_range": coord,
                            "meta": {
                                "sheet": sheet,
                                "cell": coord,
                                "row": row_idx,
                                "col": col_idx,
                                "formula": formula,
                                "cached": _cell_text(cached_raw) if formula else None,
                                "value_type": "formula" if formula else type(cached_raw if cached_raw is not None else formula_raw).__name__,
                            },
                            "ordinal": len(blocks),
                        }
                    )
                    cells += 1
                    if cells >= 25000:
                        break
                if cells >= 25000:
                    break
            if cells >= 25000:
                break
    finally:
        try:
            wb_f.close()
            wb_v.close()
        except Exception:
            pass
    return ParseResult(
        title=Path(filename).stem,
        blocks=blocks,
        pages=[],
        metadata={"source_format": "xlsx", "sheets": sheets, "truncated": cells >= 25000},
    )


def parse_document(path: Path, fmt: str, filename: str, ocr: Any | None = None) -> ParseResult:
    if fmt == "md":
        return parse_markdown(path, filename)
    if fmt == "html":
        return parse_html(path, filename)
    if fmt == "xlsx":
        return parse_xlsx(path, filename)
    if fmt == "pdf":
        try:
            if ocr is None:
                from ..adapters.ocr import make_ocr
                from ..config import get_settings

                ocr = make_ocr(get_settings())
            return parse_pdf(path, filename, ocr=ocr)
        except ParseError:
            raise
        except Exception as exc:
            logger.warning(
                "pdf primary parser failed, falling back to pypdf",
                extra={"event": "pdf_parser_fallback", "context": {"error": f"{type(exc).__name__}: {exc}"[:500]}},
            )
            return _parse_pdf_fallback(path, filename)
    raise ParseError(f"不支持的格式: {fmt}")
