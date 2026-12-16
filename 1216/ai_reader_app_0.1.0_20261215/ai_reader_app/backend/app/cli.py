from __future__ import annotations

import argparse
import json
import sys
from typing import Any

from .adapters.kb import KBError, make_kb
from .adapters.llm import LLMError, make_llm
from .config import get_settings


def probe(live: bool = False) -> int:
    s = get_settings()
    report: dict[str, Any] = {
        "data_dir": str(s.data_dir),
        "config_file": {"path": str(s.config_file), "exists": s.config_file.exists()},
        "llm": {
            "mode": s.llm_mode,
            "base_url": s.llm_base_url,
            "model": s.llm_model,
            "api_key_configured": bool(s.llm_api_key),
            "extra_body_keys": sorted((s.llm_extra_body or {}).keys()),
            "json_mode": s.llm_json_mode,
        },
        "knowledge": {
            "mode": s.kb_mode,
            "base_url": s.kb_base_url,
            "tenant_id_configured": bool(s.kb_tenant_id),
            "api_key_configured": bool(s.kb_api_key),
        },
        "ocr": {"mode": s.ocr_mode, "base_url": s.ocr_base_url},
        "checks": {},
    }
    ok = True

    try:
        kb = make_kb(s)
        cols = kb.list_collections()
        report["knowledge"]["collections"] = [{"id": c.id, "name": c.name, "provider": c.provider} for c in cols]
        report["checks"]["knowledge"] = "ok"
    except Exception as exc:
        report["knowledge"]["collections"] = []
        report["checks"]["knowledge"] = f"failed: {exc}"
        if s.kb_mode != "mock":
            ok = False

    try:
        llm = make_llm(s)
        if live:
            messages = [
                {"role": "system", "content": "You are a connectivity probe. Reply with exactly: OK"},
                {"role": "user", "content": "ping"},
            ]
            text = "".join(llm.stream(messages, lambda: False))
            report["llm"]["probe_reply"] = text[:120]
        report["checks"]["llm"] = "ok" if (not live or report["llm"].get("probe_reply", "").strip()) else "live probe returned no text"
        if live and not report["llm"].get("probe_reply", "").strip():
            ok = False
    except (LLMError, Exception) as exc:
        report["checks"]["llm"] = f"failed: {exc}"
        ok = False

    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if ok else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m backend.app.cli", description="AI Reader maintenance commands")
    sub = parser.add_subparsers(dest="command", required=True)
    p_probe = sub.add_parser("probe", help="check adapter configuration; --live also sends one tiny model request")
    p_probe.add_argument("--live", action="store_true", help="make a real LLM request and list KB collections")
    args = parser.parse_args(argv)
    if args.command == "probe":
        return probe(live=args.live)
    return 2


if __name__ == "__main__":
    sys.exit(main())
