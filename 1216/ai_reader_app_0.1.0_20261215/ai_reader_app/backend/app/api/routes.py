from __future__ import annotations

import json
import sqlite3
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse

from ..adapters.kb import KBError, make_kb
from ..config import get_settings
from ..db import connect, db, dumps, loads, new_id, now_iso, row_dict
from ..domain.schemas import (
    AnnotationCreate,
    ClientLogEntry,
    AnnotationUpdate,
    ArtifactAction,
    BookmarkCreate,
    CheckpointCreate,
    CopyEditRequest,
    MessageSaveRequest,
    NoteCreate,
    NoteUpdate,
    PositionUpdate,
    PublishRequest,
    RunRequest,
)
from ..services import checkpoints as checkpoint_service
from ..services import runs as run_service
from ..services.context import get_document_and_blocks
from ..services.ingest import (
    UploadError,
    create_copy,
    create_document_from_bytes,
    create_edit_revision,
)
from ..services.store import blob_path, guess_media_type
from ..search import search_blocks
from ..logging_config import get_logger

router = APIRouter(prefix="/api")
logger = get_logger("api")

TERMINAL_EVENTS = {"run.completed", "run.failed", "run.cancelled"}
TERMINAL_STATUSES = {"completed", "failed", "cancelled"}


# ---------------------------------------------------------------------------
# Serialization helpers


def _job_public(row: sqlite3.Row | dict[str, Any] | None) -> dict[str, Any] | None:
    if not row:
        return None
    data = dict(row)
    data.pop("lease_until", None)
    return data


def _latest_job(conn: sqlite3.Connection, document_id: str) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT * FROM jobs WHERE document_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1", (document_id,)
    ).fetchone()


def _doc_public(conn: sqlite3.Connection, row: sqlite3.Row | dict[str, Any]) -> dict[str, Any]:
    doc = dict(row)
    doc["metadata"] = loads(doc.get("metadata"), {})
    job = _latest_job(conn, doc["id"])
    doc["job"] = _job_public(job)
    doc["has_content"] = bool(doc.get("current_revision_id") and job and job["status"] == "succeeded")
    return doc


def _get_doc_row(conn: sqlite3.Connection, document_id: str) -> dict[str, Any]:
    row = row_dict(conn.execute("SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL", (document_id,)).fetchone())
    if not row:
        raise HTTPException(status_code=404, detail="文档不存在")
    return row


def _annotation_public(row: sqlite3.Row | dict[str, Any]) -> dict[str, Any]:
    data = dict(row)
    data["anchor"] = loads(data.get("anchor"), {})
    return data


def _thread_public(row: sqlite3.Row | dict[str, Any]) -> dict[str, Any]:
    data = dict(row)
    data["anchor"] = loads(data.get("anchor"), None)
    data["scope"] = loads(data.get("scope"), {})
    return data


def _note_public(conn: sqlite3.Connection, row: sqlite3.Row | dict[str, Any]) -> dict[str, Any]:
    note = dict(row)
    links = conn.execute("SELECT * FROM note_links WHERE note_id = ? ORDER BY created_at", (note["id"],)).fetchall()
    note["links"] = []
    for link_row in links:
        link = dict(link_row)
        link["locator"] = loads(link.get("locator"), {})
        note["links"].append(link)
    return note


# ---------------------------------------------------------------------------
# Health / config


@router.post("/client-logs", status_code=202)
def client_logs(entry: ClientLogEntry, request: Request) -> dict[str, Any]:
    """Collect browser errors so real-world failures leave a trace in reader.log."""
    remote = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent", "")[:300]
    context = {**{k: str(v)[:500] for k, v in (entry.context or {}).items()}, "user_agent": user_agent}
    log = logger.error if entry.level == "error" else logger.warning if entry.level == "warn" else logger.info
    log(
        entry.message[:2000],
        extra={"event": "client_log", "remote": remote, "path": entry.path[:500], "context": {**context, "stack": entry.stack[:6000]}},
    )
    return {"ok": True}


