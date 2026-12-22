#!/bin/sh
# Builds the CYBERFOCUS release artifacts for one version into ./dist (CI or local).
#   sh scripts/build_release.sh v0.1.0
# Output: deepfocus-<version>-darwin-arm64.zip, -darwin-amd64.zip, -windows-amd64.zip, SHA256SUMS
set -eu
VERSION="${1:?usage: sh scripts/build_release.sh v0.1.0}"
ROOT="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "== panel build"
(cd panel && npm ci --no-audit --no-fund && npm run build)
cp panel/dist/index.html app/panel.html

cd app
echo "== app tests"
go run ./icon
go vet ./...
go test ./...

BUILT="$(date +%s)"
OUT="$ROOT/dist"
rm -rf "$OUT"
mkdir -p "$OUT/pkg"
PLIST='<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>CYBERFOCUS</string>
  <key>CFBundleDisplayName</key><string>CYBERFOCUS</string>
  <key>CFBundleIdentifier</key><string>local.deepfocus</string>
  <key>CFBundleExecutable</key><string>deepfocus</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>'"$VERSION"'</string>
  <key>CFBundleVersion</key><string>'"$BUILT"'</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>'

for arch in arm64 amd64; do
  echo "== darwin/$arch"
  CGO_ENABLED=0 GOOS=darwin GOARCH="$arch" go build -trimpath -ldflags="-s -w -X main.built=$BUILT" -o deepfocus .
  NAME="deepfocus-$VERSION-darwin-$arch"
  mkdir -p "$OUT/pkg/$NAME/CYBERFOCUS.app/Contents/MacOS"
  mv deepfocus "$OUT/pkg/$NAME/CYBERFOCUS.app/Contents/MacOS/deepfocus"
  printf '%s\n' "$PLIST" > "$OUT/pkg/$NAME/CYBERFOCUS.app/Contents/Info.plist"
  (cd "$OUT/pkg" && zip -qr "$OUT/$NAME.zip" "$NAME")
done

echo "== windows/amd64"
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags="-s -w -H=windowsgui -X main.built=$BUILT" -o "$OUT/pkg/DeepFocus.exe" .
go run ./icon -check "$OUT/pkg/DeepFocus.exe"
NAME="deepfocus-$VERSION-windows-amd64"
mkdir -p "$OUT/pkg/$NAME"
mv "$OUT/pkg/DeepFocus.exe" "$OUT/pkg/$NAME/DeepFocus.exe"
(cd "$OUT/pkg" && zip -qr "$OUT/$NAME.zip" "$NAME")
rm -rf "$OUT/pkg"

(cd "$OUT" && sha256sum deepfocus-*.zip > SHA256SUMS)
ls -l "$OUT"
