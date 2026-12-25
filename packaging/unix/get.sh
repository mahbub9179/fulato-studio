#!/bin/sh
# Installs Fulato Studio on Linux or macOS from its newest release:
#   curl -fsSL https://raw.githubusercontent.com/mahbub9179/fulato-studio/main/packaging/unix/get.sh | sh
# Everything goes into one folder of your own account. sudo is not used.
set -eu
from="${FULATO_GET_FROM:-https://github.com/mahbub9179/fulato-studio/releases/latest/download}"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
case "$(uname -s)-$(uname -m)" in Linux-x86_64|Linux-amd64|Darwin-arm64) ;; *) echo "Fulato Studio needs 64-bit Linux on Intel or AMD, or a Mac with Apple silicon."; exit 1;; esac
for x in curl tar; do command -v "$x" >/dev/null || { echo "Install $x first."; exit 1; }; done

echo "Looking for the newest version"
curl -fsSL "$from/release.json" -o "$tmp/release.json"
field() { sed -n "s/^  \"$1\": \"\([^\"]*\)\".*/\1/p" "$tmp/release.json" | head -1; }
name=$(field file); sum=$(field sha256); v=$(field version)
case "$name" in fulato-studio-*[!0-9A-Za-z.-]*|"") echo "The release could not be read."; exit 1;; fulato-studio-*.zip) ;; *) echo "The release could not be read."; exit 1;; esac
echo "Loading Fulato Studio $v"
curl -fL --progress-bar "$from/$name" -o "$tmp/studio.zip"
if command -v sha256sum >/dev/null; then got=$(sha256sum "$tmp/studio.zip"); else got=$(shasum -a 256 "$tmp/studio.zip"); fi
[ "${got%% *}" = "$sum" ] || { echo "The file did not arrive whole (checksum), so it was not used."; exit 1; }

PATH="$HOME/.local/bin:$PATH"
if ! command -v uv >/dev/null; then  # brings the right Python; into the folder of the studio only
  curl -LsSf https://astral.sh/uv/install.sh | env UV_UNMANAGED_INSTALL="$tmp/uv" sh
  PATH="$tmp/uv:$PATH"
fi
mkdir "$tmp/files"
uv run --no-project --python 3.11 python -I -m zipfile -e "$tmp/studio.zip" "$tmp/files"
if [ -x "$tmp/uv/uv" ]; then mkdir -p "$tmp/files/tools/uv"; cp "$tmp/uv/uv" "$tmp/files/tools/uv/uv"; fi
chmod +x "$tmp/files/install.sh" "$tmp/files/start.sh" "$tmp/files/fulato" "$tmp/files/packaging/unix/"*.sh
FULATO_PAYLOAD="$tmp/files" FULATO_NO_TERMINAL=1 sh "$tmp/files/packaging/unix/studio.sh" --setup
if [ "$(uname -s)" = Darwin ]; then echo "Start it with: \"$HOME/Library/Application Support/Fulato Studio/studio/packaging/unix/studio.sh\""
else echo "Fulato Studio is in the menu of your programs. In a terminal: fulato start"; fi
