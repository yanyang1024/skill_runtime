from __future__ import annotations

import json
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from ..db import connect, db, dumps, loads, new_id, now_iso, row_dict
from ..search import index_tokens
from .parsers import ParseError, ParseResult, parse_document
from .store import blob_path, format_from_filename, guess_media_type, store_blob
from ..logging_config import get_logger

logger = get_logger("ingest")


class UploadError(ValueError):
    pass


def _insert_job(conn: Any, document_id: str, revision_id: str, kind: str, activate: int = 1) -> str:
    job_id = new_id("job")
    ts = now_iso()
    conn.execute(
        """INSERT INTO jobs(id, document_id, revision_id, kind, status, stage, progress, attempts, activate, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'queued', 'queued', 0, 0, ?, ?, ?)""",
        (job_id, document_id, revision_id, kind, activate, ts, ts),
    )
    return job_id


def create_document_from_bytes(filename: str, data: bytes, media_type: str | None = None) -> dict[str, Any]:
    fmt = format_from_filename(filename)
    if not fmt:
        raise UploadError("仅支持 PDF、Markdown、HTML 和 .xlsx 文件")
    if not data:
        raise UploadError("文件为空")
    conn = connect()
    try:
        digest = store_blob(conn, data, media_type or guess_media_type(filename, fmt))
        doc_id = new_id("doc")
        rev_id = new_id("rev")
        ts = now_iso()
        title = Path(filename).stem or "未命名文档"
        conn.execute(
            """INSERT INTO documents(id, title, format, filename, sha256, size, current_revision_id, metadata, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)""",
            (doc_id, title, fmt, filename, digest, len(data), dumps({"original_revision_id": rev_id}), ts, ts),
        )
        conn.execute(
            """INSERT INTO revisions(id, document_id, revision_no, origin, parent_revision_id, blob_sha256, created_at)
               VALUES (?, ?, 1, 'original', NULL, ?, ?)""",
            (rev_id, doc_id, digest, ts),
        )
        job_id = _insert_job(conn, doc_id, rev_id, "ingest", activate=1)
        conn.commit()
        logger.info("document accepted", extra={"event": "upload_accepted", "doc_id": doc_id, "job_id": job_id, "context": {"format": fmt, "size": len(data), "filename": filename}})
        return {"document_id": doc_id, "revision_id": rev_id, "job_id": job_id}
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def create_edit_revision(document_id: str, text: str, note: str | None = None) -> dict[str, Any]:
    data = text.encode("utf-8")
    conn = connect()
    try:
        doc = row_dict(conn.execute("SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL", (document_id,)).fetchone())
        if not doc:
            raise UploadError("文档不存在")
        if doc["format"] not in ("md", "html"):
            raise UploadError("只有 Markdown/HTML 副本支持正文编辑")
        meta = loads(doc["metadata"], {})
        if not meta.get("copy_of"):
            raise UploadError("原文不可修改，请先创建可编辑副本")
        parent = conn.execute(
            "SELECT * FROM revisions WHERE id = ?", (doc["current_revision_id"],)
        ).fetchone()
        sha = store_blob(conn, data, "text/markdown" if doc["format"] == "md" else "text/html")
        next_no = int(conn.execute("SELECT COALESCE(MAX(revision_no), 0) + 1 AS n FROM revisions WHERE document_id = ?", (document_id,)).fetchone()["n"])
        rev_id = new_id("rev")
        ts = now_iso()
        conn.execute(
            """INSERT INTO revisions(id, document_id, revision_no, origin, parent_revision_id, blob_sha256, note, created_at)
               VALUES (?, ?, ?, 'edit', ?, ?, ?, ?)""",
            (rev_id, document_id, next_no, parent["id"] if parent else None, sha, note, ts),
        )
        job_id = _insert_job(conn, document_id, rev_id, "edit", activate=1)
        conn.commit()
        logger.info("copy revision queued", extra={"event": "copy_edit_queued", "doc_id": document_id, "job_id": job_id})
        return {"document_id": document_id, "revision_id": rev_id, "job_id": job_id}
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def create_copy(document_id: str) -> dict[str, Any]:
    conn = connect()
    try:
        doc = row_dict(conn.execute("SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL", (document_id,)).fetchone())
        if not doc:
            raise UploadError("文档不存在")
        if doc["format"] not in ("md", "html"):
            raise UploadError("当前只有 Markdown/HTML 支持创建可编辑副本")
        if not doc["current_revision_id"]:
            raise UploadError("文档尚未处理完成")
        rev = row_dict(conn.execute("SELECT * FROM revisions WHERE id = ?", (doc["current_revision_id"],)).fetchone())
        if not rev:
            raise UploadError("找不到文档版本")
        text = blob_path(rev["blob_sha256"]).read_text(encoding="utf-8", errors="replace")
        fmt = doc["format"]
        meta = {"copy_of": document_id, "copy_revision_id": rev["id"]}
        title = f"{doc['title']}（副本）"
        sha = store_blob(conn, text.encode("utf-8"), guess_media_type(doc["filename"], fmt))
        new_doc_id = new_id("doc")
        new_rev_id = new_id("rev")
        ts = now_iso()
        conn.execute(
            """INSERT INTO documents(id, title, format, filename, sha256, size, current_revision_id, metadata, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)""",
            (new_doc_id, title, fmt, doc["filename"], sha, len(text.encode("utf-8")), dumps(meta), ts, ts),
        )
        conn.execute(
            """INSERT INTO revisions(id, document_id, revision_no, origin, parent_revision_id, blob_sha256, created_at)
               VALUES (?, ?, 1, 'copy', NULL, ?, ?)""",
            (new_rev_id, new_doc_id, sha, ts),
        )
        job_id = _insert_job(conn, new_doc_id, new_rev_id, "copy", activate=1)
        conn.commit()
        logger.info("copy document queued", extra={"event": "copy_created", "doc_id": new_doc_id, "job_id": job_id, "context": {"source_doc_id": document_id}})
        return {"document_id": new_doc_id, "revision_id": new_rev_id, "job_id": job_id}
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def claim_next_job() -> str | None:
    conn = connect()
    try:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(
            "SELECT id FROM jobs WHERE status = 'queued' ORDER BY created_at LIMIT 1"
        ).fetchone()
        if not row:
            conn.commit()
            return None
        job_id = row["id"]
        lease = (datetime.now(timezone.utc) + timedelta(seconds=120)).isoformat(timespec="seconds")
        conn.execute(
            "UPDATE jobs SET status = 'running', stage = 'starting', lease_until = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?",
            (lease, now_iso(), job_id),
        )
        conn.commit()
        return job_id
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _set_job(job_id: str, **fields: Any) -> None:
    fields["updated_at"] = now_iso()
    assignments = ", ".join(f"{key} = ?" for key in fields)
    with db() as conn:
        conn.execute(f"UPDATE jobs SET {assignments} WHERE id = ?", [*fields.values(), job_id])


