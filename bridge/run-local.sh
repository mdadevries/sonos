#!/usr/bin/env bash
# Zonder Docker draaien (bijv. op een Mac-laptop):  ./run-local.sh
set -euo pipefail
cd "$(dirname "$0")"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
set -a; [ -f .env ] && . ./.env; set +a
exec .venv/bin/python -m app.main
