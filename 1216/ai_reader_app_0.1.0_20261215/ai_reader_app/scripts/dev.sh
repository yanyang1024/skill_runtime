#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -x ".venv/bin/python" ]; then PY=".venv/bin/python"; else PY="${PYTHON_BIN:-python3.12}"; fi
cleanup() { jobs -p | xargs -r kill 2>/dev/null || true; }
trap cleanup EXIT INT TERM
"$PY" -m backend.app &
( cd frontend && npm run dev ) &
wait
