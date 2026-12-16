from __future__ import annotations

import re
import sqlite3
from typing import Any

from ..db import loads
from ..search import search_blocks

MAX_EVIDENCE_ITEMS = 14
MAX_ITEM_CHARS = 2600
MAX_TOTAL_CHARS = 18000


def _norm(text: str) -> str:
    return re.sub(r"\s+", "", text or "").lower()


def _clip(text: str, limit: int = MAX_ITEM_CHARS) -> str:
    text = text or ""
    if len(text) <= limit:
        return text
    return text[:limit].rstrip() + "\n…（内容过长已截断）"


def get_document_and_blocks(conn: sqlite3.Connection, document_id: str) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    doc_row = conn.execute("SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL", (document_id,)).fetchone()
    if not doc_row:
        return None, []
    doc = dict(doc_row)
    if not doc.get("current_revision_id"):
        return doc, []
    rows = conn.execute(
        "SELECT * FROM blocks WHERE revision_id = ? ORDER BY ordinal",
        (doc["current_revision_id"],),
    ).fetchall()
    blocks: list[dict[str, Any]] = []
    for row in rows:
        block = dict(row)
        block["inline_runs"] = loads(block.get("inline_runs"), [])
        block["bbox"] = loads(block.get("bbox"), None)
        block["meta"] = loads(block.get("meta"), {})
        blocks.append(block)
    return doc, blocks


def block_locator(block: dict[str, Any]) -> dict[str, Any]:
    if block.get("kind") == "cell":
        return {
            "kind": "sheet",
            "sheet": block.get("sheet"),
            "range": block.get("cell_range") or block["meta"].get("cell"),
            "block_id": block["id"],
        }
    if block.get("page") and block.get("bbox"):
        return {"kind": "pdf", "page": int(block["page"]), "rects": [block["bbox"]], "block_id": block["id"]}
    return {"kind": "text", "block_id": block["id"]}


def _ev(source: str, title: str, text: str, locator: dict[str, Any], block_id: str | None = None, **extra: Any) -> dict[str, Any]:
    item = {
        "source": source,
        "title": title,
        "text": text,
        "locator": locator,
        "block_id": block_id,
    }
    item.update(extra)
    return item


def _parse_range(cell_range: str | None) -> tuple[int, int, int, int] | None:
    if not cell_range:
        return None
    m = re.match(r"^\s*\$?([A-Za-z]{1,3})\$?(\d+)(?:\s*:\s*\$?([A-Za-z]{1,3})\$?(\d+))?\s*$", cell_range)
    if not m:
        return None

    def col_num(letters: str) -> int:
        value = 0
        for ch in letters.upper():
            value = value * 26 + (ord(ch) - 64)
        return value

    c1, r1 = col_num(m.group(1)), int(m.group(2))
    c2 = col_num(m.group(3)) if m.group(3) else c1
    r2 = int(m.group(4)) if m.group(4) else r1
    return min(r1, r2), min(c1, c2), max(r1, r2), max(c1, c2)


def _pdf_overlap_score(block_bbox: list[float] | None, rects: list[list[float]]) -> float:
    if not block_bbox or len(block_bbox) < 4:
        return 0.0
    bx0, by0, bx1, by1 = block_bbox[:4]
    score = 0.0
    for rect in rects or []:
        if not isinstance(rect, list) or len(rect) < 4:
            continue
        x0, y0, x1, y1 = rect[:4]
        ix = max(0.0, min(bx1, x1) - max(bx0, x0))
        iy = max(0.0, min(by1, y1) - max(by0, y0))
        score += ix * iy
    return score


def _neighbors(blocks: list[dict[str, Any]], index: int) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for offset, label in ((-1, "前文"), (1, "后文")):
        j = index + offset
        if 0 <= j < len(blocks):
            b = blocks[j]
            if b.get("text") and b["kind"] not in ("cell",):
                out.append(_ev("doc", label, b["text"], block_locator(b), b["id"], neighbor=True))
    return out


