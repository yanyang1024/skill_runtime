#!/usr/bin/env python3
"""Generate a deterministic, synthetic dashboard snapshot; no production access."""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "src"))

from observatory.io import write_jsonl
from observatory.mock_data import build_mock_sessions
from observatory.report import build_report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default=str(ROOT / "public" / "data" / "dashboard_data.json"))
    parser.add_argument("--raw-output", default=str(ROOT / "data" / "mock_sessions.jsonl"))
    args = parser.parse_args()
    sessions = build_mock_sessions()
    write_jsonl(args.raw_output, sessions)
    report = build_report(sessions)
    target = Path(args.output)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {len(sessions)} synthetic sessions to {target}")


if __name__ == "__main__":
    main()
