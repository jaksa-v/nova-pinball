#!/bin/sh
# Builds dist/Nova Pinball.app: the game, its assets and its icon in one double-clickable app.
# usage: mac/package.sh [--install]   (--install also copies it to /Applications)
# Signs with the "Developer ID Application" certificate in the keychain (or SIGN_ID), or else for this Mac only.
set -eu
cd "$(dirname "$0")/.."
VERSION=$(sed -n 's/^ *version: "\(.*\)".*/\1/p' package.blood)
export MACOSX_DEPLOYMENT_TARGET=15.0
NAME="Nova Pinball.app"
: "${SIGN_ID=$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: .*\)"$/\1/p' | head -1)}"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
APP="$WORK/$NAME"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$WORK/icon"

blood build -o "$APP/Contents/MacOS/pinball"
cp -Rc assets "$APP/Contents/Resources/assets"
xcrun actool mac/AppIcon.icon --compile "$WORK/icon" --app-icon AppIcon --platform macosx --target-device mac \
  --minimum-deployment-target "$MACOSX_DEPLOYMENT_TARGET" --output-partial-info-plist "$WORK/icon.plist" >"$WORK/actool.log" 2>&1 || { cat "$WORK/actool.log" >&2; exit 1; }
cp "$WORK"/icon/* "$APP/Contents/Resources/"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleDisplayName</key><string>Nova Pinball</string>
  <key>CFBundleExecutable</key><string>pinball</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundleIconName</key><string>AppIcon</string>
  <key>CFBundleIdentifier</key><string>app.novapinball</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>Nova Pinball</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.arcade-games</string>
  <key>LSMinimumSystemVersion</key><string>$MACOSX_DEPLOYMENT_TARGET</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST
plutil -lint -s "$APP/Contents/Info.plist"

if [ -n "${SIGN_ID:-}" ]; then codesign --force --options runtime --timestamp --sign "$SIGN_ID" "$APP"; else codesign --force --sign - "$APP"; fi
codesign --verify --deep --strict "$APP"

mkdir -p dist
rm -rf "dist/$NAME"
mv "$APP" "dist/$NAME"
echo "dist/$NAME"
if [ "${1:-}" = --install ]; then
  rm -rf "/Applications/$NAME"
  cp -Rc "dist/$NAME" "/Applications/$NAME"
  echo "/Applications/$NAME"
fi
