from __future__ import annotations

import re
import sqlite3
from typing import Any

from .db import loads

CJK = r"\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff"
CJK_RE = re.compile(f"[{CJK}]+")
WORD_RE = re.compile(r"[a-zA-Z0-9_]+")
_CJK_CHAR_RE = re.compile(f"[{CJK}]")


def _is_cjk(ch: str) -> bool:
    return bool(_CJK_CHAR_RE.match(ch))


def index_tokens(text: str) -> str:
    """Application-side tokenizer: CJK unigrams + bigrams and lowercase word tokens."""
    lower = (text or "").lower()
    tokens: list[str] = []
    for chunk in CJK_RE.findall(lower):
        tokens.extend(list(chunk))
        tokens.extend(chunk[i : i + 2] for i in range(len(chunk) - 1))
    for chunk in WORD_RE.findall(lower):
        tokens.append(chunk)
        if len(chunk) > 3:
            # Helps partial identifier / long word matches without a prefix index.
            tokens.extend(chunk[i : i + 3] for i in range(0, len(chunk) - 2, 2))
    return " ".join(tokens)


def query_tokens(text: str) -> list[str]:
    lower = (text or "").lower()
    tokens: list[str] = []
    for chunk in CJK_RE.findall(lower):
        if len(chunk) == 1:
            tokens.append(chunk)
        else:
            tokens.extend(chunk[i : i + 2] for i in range(len(chunk) - 1))
    for word in WORD_RE.findall(lower):
        if len(word) >= 2:
            tokens.append(word)
    # Preserve order, unique.
    seen: set[str] = set()
    out: list[str] = []
    for token in tokens:
        if token not in seen:
            seen.add(token)
            out.append(token)
    return out


def fts_match_expression(text: str) -> str | None:
    tokens = query_tokens(text)
    if not tokens:
        return None
    return " AND ".join('"' + token.replace('"', '""') + '"' for token in tokens)


def _snippet(text: str, query: str, length: int = 190) -> str:
    clean = re.sub(r"\s+", " ", text or "").strip()
    if len(clean) <= length:
        return clean
    lower = clean.lower()
    positions: list[int] = []
    q = query.lower().strip()
    if q:
        positions.append(lower.find(q))
    for token in query_tokens(query):
        positions.append(lower.find(token))
    positions = [p for p in positions if p >= 0]
    start = max(0, (min(positions) if positions else 0) - 45)
    end = min(len(clean), start + length)
    prefix = "…" if start > 0 else ""
    suffix = "…" if end < len(clean) else ""
    return prefix + clean[start:end] + suffix


def search_blocks(
    conn: sqlite3.Connection,
    query: str,
    *,
    document_id: str | None = None,
    limit: int = 8,
) -> list[dict[str, Any]]:
    expression = fts_match_expression(query)
    if not expression:
        return []
    params: list[Any] = [expression]
    doc_clause = ""
    if document_id:
        doc_clause = " AND d.id = ?"
        params.append(document_id)
    params.append(max(limit * 4, limit))
    sql = f"""
        SELECT b.id, b.revision_id, b.ordinal, b.kind, b.level, b.text, b.page, b.bbox,
               b.sheet, b.cell_range, b.meta,
               d.id AS document_id, d.title AS document_title, d.format AS document_format,
               bm25(block_fts) AS rank
        FROM block_fts
        JOIN blocks b ON b.id = block_fts.block_id
        JOIN documents d ON d.current_revision_id = b.revision_id
        WHERE block_fts MATCH ? AND d.deleted_at IS NULL {doc_clause}
        ORDER BY rank
        LIMIT ?
    """
    rows = conn.execute(sql, params).fetchall()
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    for row in rows:
        if row["id"] in seen:
            continue
        seen.add(row["id"])
        item = dict(row)
        item["rank"] = float(item.pop("rank") or 0.0)
        item["snippet"] = _snippet(item["text"], query)
        item["bbox"] = loads(item.get("bbox"), None)
        item["meta"] = loads(item.get("meta"), {})
        results.append(item)
        if len(results) >= limit:
            break
    return results
