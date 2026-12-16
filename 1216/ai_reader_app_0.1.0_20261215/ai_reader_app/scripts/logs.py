#!/usr/bin/env python3
"""Pretty-print recent AI Reader structured logs.

Examples:
  python scripts/logs.py                 # last 60 entries
  python scripts/logs.py --errors        # only warning/error entries
  python scripts/logs.py --grep run_123  # entries containing a run id or word
  python scripts/logs.py --raw           # original JSON lines
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_LOG = ROOT / "data" / "logs" / "reader.log"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--file", default=os.getenv("AI_READER_LOG_FILE", str(DEFAULT_LOG)))
    parser.add_argument("--lines", type=int, default=60)
    parser.add_argument("--errors", action="store_true", help="show WARNING and ERROR entries only")
    parser.add_argument("--grep", default="", help="substring filter over the raw JSON line")
    parser.add_argument("--raw", action="store_true", help="print original JSON lines")
    args = parser.parse_args()

    path = Path(args.file)
    if not path.exists():
        print(f"日志文件不存在：{path}", file=sys.stderr)
        print("先启动应用并访问一次页面；日志默认位于 data/logs/reader.log。", file=sys.stderr)
        return 1
    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    if args.grep:
        lines = [line for line in lines if args.grep in line]
    if args.errors:
        kept = []
        for line in lines:
            try:
                if json.loads(line).get("level") in ("WARNING", "ERROR", "CRITICAL"):
                    kept.append(line)
            except json.JSONDecodeError:
                pass
        lines = kept
    lines = lines[-args.lines :]
    if args.raw:
        print("\n".join(lines))
        return 0
    for line in lines:
        try:
            item = json.loads(line)
        except json.JSONDecodeError:
            print(line)
            continue
        ts = str(item.get("ts", ""))[:19].replace("T", " ")
        level = str(item.get("level", "")).ljust(7)
        event = item.get("event") or item.get("logger", "")
        msg = item.get("message", "")
        bits = []
        for key in ("doc_id", "run_id", "thread_id", "job_id", "method", "path", "status", "ms"):
            if item.get(key) is not None:
                bits.append(f"{key}={item[key]}")
        ctx = item.get("context")
        if isinstance(ctx, dict):
            for key, value in ctx.items():
                if value not in (None, "", [], {}):
                    text = str(value).replace("\n", " ")
                    bits.append(f"{key}={text[:260]}{'…' if len(text) > 260 else ''}")
        elif ctx:
            bits.append(f"context={str(ctx)[:260]}")
        print(f"{ts} {level} {event:<16} {msg[:100]}")
        if bits:
            print("    " + "  ".join(bits))
        if item.get("exc"):
            print("    " + str(item["exc"]).replace("\n", "\n    ")[:3000])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
