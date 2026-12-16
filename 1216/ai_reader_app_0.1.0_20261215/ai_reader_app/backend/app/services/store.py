from __future__ import annotations

import hashlib
import mimetypes
import sqlite3
import uuid
from pathlib import Path

from ..config import get_settings
from ..db import now_iso

FORMATS = {
    ".pdf": "pdf",
    ".md": "md",
    ".markdown": "md",
    ".html": "html",
    ".htm": "html",
    ".xlsx": "xlsx",
    ".xlsm": "xlsx",
}
MEDIA_TYPES = {
    "pdf": "application/pdf",
    "md": "text/markdown",
    "html": "text/html",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


def format_from_filename(filename: str) -> str | None:
    return FORMATS.get(Path(filename).suffix.lower())


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def store_blob(conn: sqlite3.Connection, data: bytes, media_type: str | None = None) -> str:
    settings = get_settings()
    settings.blob_dir.mkdir(parents=True, exist_ok=True)
    digest = sha256_bytes(data)
    path = settings.blob_dir / digest
    if not path.exists():
        tmp = path.with_name(f"{path.name}.{uuid.uuid4().hex[:8]}.tmp")
        tmp.write_bytes(data)
        tmp.replace(path)
    conn.execute(
        "INSERT OR IGNORE INTO blobs(sha256, path, size, media_type, created_at) VALUES (?, ?, ?, ?, ?)",
        (digest, str(path), len(data), media_type, now_iso()),
    )
    return digest


def blob_path(sha256: str) -> Path:
    from ..db import connect

    conn = connect()
    try:
        row = conn.execute("SELECT path FROM blobs WHERE sha256 = ?", (sha256,)).fetchone()
        row_path = row["path"] if row else None
    finally:
        conn.close()
    path = Path(row_path) if row_path else get_settings().blob_dir / sha256
    if not path.exists():
        raise FileNotFoundError(f"blob not found: {sha256}")
    return path


def guess_media_type(filename: str, fmt: str) -> str:
    return MEDIA_TYPES.get(fmt) or mimetypes.guess_type(filename)[0] or "application/octet-stream"
