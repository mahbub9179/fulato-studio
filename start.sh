#!/bin/sh
cd "$(dirname "$0")" || exit 1
[ -x .venv/bin/python ] || { echo "Run ./install.sh first."; exit 1; }
PYTHONUTF8=1 exec .venv/bin/python -m fulato_studio --open "$@"