def _section_context(
    blocks: list[dict[str, Any]],
    center_indices: list[int],
    existing_ids: set[str],
    *,
    include_indices: set[int] | None = None,
    page_only: int | None = None,
    max_before: int = 3,
    max_after: int = 7,
    max_chars: int = 3200,
) -> list[dict[str, Any]]:
    """Expand a (usually short) selection to its local section.

    Backwards stops after including the nearest heading; forwards stops before
    the next heading. This keeps a list intro and all of its items together
    without pulling in the next section.
    """
    indices = sorted(set(center_indices))
    if not indices:
        return []
    first, last = indices[0], indices[-1]
    picked: list[tuple[int, dict[str, Any]]] = []
    total = 0
    # A partially selected block (e.g. one phrase inside a list item) is placed
    # in its original document position so list membership stays unambiguous.
    for idx in indices:
        if idx in (include_indices or set()) and 0 <= idx < len(blocks):
            b = blocks[idx]
            if b.get("text"):
                picked.append((idx, b))
                total += len(b["text"])
    i, count = first - 1, 0
    while i >= 0 and count < max_before:
        b = blocks[i]
        if page_only is not None and b.get("page") != page_only:
            break
        i -= 1
        if b.get("kind") == "cell" or not b.get("text") or b["id"] in existing_ids:
            continue
        picked.append((i + 1, b))
        count += 1
        total += len(b["text"])
        if b.get("kind") == "heading":
            break
    i, count = last + 1, 0
    while i < len(blocks) and count < max_after:
        b = blocks[i]
        if page_only is not None and b.get("page") != page_only:
            break
        i += 1
        if b.get("kind") == "cell" or not b.get("text") or b["id"] in existing_ids:
            continue
        # Do not walk into the next section; the heading itself is a boundary.
        if b.get("kind") == "heading" and count > 0:
            break
        picked.append((i - 1, b))
        count += 1
        total += len(b["text"])
        if total >= max_chars:
            break
    picked.sort(key=lambda pair: pair[0])
    out: list[dict[str, Any]] = []
    for _idx, b in picked:
        out.append(_ev("doc", "所在小节", b["text"], block_locator(b), b["id"], neighbor=True))
    return out