@router.get("/health")
def health() -> dict[str, Any]:
    s = get_settings()
    return {
        "status": "ok",
        "adapters": {
            "llm": {"mode": s.llm_mode, "model": s.llm_model},
            "knowledge": {"mode": s.kb_mode},
            "ocr": {"mode": s.ocr_mode},
        },
        "data_dir": str(s.data_dir),
    }


# ---------------------------------------------------------------------------
# Documents and ingestion


@router.post("/documents", status_code=202)
async def upload_document(file: UploadFile = File(...)) -> dict[str, Any]:
    filename = Path(file.filename or "document").name
    settings = get_settings()
    limit = settings.upload_max_mb * 1024 * 1024
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > limit:
            raise HTTPException(status_code=413, detail=f"文件超过 {settings.upload_max_mb} MB 限制")
        chunks.append(chunk)
    data = b"".join(chunks)
    try:
        result = create_document_from_bytes(filename, data, file.content_type)
    except UploadError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    conn = connect()
    try:
        doc = _doc_public(conn, _get_doc_row(conn, result["document_id"]))
    finally:
        conn.close()
    return {"document": doc, "job": {"id": result["job_id"], "status": "queued"}}


@router.get("/documents")
def list_documents() -> dict[str, Any]:
    conn = connect()
    try:
        rows = conn.execute("SELECT * FROM documents WHERE deleted_at IS NULL ORDER BY updated_at DESC, rowid DESC").fetchall()
        return {"documents": [_doc_public(conn, row) for row in rows]}
    finally:
        conn.close()


@router.get("/documents/{document_id}")
def get_document(document_id: str) -> dict[str, Any]:
    conn = connect()
    try:
        doc = _doc_public(conn, _get_doc_row(conn, document_id))
        return {"document": doc}
    finally:
        conn.close()


@router.get("/documents/{document_id}/content")
def get_document_content(document_id: str) -> dict[str, Any]:
    conn = connect()
    try:
        doc_row = _get_doc_row(conn, document_id)
        doc = _doc_public(conn, doc_row)
        if not doc.get("current_revision_id"):
            return {"document": doc, "revision_id": None, "pages": [], "blocks": [], "outline": []}
        rev_id = doc["current_revision_id"]
        pages = [dict(row) for row in conn.execute("SELECT * FROM pages WHERE revision_id = ? ORDER BY page", (rev_id,)).fetchall()]
        _, blocks = get_document_and_blocks(conn, document_id)
        metadata = loads(doc_row.get("metadata"), {})
        outline: list[dict[str, Any]] = []
        if metadata.get("outline"):
            outline = metadata["outline"]
        elif doc["format"] == "xlsx":
            outline = [{"level": 1, "title": sheet.get("name"), "sheet": sheet.get("name")} for sheet in metadata.get("sheets", [])]
        else:
            for b in blocks:
                if b["kind"] == "heading":
                    entry: dict[str, Any] = {"level": b["level"] or 2, "title": b["text"], "block_id": b["id"]}
                    if doc["format"] == "pdf" and b.get("page"):
                        entry["page"] = b["page"]
                    outline.append(entry)
        return {"document": doc, "revision_id": rev_id, "pages": pages, "blocks": blocks, "outline": outline}
    finally:
        conn.close()


@router.get("/documents/{document_id}/file")
def get_document_file(document_id: str, revision_id: str | None = None) -> FileResponse:
    conn = connect()
    try:
        doc = _get_doc_row(conn, document_id)
        targets: list[str] = []
        if revision_id:
            targets.append(revision_id)
        if doc.get("current_revision_id"):
            targets.append(doc["current_revision_id"])
        targets.append(loads(doc.get("metadata"), {}).get("original_revision_id") or "")
        for rid in targets:
            if not rid:
                continue
            rev = row_dict(conn.execute("SELECT * FROM revisions WHERE id = ? AND document_id = ?", (rid, document_id)).fetchone())
            if not rev:
                continue
            try:
                path = blob_path(rev["blob_sha256"])
            except FileNotFoundError:
                continue
            media_type = guess_media_type(doc["filename"], doc["format"])
            if revision_id and rev["origin"] != "original":
                media_type = "text/plain; charset=utf-8" if doc["format"] in ("md", "html") else media_type
            filename = doc["filename"]
            # HTTP headers are latin-1; Chinese filenames must use RFC 5987 encoding.
            disposition = f"inline; filename=\"document\"; filename*=UTF-8''{quote(filename, safe='')}"
            return FileResponse(path, media_type=media_type, headers={"Content-Disposition": disposition, "Cache-Control": "no-cache"})
        raise HTTPException(status_code=404, detail="原文件尚未就绪")
    finally:
        conn.close()


