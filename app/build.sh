#!/bin/sh
# Builds CyberFocus from the built panel: the Mac app (Apple Silicon) and the Windows program, into ../preview.
#   sh app/build.sh        (after: npm run build, in panel/)
# The Mac app goes to preview/CyberFocus.app, the Windows program to preview/DeepFocus.exe. Only the .exe is released.
# The bundle id, the executable inside and the .exe keep the old name: the login item, the data folder and Alex's
# update channel know them by it.
set -eu
cd "$(dirname "$0")"
GO="${GO:-$HOME/.local/go1.27.4/go/bin/go}"
export GOTOOLCHAIN=local GOFLAGS=-mod=mod CGO_ENABLED=0
OUT=../preview
APP="$OUT/CyberFocus.app"
# The bundle from before the name (22 Dec 2026) goes, so one app lies here.
rm -rf "$OUT/Deep Focus.app"

cp ../panel/dist/index.html panel.html
# The Windows program's icon, drawn from the panel's own N. The linker takes the .syso in by its name.
# It is not kept in git: a Windows build made without this step has no icon.
"$GO" run ./icon
"$GO" vet ./...
"$GO" test ./...

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
BUILT="$(date +%s)"
GOOS=darwin GOARCH=arm64 "$GO" build -trimpath -ldflags="-s -w -X main.built=$BUILT" -o "$APP/Contents/MacOS/deepfocus" .
# The Mac app's icon, the same N, for the Dock. An app without it still runs, so a failure here only says so.
mac_icon() {
  LOOK="$(mktemp -d)"
  SET="$LOOK/DeepFocus.iconset"
  "$GO" run ./icon -look "$LOOK" && mkdir "$SET" &&
    cp "$LOOK/icon-16.png" "$SET/icon_16x16.png" &&
    cp "$LOOK/icon-32.png" "$SET/icon_16x16@2x.png" &&
    cp "$LOOK/icon-32.png" "$SET/icon_32x32.png" &&
    cp "$LOOK/icon-64.png" "$SET/icon_32x32@2x.png" &&
    sips -z 128 128 "$LOOK/icon-256.png" --out "$SET/icon_128x128.png" >/dev/null &&
    cp "$LOOK/icon-256.png" "$SET/icon_128x128@2x.png" &&
    cp "$LOOK/icon-256.png" "$SET/icon_256x256.png" &&
    iconutil -c icns "$SET" -o "$APP/Contents/Resources/DeepFocus.icns"
  OK=$?
  rm -rf "$LOOK"
  return $OK
}
mac_icon || echo "build: the Mac app has no icon this time" >&2
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>CyberFocus</string>
  <key>CFBundleDisplayName</key><string>CyberFocus</string>
  <key>CFBundleIdentifier</key><string>local.deepfocus</string>
  <key>CFBundleExecutable</key><string>deepfocus</string>
  <key>CFBundleIconFile</key><string>DeepFocus</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
PLIST
# Only a program that carries the icon takes the place of the one built before it.
NEW="$OUT/DeepFocus.exe.new"
GOOS=windows GOARCH=amd64 "$GO" build -trimpath -ldflags="-s -w -H=windowsgui -X main.built=$BUILT" -o "$NEW" .
"$GO" run ./icon -check "$NEW" || { rm -f "$NEW"; exit 1; }
mv "$NEW" "$OUT/DeepFocus.exe"
ls -l "$APP/Contents/MacOS/deepfocus" "$OUT/DeepFocus.exe" | awk '{print $5, $9, $10}'