def _resolve_text_anchor(
    anchor: dict[str, Any],
    block_map: dict[str, dict[str, Any]],
    ordered_blocks: list[dict[str, Any]],
    index_map: dict[str, int],
    expansion: str,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    ranges = anchor.get("ranges") or []
    seen_ids: set[str] = set()
    selected_indices: list[int] = []
    partial_block_ids: list[str] = []
    for rng in ranges:
        if not isinstance(rng, dict):
            continue
        block = block_map.get(str(rng.get("block_id") or ""))
        if not block:
            continue
        text = block["text"]
        try:
            start = max(0, min(len(text), int(rng.get("start") or 0)))
            end = max(start, min(len(text), int(rng.get("end") or len(text))))
        except Exception:
            start, end = 0, len(text)
        selected = text[start:end] if end > start else text
        if not selected.strip():
            selected = text
            start, end = 0, len(text)
        locator = block_locator(block)
        locator = {**locator, "start": start, "end": end}
        out.append(_ev("doc", "选区", selected, locator, block["id"]))
        seen_ids.add(block["id"])
        if block["id"] in index_map:
            selected_indices.append(index_map[block["id"]])
        # A phrase inside a sentence/list item is ambiguous on its own. When the
        # caller asks for surrounding context, include the complete containing
        # block as well as the exact selected fragment.
        if expansion in ("neighbors", "section") and len(selected) < len(text) and block["id"] not in partial_block_ids:
            partial_block_ids.append(block["id"])
    if expansion == "neighbors" and partial_block_ids:
        for bid in partial_block_ids:
            b = block_map.get(bid)
            if b and b.get("text"):
                out.append(_ev("doc", "所在段落", b["text"], block_locator(b), b["id"], neighbor=True))
    if not out:
        # Some callers only have block_ids (for example a citation-created anchor).
        for block_id in anchor.get("block_ids") or []:
            block = block_map.get(str(block_id))
            if block and block["id"] not in seen_ids and block.get("text"):
                out.append(_ev("doc", block.get("kind", "原文"), block["text"], block_locator(block), block["id"]))
                seen_ids.add(block["id"])
                if block["id"] in index_map:
                    selected_indices.append(index_map[block["id"]])
    if not out and anchor.get("quote"):
        quote = str(anchor["quote"]).strip()
        needle = _norm(quote)
        if needle:
            for block in ordered_blocks:
                if needle and needle in _norm(block["text"]):
                    out.append(_ev("doc", "选区（按原文匹配）", quote, block_locator(block), block["id"], verified=True))
                    seen_ids.add(block["id"])
                    if block["id"] in index_map:
                        selected_indices.append(index_map[block["id"]])
                    break
    if expansion == "neighbors" and selected_indices:
        idx = min(selected_indices)
        neighbors = [n for n in _neighbors(ordered_blocks, idx) if n["block_id"] not in seen_ids]
        out.extend(neighbors[:2])
    elif expansion == "section" and selected_indices:
        partial_indices = {index_map[bid] for bid in partial_block_ids if bid in index_map}
        out.extend(_section_context(ordered_blocks, selected_indices, seen_ids, include_indices=partial_indices))
    return out


def _resolve_pdf_anchor(
    anchor: dict[str, Any],
    ordered_blocks: list[dict[str, Any]],
    index_map: dict[str, int],
    expansion: str,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    try:
        page = int(anchor.get("page") or 0)
    except Exception:
        page = 0
    rects = anchor.get("rects") or []
    rects = [r for r in rects if isinstance(r, list) and len(r) >= 4]
    quote = str(anchor.get("quote") or "").strip()
    page_blocks = [(i, b) for i, b in enumerate(ordered_blocks) if b.get("page") == page and b.get("bbox") and b.get("text")]
    explicit = set(str(x) for x in (anchor.get("block_ids") or []))
    chosen: list[tuple[int, dict[str, Any]]] = []
    if explicit:
        chosen = [(index_map[b["id"]], b) for b in ordered_blocks if b["id"] in explicit and b["id"] in index_map]
    else:
        scored = sorted((( _pdf_overlap_score(b.get("bbox"), rects), i, b) for i, b in page_blocks), key=lambda x: (-x[0], x[1]))
        chosen = [(i, b) for score, i, b in scored if score > 0.00015][:3]
        if not chosen and quote:
            needle = _norm(quote)
            for i, b in page_blocks:
                if needle and (needle in _norm(b["text"]) or _norm(b["text"]) in needle):
                    chosen.append((i, b))
                    if _norm(quote) in _norm(b["text"]):
                        break
        if not chosen:
            chosen = [(i, b) for i, b in page_blocks[:1]]
    chosen.sort(key=lambda x: x[0])
    combined_norm = _norm("\n".join(b["text"] for _, b in chosen))
    for i, b in chosen[:3]:
        locator = {"kind": "pdf", "page": page, "rects": [b["bbox"]], "block_id": b["id"]}
        out.append(_ev("doc", b.get("kind", "原文"), b["text"], locator, b["id"]))
    if quote and _norm(quote) not in combined_norm:
        # PDF text extraction and the browser text layer can differ at line breaks.
        # Keep the user's exact browser selection as a first-class evidence snapshot.
        out.insert(
            0,
            _ev(
                "doc",
                f"第 {page} 页选区",
                quote,
                {"kind": "pdf", "page": page, "rects": rects, "block_id": None},
                None,
                selection_snapshot=True,
            ),
        )
    if expansion == "neighbors" and chosen:
        idx = chosen[0][0]
        neighbors = [n for n in _neighbors(ordered_blocks, idx) if n["block_id"] not in {b["id"] for _, b in chosen}]
        out.extend(neighbors[:1])
    elif expansion == "section" and chosen:
        existing = {b["id"] for _, b in chosen}
        out.extend(_section_context(ordered_blocks, [i for i, _ in chosen], existing, page_only=page, max_before=2, max_after=4))
    return out


def _resolve_sheet_anchor(anchor: dict[str, Any], ordered_blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    sheet = str(anchor.get("sheet") or "")
    cell_range = anchor.get("range") or anchor.get("cell_range")
    parsed = _parse_range(cell_range)
    selected: list[dict[str, Any]] = []
    for block in ordered_blocks:
        if block.get("kind") != "cell" or (sheet and block.get("sheet") != sheet):
            continue
        meta = block.get("meta") or {}
        row, col = meta.get("row"), meta.get("col")
        if parsed and row is not None and col is not None:
            r1, c1, r2, c2 = parsed
            if not (r1 <= int(row) <= r2 and c1 <= int(col) <= c2):
                continue
        selected.append(block)
    if not selected and anchor.get("quote"):
        return [_ev("doc", f"{sheet} 选区" if sheet else "表格选区", str(anchor["quote"]), {"kind": "sheet", "sheet": sheet, "range": cell_range}, None)]
    selected = selected[:90]
    lines = [f"{b.get('cell_range') or b['meta'].get('cell') or ''}: {b['text']}" for b in selected]
    title = f"{sheet}!{cell_range}" if sheet and cell_range else (sheet or "表格选区")
    text = "\n".join(lines)
    if len(selected) >= 90:
        text += "\n…（选区较大，仅包含前 90 个非空单元格）"
    return [
        _ev(
            "doc",
            title,
            text,
            {"kind": "sheet", "sheet": sheet, "range": cell_range, "block_ids": [b["id"] for b in selected]},
            selected[0]["id"] if selected else None,
        )
    ]


def _evidence_sort_key(item: dict[str, Any]) -> int:
    # Selection snapshots first, selected ranges next, neighbors after.
    if item.get("selection_snapshot"):
        return 0
    if item.get("neighbor"):
        return 2
    locator = item.get("locator") or {}
    return 1 if locator.get("kind") in ("text", "pdf", "sheet") else 3


def _finalize(evidence: list[dict[str, Any]], warnings: list[str], kb_ids: list[str]) -> dict[str, Any]:
    # Deduplicate by source + block + selected text.
    unique: list[dict[str, Any]] = []
    seen: set[tuple[Any, ...]] = set()
    for item in evidence:
        locator = item.get("locator") or {}
        key = (
            item.get("source"),
            item.get("block_id"),
            locator.get("page"),
            locator.get("start"),
            locator.get("end"),
            locator.get("range"),
            _norm(item.get("text", ""))[:160],
        )
        if key in seen:
            continue
        seen.add(key)
        unique.append(item)
    unique.sort(key=_evidence_sort_key)
    selected = unique[:MAX_EVIDENCE_ITEMS]
    total = 0
    out: list[dict[str, Any]] = []
    for item in selected:
        text = _clip(str(item.get("text") or ""))
        if total + len(text) > MAX_TOTAL_CHARS:
            if out:
                warnings.append("原文片段较多，超出上下文预算的部分已省略")
                break
            text = _clip(text, MAX_TOTAL_CHARS)
        total += len(text)
        out.append({**item, "text": text, "eid": f"E{len(out) + 1}"})
    doc_items = [i for i in out if i.get("source") == "doc"]
    counts = {
        "doc": len(doc_items),
        "kb": len(out) - len(doc_items),
        "total": len(out),
        "chars": total,
    }
    return {"evidence": out, "counts": counts, "warnings": warnings, "kb_ids": kb_ids}


def build_evidence(
    conn: sqlite3.Connection,
    doc: dict[str, Any],
    *,
    anchors: list[dict[str, Any]] | None,
    include_document: bool = False,
    question: str = "",
    kb_ids: list[str] | None = None,
    include_neighbors: bool = True,
    use_kb: bool = True,
    context_scope: str = "auto",
) -> dict[str, Any]:
    doc_id = doc["id"]
    _, ordered_blocks = get_document_and_blocks(conn, doc_id)
    if not doc.get("current_revision_id") or not ordered_blocks:
        return {"evidence": [], "counts": {"doc": 0, "kb": 0, "total": 0, "chars": 0}, "warnings": ["文档尚未解析完成或没有可读文本"], "kb_ids": kb_ids or []}
    block_map = {b["id"]: b for b in ordered_blocks}
    index_map = {b["id"]: i for i, b in enumerate(ordered_blocks)}
    anchors = [a for a in (anchors or []) if isinstance(a, dict)]
    evidence: list[dict[str, Any]] = []
    warnings: list[str] = []

    # How much surrounding text to attach to the selection:
    #   selection -> exact selection only
    #   neighbors -> one block before/after
    #   section   -> nearest heading + nearby blocks, stopping at the next heading
    #   auto      -> section for short selections (terms, phrases, list fragments),
    #                otherwise neighbors. Batches (3+ selections) never expand.
    short_selection = any(0 < len(re.sub(r"\s+", " ", str(a.get("quote") or "")).strip()) <= 48 for a in anchors)
    if not include_neighbors or len(anchors) > 2:
        expansion = "none"
    elif context_scope == "selection":
        expansion = "none"
    elif context_scope == "neighbors":
        expansion = "neighbors"
    elif context_scope == "section":
        expansion = "section"
    else:  # auto
        expansion = "section" if short_selection else "neighbors"

    for anchor in anchors:
        kind = anchor.get("kind")
        if kind == "text":
            evidence.extend(_resolve_text_anchor(anchor, block_map, ordered_blocks, index_map, expansion))
        elif kind == "pdf":
            evidence.extend(_resolve_pdf_anchor(anchor, ordered_blocks, index_map, expansion))
        elif kind == "sheet":
            evidence.extend(_resolve_sheet_anchor(anchor, ordered_blocks))

    # Whole-document / no-selection questions: retrieve via FTS, then fill with leading prose.
    want_whole = include_document or not anchors
    if not want_whole and not any(e.get("source") == "doc" and e.get("text") for e in evidence):
        # Anchors from an older revision (for example after a copy was edited) can
        # no longer be located. Fall back to full-text retrieval rather than
        # sending the model an empty evidence list.
        want_whole = True
        warnings.append("选区未能在文档当前版本中定位，已改为按问题检索全文")
    if want_whole:
        hits = search_blocks(conn, question, document_id=doc_id, limit=6) if question else []
        seen_ids = {e.get("block_id") for e in evidence if e.get("block_id")}
        for hit in hits:
            block = block_map.get(hit["id"])
            if not block or block["id"] in seen_ids:
                continue
            evidence.append(_ev("doc", block.get("kind", "原文"), block["text"], block_locator(block), block["id"], retrieved=True))
            seen_ids.add(block["id"])
        if len(evidence) < 3:
            for block in ordered_blocks:
                if block["kind"] in ("cell", "code") or not block["text"]:
                    continue
                if block["id"] in seen_ids:
                    continue
                evidence.append(_ev("doc", block.get("kind", "原文"), block["text"], block_locator(block), block["id"], retrieved=True))
                seen_ids.add(block["id"])
                if len(evidence) >= 6:
                    break

    kb_ids = list(dict.fromkeys(str(x) for x in (kb_ids or []) if x))
    if use_kb and kb_ids:
        from ..adapters.kb import KBError, make_kb
        from ..config import get_settings

        try:
            kb = make_kb(get_settings())
            query = question.strip() or (str(anchors[0].get("quote") or "").strip() if anchors else "")
            hits = kb.search(query or doc["title"], kb_ids, limit=4)
            for hit in hits:
                title = f"{hit.get('kb_name') or '知识库'}｜{hit.get('title') or '片段'}"
                evidence.append(
                    _ev(
                        "kb",
                        title,
                        str(hit.get("content") or ""),
                        hit.get("locator") or {"kind": "kb"},
                        None,
                        kb_id=hit.get("kb_id"),
                        kb_name=hit.get("kb_name"),
                        score=hit.get("score"),
                    )
                )
        except KBError as exc:
            warnings.append(f"知识库检索失败：{exc}")
        except Exception as exc:
            warnings.append(f"知识库检索失败：{type(exc).__name__}: {exc}")

    return _finalize(evidence, warnings, kb_ids)


def format_evidence_for_prompt(evidence: list[dict[str, Any]]) -> str:
    blocks: list[str] = []
    for item in evidence:
        label = "外部知识库" if item.get("source") == "kb" else "原文"
        blocks.append(f"[{item['eid']}] {item.get('title') or label}\n内容：\n{item.get('text') or ''}")
    return "\n\n".join(blocks)


def evidence_public(manifest: dict[str, Any]) -> list[dict[str, Any]]:
    """Compact metadata for the UI's context chip (no full text)."""
    out: list[dict[str, Any]] = []
    for item in manifest.get("evidence") or []:
        out.append(
            {
                "eid": item.get("eid"),
                "source": item.get("source"),
                "title": item.get("title"),
                "snippet": _clip(str(item.get("text") or ""), 160),
                "locator": item.get("locator") or {},
                "block_id": item.get("block_id"),
            }
        )
    return out
