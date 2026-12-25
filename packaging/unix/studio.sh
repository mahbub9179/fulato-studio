#!/bin/sh
# Fulato Studio as a program of this computer (macOS and Linux): puts the files in their place, sets them up once, and starts.
#   studio.sh             start; the first time, set up before that
#   studio.sh --setup     only set up
#   studio.sh --remove    take the program away; your projects stay unless you say otherwise
# FULATO_PAYLOAD: a folder with the files of a release (inside the app or the AppImage). FULATO_HOME: another place for the studio.
set -u
mac() { [ "$(uname -s)" = Darwin ]; }
if mac; then place="$HOME/Library/Application Support/Fulato Studio/studio"; else place="${XDG_DATA_HOME:-$HOME/.local/share}/fulato-studio"; fi
place="${FULATO_HOME:-$place}"
payload="${FULATO_PAYLOAD:-}"
port="${FULATO_STUDIO_PORT:-8770}"
export PATH="$place/tools/uv:/opt/homebrew/opt/ffmpeg-full/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"

version() { sed -n 's/^VERSION = "\([0-9.]*\)".*/\1/p' "$1/fulato_studio/__init__.py" 2>/dev/null; }
newer() { [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)" = "$1" ]; }
running() { curl -fs -m 2 "http://127.0.0.1:$port/api/ping" 2>/dev/null | grep -q "Fulato Studio"; }
say() { printf '%s\n' "$*"; if [ ! -t 1 ]; then
  if mac; then osascript -e 'on run a' -e 'display dialog (item 1 of a) buttons {"OK"} default button 1 with title "Fulato Studio"' -e 'end run' "$*" >/dev/null 2>&1
  elif command -v notify-send >/dev/null; then notify-send "Fulato Studio" "$*"; fi; fi; }
ask() { [ -r /dev/tty ] && [ -t 1 ] || return 1; printf '%s [y/N] ' "$1"; read -r a </dev/tty; case "$a" in y|Y|yes|Yes) return 0;; esac; return 1; }

put() {  # the files of the release go to their place; projects, settings and the Python of the studio are not in them, so they stay
  [ -n "$payload" ] && [ -f "$payload/fulato_studio/__init__.py" ] || return 0
  new=$(version "$payload"); old=$(version "$place")
  [ -z "$old" ] || newer "$new" "$old" || return 0
  if [ -n "$old" ] && running; then say "Fulato Studio $old is running. Close it with Fulato Studio > Quit, then open $new again."; exit 1; fi
  mkdir -p "$place" && cp -R "$payload/." "$place/" && chmod -R u+w "$place/fulato_studio" "$place/app" || { say "The files could not be copied to $place."; exit 1; }
}

cmd="$HOME/.local/bin/fulato"
ours() { [ "$(readlink "$cmd" 2>/dev/null)" = "$place/data/fulato.sh" ]; }  # never somebody else's program with this name

entry() {  # the program in the menu of Linux, and the command fulato
  mac && return 0
  apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"; icons="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/512x512/apps"
  mkdir -p "$apps" "$icons" "$HOME/.local/bin"
  cp "$place/app/public/icon.png" "$icons/fulato-studio.png"
  sed "s|^Exec=.*|Exec=\"$place/packaging/unix/studio.sh\"|" "$place/packaging/linux/fulato-studio.desktop" > "$apps/fulato-studio.desktop"
  printf '#!/bin/sh\nexec "%s/fulato" "$@"\n' "$place" > "$place/data/fulato.sh" && chmod +x "$place/data/fulato.sh"
  if ours || { [ ! -e "$cmd" ] && [ ! -L "$cmd" ]; }; then ln -sf "$place/data/fulato.sh" "$cmd"; fi
  command -v update-desktop-database >/dev/null && update-desktop-database "$apps" 2>/dev/null
  return 0
}

ready() { [ -x "$place/.venv/bin/python" ] && [ "$(cat "$place/data/setup/ready" 2>/dev/null)" = "$(version "$place")" ]; }

setup() {
  if [ ! -t 1 ] && [ -z "${FULATO_NO_TERMINAL:-}" ]; then  # it shows what it loads and may ask something, so it needs a window
    if mac; then cp "$place/packaging/unix/studio.sh" "$place/data/Set up Fulato Studio.command" 2>/dev/null || { mkdir -p "$place/data"; cp "$place/packaging/unix/studio.sh" "$place/data/Set up Fulato Studio.command"; }
      chmod +x "$place/data/Set up Fulato Studio.command"; exec open -a Terminal "$place/data/Set up Fulato Studio.command"; fi
    for t in x-terminal-emulator gnome-terminal konsole xfce4-terminal kitty alacritty xterm; do command -v "$t" >/dev/null || continue
      case "$t" in gnome-terminal) exec "$t" -- "$place/packaging/unix/studio.sh";; kitty) exec "$t" "$place/packaging/unix/studio.sh";; *) exec "$t" -e "$place/packaging/unix/studio.sh";; esac; done
    say "Open a terminal and run: \"$place/packaging/unix/studio.sh\""; exit 1
  fi
  echo "Fulato Studio $(version "$place") is set up once. This loads about 600 MB."
  (cd "$place" && sh ./install.sh) || { echo; echo "The setup did not finish. The reason is in the lines above. Open Fulato Studio again to go on from there."; [ -t 1 ] && { printf 'Press Enter to close.'; read -r _ </dev/tty; }; exit 1; }
  entry
}

take_away() {
  [ -d "$place/fulato_studio" ] || { echo "There is no Fulato Studio in $place."; exit 1; }
  if running; then echo "Fulato Studio is running. Close it first."; exit 1; fi
  if ask "Also delete your projects and media in $place/data? This cannot be undone."; then rm -rf "$place"
  else for f in "$place"/* "$place"/.[!.]*; do case "$f" in "$place/data") ;; *) rm -rf "$f";; esac; done; echo "Your projects are still in $place/data."; fi
  if ! mac; then ours && rm -f "$cmd"; rm -f "${XDG_DATA_HOME:-$HOME/.local/share}/applications/fulato-studio.desktop" "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/512x512/apps/fulato-studio.png"; fi
  echo "Fulato Studio is removed."
}

case "${1:-}" in --remove) take_away; exit;; esac
put
[ -f "$place/install.sh" ] || { say "There is no Fulato Studio in $place."; exit 1; }
mkdir -p "$place/data"
[ "${1:-}" = --setup ] && { setup; exit; }
ready || setup
if ! ready; then ask "Some things will not work yet. Start anyway?" || exit 1; fi
cd "$place" || exit 1
if running; then PYTHONUTF8=1 exec .venv/bin/python -m fulato_studio --app; fi
PYTHONUTF8=1 nohup .venv/bin/python -m fulato_studio --app "$@" >"$place/data/start.log" 2>&1 </dev/null &
sleep 1
