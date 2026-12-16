from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any

APP_ROOT = Path(__file__).resolve().parents[2]

# Optional convenience for local runs; real environment variables always win.
try:  # python-dotenv is installed by uvicorn[standard]
    from dotenv import load_dotenv

    load_dotenv(APP_ROOT / ".env")
except Exception:  # pragma: no cover
    pass


def _read_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}


@dataclass
class Settings:
    data_dir: Path
    config_file: Path
    host: str = "127.0.0.1"
    port: int = 8000
    upload_max_mb: int = 80
    llm_mode: str = "mock"
    llm_base_url: str = ""
    llm_model: str = "mock-reader"
    llm_api_key: str = ""
    llm_extra_body: dict[str, Any] = field(default_factory=dict)
    llm_timeout: float = 120.0
    llm_json_mode: bool = False
    kb_mode: str = "mock"
    kb_base_url: str = ""
    kb_api_key: str = ""
    kb_tenant_id: str = ""
    kb_default_collection: str = ""
    kb_timeout: float = 30.0
    ocr_mode: str = "mock"
    ocr_base_url: str = ""

    @property
    def db_path(self) -> Path:
        return self.data_dir / "reader.db"

    @property
    def blob_dir(self) -> Path:
        return self.data_dir / "blobs"

    @property
    def frontend_dist(self) -> Path:
        return APP_ROOT / "frontend" / "dist"


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    config_path = Path(_env("AI_READER_CONFIG", str(APP_ROOT / "config" / "reader.json")))
    raw = _read_json(config_path)
    llm = raw.get("llm", {})
    kb = raw.get("kb", {})
    ocr = raw.get("ocr", {})
    data_dir = Path(_env("AI_READER_DATA_DIR", str(APP_ROOT / "data"))).resolve()

    def pick(env_name: str, value: Any, default: Any = "") -> Any:
        env_value = os.getenv(env_name)
        if env_value is not None and env_value != "":
            return env_value
        return value if value is not None else default

    # Environment variables override the JSON config file. Secrets are only read from env.
    llm_api_key_env = str(llm.get("api_key_env") or "AI_READER_LLM_API_KEY")
    kb_api_key_env = str(kb.get("api_key_env") or "AI_READER_KB_API_KEY")
    extra_body = llm.get("extra_body") or {}
    env_extra = os.getenv("AI_READER_LLM_EXTRA_JSON")
    if env_extra:
        try:
            extra_body = json.loads(env_extra)
        except json.JSONDecodeError:
            extra_body = {}

    return Settings(
        data_dir=data_dir,
        config_file=config_path,
        host=_env("AI_READER_HOST", str(raw.get("host", "127.0.0.1"))),
        port=int(_env("AI_READER_PORT", str(raw.get("port", 8000)))),
        upload_max_mb=int(_env("AI_READER_UPLOAD_MAX_MB", str(raw.get("upload_max_mb", 80)))),
        llm_mode=str(pick("AI_READER_LLM_MODE", llm.get("mode"), "mock")).lower(),
        llm_base_url=str(pick("AI_READER_LLM_BASE_URL", llm.get("base_url"), "")),
        llm_model=str(pick("AI_READER_LLM_MODEL", llm.get("model"), "mock-reader")),
        llm_api_key=os.getenv(llm_api_key_env, ""),
        llm_extra_body=extra_body if isinstance(extra_body, dict) else {},
        llm_timeout=float(pick("AI_READER_LLM_TIMEOUT", llm.get("timeout"), 120)),
        llm_json_mode=str(pick("AI_READER_LLM_JSON_MODE", llm.get("json_mode"), "false")).lower()
        in ("1", "true", "yes"),
        kb_mode=str(pick("AI_READER_KB_MODE", kb.get("mode"), "mock")).lower(),
        kb_base_url=str(pick("AI_READER_KB_BASE_URL", kb.get("base_url"), "")),
        kb_api_key=os.getenv(kb_api_key_env, ""),
        kb_tenant_id=str(pick("AI_READER_KB_TENANT_ID", kb.get("tenant_id"), "")),
        kb_default_collection=str(kb.get("default_collection", "")),
        kb_timeout=float(pick("AI_READER_KB_TIMEOUT", kb.get("timeout"), 30)),
        ocr_mode=str(pick("AI_READER_OCR_MODE", ocr.get("mode"), "mock")).lower(),
        ocr_base_url=str(pick("AI_READER_OCR_BASE_URL", ocr.get("base_url"), "")),
    )
