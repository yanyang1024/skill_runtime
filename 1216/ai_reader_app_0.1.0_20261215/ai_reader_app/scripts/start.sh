#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -x ".venv/bin/python" ]; then PY=".venv/bin/python"; else PY="${PYTHON_BIN:-python3.12}"; fi
if [ ! -f "frontend/dist/index.html" ]; then
  echo "frontend/dist 不存在：请先在 frontend/ 执行 npm ci && npm run build" >&2
  exit 1
fi
exec "$PY" -m backend.app
