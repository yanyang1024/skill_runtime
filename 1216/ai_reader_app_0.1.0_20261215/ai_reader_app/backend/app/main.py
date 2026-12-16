from __future__ import annotations

import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .api.routes import router
from .config import get_settings
from .db import init_db
from .logging_config import configure_logging, get_logger
from .services.ingest import IngestWorker
from .services.runs import recover_runs

configure_logging()
logger = get_logger("server")

CSP = (
    "default-src 'self'; "
    "script-src 'self' 'wasm-unsafe-eval'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; "
    "font-src 'self' data:; "
    "connect-src 'self'; "
    "worker-src 'self' blob:; "
    "frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    try:
        recover_runs()
    except Exception:
        pass
    worker = IngestWorker()
    worker.start()
    app.state.ingest_worker = worker
    try:
        yield
    finally:
        worker.stop()


app = FastAPI(title="AI Reader", version="0.1.0", lifespan=lifespan)


@app.middleware("http")
async def security_headers(request, call_next):
    started = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        logger.exception("request crashed", extra={"event": "request_error", "method": request.method, "path": request.url.path, "remote": request.client.host if request.client else None})
        raise
    elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
    response.headers.setdefault("Content-Security-Policy", CSP)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.url.path.startswith("/api/"):
        level = "warning" if response.status_code >= 400 else "info"
        log = logger.warning if level == "warning" else logger.info
        log(
            "http_request",
            extra={
                "event": "http_request",
                "method": request.method,
                "path": request.url.path,
                "status": response.status_code,
                "ms": elapsed_ms,
                "remote": request.client.host if request.client else None,
            },
        )
    return response


app.include_router(router)

_dist = get_settings().frontend_dist
if (_dist / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=str(_dist / "assets")), name="assets")


@app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
def frontend(full_path: str):
    if full_path.startswith("api/") or full_path == "api":
        raise HTTPException(status_code=404, detail="接口不存在")
    dist = get_settings().frontend_dist.resolve()
    index = dist / "index.html"
    if full_path:
        candidate = (dist / full_path).resolve()
        try:
            candidate.relative_to(dist)
        except ValueError:
            raise HTTPException(status_code=404, detail="Not found")
        if candidate.is_file():
            return FileResponse(candidate)
    if index.is_file():
        return FileResponse(index)
    return {"name": "AI Reader API", "message": "前端尚未构建。请在 frontend/ 执行 npm run build，或使用 npm run dev 进行开发。"}
