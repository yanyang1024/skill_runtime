#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -x ".venv/bin/python" ]; then PY=".venv/bin/python"; else PY="${PYTHON_BIN:-python3.12}"; fi
"$PY" -m pytest backend/tests -q
( cd frontend && npm test && npm run typecheck && npm run build )