def _write_parse_result(conn: Any, doc: dict[str, Any], rev: dict[str, Any], job: dict[str, Any], parsed: ParseResult) -> None:
    revision_id = rev["id"]
    conn.execute("DELETE FROM block_fts WHERE revision_id = ?", (revision_id,))
    conn.execute("DELETE FROM blocks WHERE revision_id = ?", (revision_id,))
    conn.execute("DELETE FROM pages WHERE revision_id = ?", (revision_id,))
    for page in parsed.pages:
        conn.execute(
            "INSERT INTO pages(revision_id, page, width, height, rotation) VALUES (?, ?, ?, ?, ?)",
            (revision_id, int(page["page"]), float(page["width"]), float(page["height"]), float(page.get("rotation") or 0)),
        )
    for ordinal, block in enumerate(parsed.blocks):
        block_id = new_id("b")
        meta = block.get("meta") or {}
        text = block.get("text") or ""
        bbox = block.get("bbox")
        conn.execute(
            """INSERT INTO blocks(id, revision_id, ordinal, kind, level, text, inline_runs, page, bbox, sheet, cell_range, meta)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                block_id,
                revision_id,
                ordinal,
                block.get("kind") or "paragraph",
                int(block.get("level") or 0),
                text,
                dumps(block.get("inline_runs") or []),
                block.get("page"),
                dumps(bbox) if bbox is not None else None,
                block.get("sheet"),
                block.get("cell_range"),
                dumps(meta),
            ),
        )
        fts_text = text
        if meta.get("formula"):
            fts_text += " " + str(meta.get("formula"))
        if block.get("sheet"):
            fts_text = f"{block['sheet']} {block.get('cell_range') or ''} {fts_text}"
        conn.execute(
            "INSERT INTO block_fts(block_id, revision_id, tokens) VALUES (?, ?, ?)",
            (block_id, revision_id, index_tokens(fts_text)),
        )

    if job.get("activate"):
        meta = loads(doc.get("metadata"), {})
        meta.update(parsed.metadata or {})
        current_revision_id = doc.get("current_revision_id")
        update_title = doc["title"]
        if not current_revision_id and rev.get("origin") == "original" and parsed.title:
            update_title = parsed.title
        elif not current_revision_id and not doc["title"]:
            update_title = parsed.title or doc["title"]
        conn.execute(
            "UPDATE documents SET current_revision_id = ?, title = ?, metadata = ?, updated_at = ? WHERE id = ?",
            (revision_id, update_title, dumps(meta), now_iso(), doc["id"]),
        )


def process_job(job_id: str) -> None:
    conn = connect()
    try:
        job = row_dict(conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone())
        if not job:
            return
        doc = row_dict(conn.execute("SELECT * FROM documents WHERE id = ?", (job["document_id"],)).fetchone())
        rev = row_dict(conn.execute("SELECT * FROM revisions WHERE id = ?", (job["revision_id"],)).fetchone())
    finally:
        conn.close()
    if not doc or not rev:
        _set_job(job_id, status="failed", stage="failed", error="文档或版本记录不存在")
        return
    logger.info("job started", extra={"event": "job_started", "doc_id": doc["id"], "job_id": job_id, "context": {"kind": job.get("kind"), "format": doc["format"]}})
    try:
        path = blob_path(rev["blob_sha256"])
        _set_job(job_id, stage="parsing", progress=0.2)
        parsed = parse_document(path, doc["format"], doc["filename"])
        _set_job(job_id, stage="indexing", progress=0.7)
        with db() as conn:
            job_row = row_dict(conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone())
            doc_row = row_dict(conn.execute("SELECT * FROM documents WHERE id = ?", (doc["id"],)).fetchone())
            rev_row = row_dict(conn.execute("SELECT * FROM revisions WHERE id = ?", (rev["id"],)).fetchone())
            if not job_row or not doc_row or not rev_row:
                raise RuntimeError("任务关联的数据已不存在")
            _write_parse_result(conn, doc_row, rev_row, job_row, parsed)
            conn.execute(
                "UPDATE jobs SET status = 'succeeded', stage = 'done', progress = 1, error = NULL, lease_until = NULL, updated_at = ? WHERE id = ?",
                (now_iso(), job_id),
            )
        logger.info("job succeeded", extra={"event": "job_succeeded", "doc_id": doc["id"], "job_id": job_id, "context": {"title": parsed.title, "blocks": len(parsed.blocks), "pages": len(parsed.pages)}})
    except Exception as exc:
        message = str(exc) if isinstance(exc, ParseError) else f"{type(exc).__name__}: {exc}"
        _set_job(job_id, status="failed", stage="failed", error=message[:2000])
        logger.exception("job failed", extra={"event": "job_failed", "doc_id": doc["id"], "job_id": job_id, "context": {"error": message[:500]}})


def process_next_job() -> bool:
    job_id = claim_next_job()
    if not job_id:
        return False
    process_job(job_id)
    return True


def recover_jobs() -> None:
    with db() as conn:
        conn.execute(
            "UPDATE jobs SET status = 'queued', stage = 'queued', lease_until = NULL, updated_at = ? WHERE status = 'running'",
            (now_iso(),),
        )


class IngestWorker(threading.Thread):
    def __init__(self) -> None:
        super().__init__(name="ai-reader-ingest-worker", daemon=True)
        self.stop_event = threading.Event()

    def run(self) -> None:  # pragma: no cover - exercised through API tests
        try:
            recover_jobs()
        except Exception:
            pass
        while not self.stop_event.is_set():
            try:
                did_work = process_next_job()
            except Exception:
                did_work = False
            if not did_work:
                self.stop_event.wait(0.15)

    def stop(self) -> None:
        self.stop_event.set()