@router.get("/documents/{document_id}/source")
def get_document_source(document_id: str) -> dict[str, Any]:
    conn = connect()
    try:
        doc = _get_doc_row(conn, document_id)
        if doc["format"] not in ("md", "html"):
            raise HTTPException(status_code=400, detail="只有 Markdown/HTML 支持查看源文")
        if not doc.get("current_revision_id"):
            raise HTTPException(status_code=409, detail="文档尚未处理完成")
        rev = row_dict(conn.execute("SELECT * FROM revisions WHERE id = ?", (doc["current_revision_id"],)).fetchone())
        if not rev:
            raise HTTPException(status_code=404, detail="版本不存在")
        text = blob_path(rev["blob_sha256"]).read_text(encoding="utf-8", errors="replace")
        meta = loads(doc.get("metadata"), {})
        return {"document_id": document_id, "text": text, "editable": bool(meta.get("copy_of")), "format": doc["format"]}
    finally:
        conn.close()


@router.put("/documents/{document_id}/content", status_code=202)
def save_document_copy(document_id: str, body: CopyEditRequest) -> dict[str, Any]:
    try:
        result = create_edit_revision(document_id, body.text, body.note)
    except UploadError as exc:
        status = 403 if "原文不可修改" in str(exc) else 400
        raise HTTPException(status_code=status, detail=str(exc)) from exc
    return {"job": {"id": result["job_id"], "status": "queued"}, **result}


@router.post("/documents/{document_id}/copies", status_code=202)
def create_document_copy(document_id: str) -> dict[str, Any]:
    try:
        result = create_copy(document_id)
    except UploadError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    conn = connect()
    try:
        doc = _doc_public(conn, _get_doc_row(conn, result["document_id"]))
    finally:
        conn.close()
    return {"document": doc, "job": {"id": result["job_id"], "status": "queued"}}


@router.get("/jobs/{job_id}")
def get_job(job_id: str) -> dict[str, Any]:
    conn = connect()
    try:
        row = row_dict(conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone())
        if not row:
            raise HTTPException(status_code=404, detail="任务不存在")
        return {"job": _job_public(row)}
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Search


@router.get("/search")
def search(q: str = Query(min_length=1), document_id: str | None = None, limit: int = Query(default=8, ge=1, le=30)) -> dict[str, Any]:
    conn = connect()
    try:
        if document_id:
            _get_doc_row(conn, document_id)
        results = search_blocks(conn, q, document_id=document_id, limit=limit)
        return {"query": q, "results": results}
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Annotations, bookmarks, reading positions


@router.get("/documents/{document_id}/annotations")
def list_annotations(document_id: str) -> dict[str, Any]:
    conn = connect()
    try:
        _get_doc_row(conn, document_id)
        rows = conn.execute("SELECT * FROM annotations WHERE document_id = ? ORDER BY created_at, rowid", (document_id,)).fetchall()
        return {"annotations": [_annotation_public(r) for r in rows]}
    finally:
        conn.close()


