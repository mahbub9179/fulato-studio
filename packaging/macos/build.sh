#!/bin/sh
# Makes the disk image: build.sh FOLDER_OF_THE_RELEASE VERSION OUT_FOLDER
set -eu
here="$(cd "$(dirname "$0")" && pwd)"; dir="$(mktemp -d)"; app="$dir/image/Fulato Studio.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$dir/icon.iconset" "$3"
cp -R "$1" "$app/Contents/Resources/studio"
cp "$here/launch" "$app/Contents/MacOS/launch"
chmod +x "$app/Contents/MacOS/launch" "$app/Contents/Resources/studio/packaging/unix/studio.sh"
sed "s/0\.0\.0/$2/" "$here/Info.plist" > "$app/Contents/Info.plist"
for s in 16 32 128 256; do
  sips -z $s $s "$here/../../app/public/icon.png" --out "$dir/icon.iconset/icon_${s}x$s.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$here/../../app/public/icon.png" --out "$dir/icon.iconset/icon_${s}x$s@2x.png" >/dev/null
done
iconutil -c icns "$dir/icon.iconset" -o "$app/Contents/Resources/icon.icns"
codesign --force --deep --sign - "$app"  # without a certificate of Apple: the first start needs an OK in System Settings
ln -s /Applications "$dir/image/Applications"
hdiutil create -quiet -volname "Fulato Studio" -srcfolder "$dir/image" -ov -format UDZO "$3/Fulato-Studio-$2-arm64.dmg"
