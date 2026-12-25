#!/bin/sh
# Sets up Fulato Studio in this folder.
cd "$(dirname "$0")" || exit 1
PATH="$PWD/tools/uv:$PATH"; export PATH
command -v uv >/dev/null 2>&1 || { echo "Fulato Studio needs uv (https://docs.astral.sh/uv). Install it, then run ./install.sh again."; exit 1; }
exec uv run --no-project --python 3.11 install.py "$@"