@router.post("/documents/{document_id}/annotations", status_code=201)
def create_annotation(document_id: str, body: AnnotationCreate) -> dict[str, Any]:
    conn = connect()
    try:
        doc = _get_doc_row(conn, document_id)
        if not doc.get("current_revision_id"):
            raise HTTPException(status_code=409, detail="文档尚未解析完成")
        if not isinstance(body.anchor, dict) or not body.anchor.get("kind"):
            raise HTTPException(status_code=400, detail="缺少有效的选区锚点")
        aid = new_id("ann")
        ts = now_iso()
        conn.execute(
            """INSERT INTO annotations(id, document_id, revision_id, kind, color, anchor, quote, body, created_by, source_artifact_id, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (aid, document_id, doc["current_revision_id"], body.kind, body.color, dumps(body.anchor), body.quote, body.body, body.created_by, body.source_artifact_id, ts, ts),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM annotations WHERE id = ?", (aid,)).fetchone()
        return {"annotation": _annotation_public(row)}
    finally:
        conn.close()


@router.patch("/annotations/{annotation_id}")
def update_annotation(annotation_id: str, body: AnnotationUpdate) -> dict[str, Any]:
    conn = connect()
    try:
        row = row_dict(conn.execute("SELECT * FROM annotations WHERE id = ?", (annotation_id,)).fetchone())
        if not row:
            raise HTTPException(status_code=404, detail="批注不存在")
        fields: dict[str, Any] = {}
        if body.body is not None:
            fields["body"] = body.body
        if body.color is not None:
            fields["color"] = body.color
        if fields:
            fields["updated_at"] = now_iso()
            assignments = ", ".join(f"{k} = ?" for k in fields)
            conn.execute(f"UPDATE annotations SET {assignments} WHERE id = ?", [*fields.values(), annotation_id])
            conn.commit()
        updated = conn.execute("SELECT * FROM annotations WHERE id = ?", (annotation_id,)).fetchone()
        return {"annotation": _annotation_public(updated)}
    finally:
        conn.close()


@router.delete("/annotations/{annotation_id}")
def delete_annotation(annotation_id: str) -> dict[str, Any]:
    with db() as conn:
        cur = conn.execute("DELETE FROM annotations WHERE id = ?", (annotation_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="批注不存在")
    return {"ok": True}


@router.get("/documents/{document_id}/bookmarks")
def list_bookmarks(document_id: str) -> dict[str, Any]:
    conn = connect()
    try:
        _get_doc_row(conn, document_id)
        rows = conn.execute("SELECT * FROM bookmarks WHERE document_id = ? ORDER BY created_at DESC, rowid DESC", (document_id,)).fetchall()
        return {"bookmarks": [{**dict(r), "anchor": loads(r["anchor"], {})} for r in rows]}
    finally:
        conn.close()


@router.post("/documents/{document_id}/bookmarks", status_code=201)
def create_bookmark(document_id: str, body: BookmarkCreate) -> dict[str, Any]:
    with db() as conn:
        _get_doc_row(conn, document_id)
        bid = new_id("bmk")
        ts = now_iso()
        conn.execute(
            "INSERT INTO bookmarks(id, document_id, label, anchor, created_at) VALUES (?, ?, ?, ?, ?)",
            (bid, document_id, body.label.strip(), dumps(body.anchor), ts),
        )
        row = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bid,)).fetchone()
        return {"bookmark": {**dict(row), "anchor": loads(row["anchor"], {})}}


@router.delete("/bookmarks/{bookmark_id}")
def delete_bookmark(bookmark_id: str) -> dict[str, Any]:
    with db() as conn:
        cur = conn.execute("DELETE FROM bookmarks WHERE id = ?", (bookmark_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="书签不存在")
    return {"ok": True}


@router.get("/documents/{document_id}/position")
def get_position(document_id: str) -> dict[str, Any]:
    conn = connect()
    try:
        _get_doc_row(conn, document_id)
        row = row_dict(conn.execute("SELECT * FROM reading_positions WHERE document_id = ?", (document_id,)).fetchone())
        if not row:
            return {"position": None}
        return {"position": {"anchor": loads(row["anchor"], {}), "updated_at": row["updated_at"]}}
    finally:
        conn.close()


@router.put("/documents/{document_id}/position")
def save_position(document_id: str, body: PositionUpdate) -> dict[str, Any]:
    with db() as conn:
        _get_doc_row(conn, document_id)
        ts = now_iso()
        conn.execute(
            """INSERT INTO reading_positions(document_id, anchor, updated_at) VALUES (?, ?, ?)
               ON CONFLICT(document_id) DO UPDATE SET anchor = excluded.anchor, updated_at = excluded.updated_at""",
            (document_id, dumps(body.anchor), ts),
        )
    return {"ok": True}


# ---------------------------------------------------------------------------
# Notes


@router.get("/notes")
def list_notes(document_id: str | None = None) -> dict[str, Any]:
    conn = connect()
    try:
        rows = conn.execute("SELECT * FROM note_entries WHERE deleted_at IS NULL ORDER BY updated_at DESC, rowid DESC").fetchall()
        notes = []
        for row in rows:
            note = _note_public(conn, row)
            if document_id:
                note["linked_to_document"] = any(
                    (link["target_type"] == "document" and link["target_id"] == document_id) for link in note["links"]
                )
            notes.append(note)
        return {"notes": notes}
    finally:
        conn.close()


@router.post("/notes", status_code=201)
def create_note(body: NoteCreate) -> dict[str, Any]:
    conn = connect()
    try:
        nid = new_id("note")
        ts = now_iso()
        conn.execute(
            "INSERT INTO note_entries(id, title, body_md, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (nid, body.title.strip(), body.body_md, ts, ts),
        )
        if body.document_id:
            _get_doc_row(conn, body.document_id)
            conn.execute(
                "INSERT INTO note_links(id, note_id, target_type, target_id, locator, created_at) VALUES (?, ?, 'document', ?, ?, ?)",
                (new_id("lnk"), nid, body.document_id, dumps(body.locator), ts),
            )
        conn.commit()
        row = conn.execute("SELECT * FROM note_entries WHERE id = ?", (nid,)).fetchone()
        return {"note": _note_public(conn, row)}
    finally:
        conn.close()


@router.patch("/notes/{note_id}")
def update_note(note_id: str, body: NoteUpdate) -> dict[str, Any]:
    conn = connect()
    try:
        row = row_dict(conn.execute("SELECT * FROM note_entries WHERE id = ? AND deleted_at IS NULL", (note_id,)).fetchone())
        if not row:
            raise HTTPException(status_code=404, detail="笔记不存在")
        fields: dict[str, Any] = {}
        if body.title is not None:
            fields["title"] = body.title.strip() or "未命名笔记"
        if body.body_md is not None:
            fields["body_md"] = body.body_md
        if fields:
            fields["updated_at"] = now_iso()
            assignments = ", ".join(f"{k} = ?" for k in fields)
            conn.execute(f"UPDATE note_entries SET {assignments} WHERE id = ?", [*fields.values(), note_id])
            conn.commit()
        updated = conn.execute("SELECT * FROM note_entries WHERE id = ?", (note_id,)).fetchone()
        return {"note": _note_public(conn, updated)}
    finally:
        conn.close()


@router.delete("/notes/{note_id}")
def delete_note(note_id: str) -> dict[str, Any]:
    with db() as conn:
        cur = conn.execute("UPDATE note_entries SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL", (now_iso(), now_iso(), note_id))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="笔记不存在")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Threads, runs, artifacts


@router.get("/documents/{document_id}/threads")
def list_threads(document_id: str) -> dict[str, Any]:
    conn = connect()
    try:
        _get_doc_row(conn, document_id)
        rows = conn.execute("SELECT * FROM threads WHERE document_id = ? AND archived = 0 ORDER BY updated_at DESC, rowid DESC", (document_id,)).fetchall()
        threads = []
        for row in rows:
            item = _thread_public(row)
            last = conn.execute("SELECT content, role, created_at FROM messages WHERE thread_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1", (row["id"],)).fetchone()
            count = conn.execute("SELECT COUNT(*) AS n FROM messages WHERE thread_id = ?", (row["id"],)).fetchone()["n"]
            item["last_message"] = last["content"][:120] if last else ""
            item["message_count"] = int(count)
            threads.append(item)
        return {"threads": threads}
    finally:
        conn.close()


@router.get("/threads/{thread_id}")
def get_thread(thread_id: str) -> dict[str, Any]:
    detail = run_service.get_thread_detail(thread_id)
    if not detail:
        raise HTTPException(status_code=404, detail="讨论不存在")
    return detail


@router.delete("/threads/{thread_id}")
def delete_thread(thread_id: str) -> dict[str, Any]:
    with db() as conn:
        row = conn.execute("SELECT id FROM threads WHERE id = ?", (thread_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="讨论不存在")
        run_ids = [r["id"] for r in conn.execute("SELECT id FROM runs WHERE thread_id = ?", (thread_id,)).fetchall()]
        for rid in run_ids:
            conn.execute("DELETE FROM citations WHERE run_id = ?", (rid,))
            conn.execute("DELETE FROM run_events WHERE run_id = ?", (rid,))
        conn.execute("DELETE FROM artifacts WHERE thread_id = ?", (thread_id,))
        conn.execute("DELETE FROM runs WHERE thread_id = ?", (thread_id,))
        conn.execute("DELETE FROM messages WHERE thread_id = ?", (thread_id,))
        conn.execute("DELETE FROM threads WHERE id = ?", (thread_id,))
    return {"ok": True}


@router.post("/documents/{document_id}/runs", status_code=202)
def start_run(document_id: str, body: RunRequest) -> dict[str, Any]:
    try:
        result = run_service.create_run(document_id, body)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return result


@router.get("/runs/{run_id}")
def get_run(run_id: str) -> dict[str, Any]:
    detail = run_service.get_run_detail(run_id)
    if not detail:
        raise HTTPException(status_code=404, detail="运行不存在")
    return detail


@router.post("/runs/{run_id}/cancel")
def cancel_run(run_id: str) -> dict[str, Any]:
    try:
        cancelled = run_service.cancel_run(run_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"ok": True, "cancelled": cancelled}


@router.get("/runs/{run_id}/events")
def run_events(run_id: str, request: Request, after: int = Query(default=0, ge=0)) -> StreamingResponse:
    last_event_id = request.headers.get("last-event-id")
    try:
        after = max(after, int(last_event_id)) if last_event_id and last_event_id.isdigit() else after
    except Exception:
        pass
    conn = connect()
    try:
        exists = conn.execute("SELECT id FROM runs WHERE id = ?", (run_id,)).fetchone()
    finally:
        conn.close()
    if not exists:
        raise HTTPException(status_code=404, detail="运行不存在")

    def stream() -> Iterator[str]:
        nonlocal after
        idle = 0
        while True:
            rows: list[sqlite3.Row] = []
            status = None
            try:
                conn = connect()
                try:
                    rows = conn.execute("SELECT * FROM run_events WHERE run_id = ? AND seq > ? ORDER BY seq", (run_id, after)).fetchall()
                    run_row = conn.execute("SELECT status FROM runs WHERE id = ?", (run_id,)).fetchone()
                    status = run_row["status"] if run_row else None
                finally:
                    conn.close()
            except Exception:
                pass
            terminal_sent = False
            for row in rows:
                after = int(row["seq"])
                payload = {"seq": after, "type": row["type"], "payload": loads(row["payload"], {}), "created_at": row["created_at"]}
                if row["type"] in TERMINAL_EVENTS:
                    terminal_sent = True
                yield f"id: {after}\nevent: {row['type']}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
            if terminal_sent:
                break
            if status in TERMINAL_STATUSES:
                # Drain any events committed after our read, then finish.
                conn = connect()
                try:
                    remaining = conn.execute("SELECT * FROM run_events WHERE run_id = ? AND seq > ? ORDER BY seq", (run_id, after)).fetchall()
                finally:
                    conn.close()
                if not remaining:
                    break
                continue
            idle += 1
            if idle >= 80:
                idle = 0
                yield ": keep-alive\n\n"
            time.sleep(0.12)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no"},
    )


@router.post("/artifacts/{artifact_id}/accept")
def artifact_action(artifact_id: str, body: ArtifactAction) -> dict[str, Any]:
    try:
        return run_service.accept_artifact(artifact_id, body.action)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/messages/{message_id}/save", status_code=201)
def save_message(message_id: str, body: MessageSaveRequest) -> dict[str, Any]:
    try:
        result = run_service.save_message(message_id, body.target)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"target": body.target, **result}


# ---------------------------------------------------------------------------
# Checkpoints / reading memory


@router.post("/documents/{document_id}/checkpoints", status_code=201)
def create_checkpoint(document_id: str, body: CheckpointCreate) -> dict[str, Any]:
    if not isinstance(body.anchor, dict) or not body.anchor.get("kind"):
        raise HTTPException(status_code=400, detail="需要先选择要检验的原文范围")
    try:
        return checkpoint_service.create_checkpoint(document_id, body.anchor, body.user_text)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.get("/documents/{document_id}/checkpoints")
def list_checkpoints(document_id: str) -> dict[str, Any]:
    conn = connect()
    try:
        _get_doc_row(conn, document_id)
    finally:
        conn.close()
    return {"checkpoints": checkpoint_service.list_checkpoints(document_id)}


# ---------------------------------------------------------------------------
# Knowledge base


@router.get("/kb/collections")
def kb_collections() -> dict[str, Any]:
    settings = get_settings()
    try:
        kb = make_kb(settings)
        cols = kb.list_collections()
        return {"mode": settings.kb_mode, "collections": [c.__dict__ for c in cols]}
    except KBError as exc:
        return {"mode": settings.kb_mode, "collections": [], "error": str(exc)}


@router.get("/kb/search")
def kb_search(q: str = Query(min_length=1), kb_ids: str = Query(min_length=1), limit: int = Query(default=4, ge=1, le=12)) -> dict[str, Any]:
    settings = get_settings()
    ids = [x.strip() for x in kb_ids.split(",") if x.strip()]
    try:
        return {"results": make_kb(settings).search(q, ids, limit=limit)}
    except KBError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post("/documents/{document_id}/publish", status_code=201)
def publish_document(document_id: str, body: PublishRequest) -> dict[str, Any]:
    conn = connect()
    try:
        doc = _get_doc_row(conn, document_id)
        if not doc.get("current_revision_id"):
            raise HTTPException(status_code=409, detail="文档尚未处理完成")
        rev = row_dict(conn.execute("SELECT * FROM revisions WHERE id = ?", (doc["current_revision_id"],)).fetchone())
        if not rev:
            raise HTTPException(status_code=404, detail="版本不存在")
        path = blob_path(rev["blob_sha256"])
        data = path.read_bytes()
        filename = doc["filename"]
        fmt = doc["format"]
        media_type = guess_media_type(filename, fmt)
    finally:
        conn.close()
    try:
        result = make_kb(get_settings()).upload(body.kb_id, filename, data, media_type)
    except KBError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    with db() as conn:
        existing = row_dict(
            conn.execute("SELECT * FROM kb_links WHERE local_type = 'document' AND local_id = ? AND kb_id = ?", (document_id, body.kb_id)).fetchone()
        )
        ts = now_iso()
        if existing:
            link_id = existing["id"]
            conn.execute(
                "UPDATE kb_links SET knowledge_id = ?, title = ?, status = ?, created_at = ? WHERE id = ?",
                (result.get("knowledge_id"), result.get("title") or filename, result.get("status") or "submitted", ts, link_id),
            )
        else:
            link_id = new_id("kbl")
            conn.execute(
                "INSERT INTO kb_links(id, local_type, local_id, kb_id, knowledge_id, title, status, created_at) VALUES (?, 'document', ?, ?, ?, ?, ?, ?)",
                (link_id, document_id, body.kb_id, result.get("knowledge_id"), result.get("title") or filename, result.get("status") or "submitted", ts),
            )
        row = conn.execute("SELECT * FROM kb_links WHERE id = ?", (link_id,)).fetchone()
        return {"link": dict(row), "remote": result}
