#!/bin/sh
# Makes the AppImage: build.sh FOLDER_OF_THE_RELEASE VERSION OUT_FOLDER   (appimagetool has to be there)
set -eu
here="$(cd "$(dirname "$0")" && pwd)"; dir="$(mktemp -d)/Fulato Studio.AppDir"
mkdir -p "$dir" "$3"
cp -R "$1" "$dir/studio"
cp "$here/AppRun" "$here/fulato-studio.desktop" "$dir/"
cp "$here/../../app/public/icon.png" "$dir/fulato-studio.png"
chmod +x "$dir/AppRun" "$dir/studio/packaging/unix/studio.sh"
ARCH=x86_64 VERSION="$2" appimagetool "$dir" "$3/Fulato-Studio-$2-x86_64.AppImage"
