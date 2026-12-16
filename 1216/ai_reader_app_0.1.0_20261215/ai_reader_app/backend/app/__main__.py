from __future__ import annotations

import os

import uvicorn

from .config import get_settings


def main() -> None:
    settings = get_settings()
    # One API process hosts both the in-process ingest worker and run workers.
    # Do not pass --workers > 1; SQLite job leases do not make that necessary.
    uvicorn.run(
        "backend.app.main:app",
        host=settings.host,
        port=settings.port,
        log_level=os.getenv("AI_READER_UVICORN_LOG_LEVEL", "info"),
        access_log=False,
    )


if __name__ == "__main__":
    main()
