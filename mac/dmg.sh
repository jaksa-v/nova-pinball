#!/bin/sh
# Builds dist/Nova Pinball.dmg: the disk image to give to other people, who drag the app out of it.
# usage: mac/dmg.sh
# With a "Developer ID Application" certificate in the keychain, Apple also checks ("notarizes") the image,
# so it opens on other Macs without a warning. That needs a login saved once under the name nova-pinball:
#   xcrun notarytool store-credentials nova-pinball --apple-id YOU@EXAMPLE.COM --team-id TEAMID
# The Finder lays out the window, so macOS may ask to let the terminal control it.
set -eu
cd "$(dirname "$0")/.."
VOLUME="Nova Pinball"
DISK="/Volumes/$VOLUME"
[ ! -e "$DISK" ] || { echo "Eject the \"$VOLUME\" disk first." >&2; exit 1; }
export SIGN_ID="${SIGN_ID-$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: .*\)"$/\1/p' | head -1)}"
LOGIN=nova-pinball
if [ -n "$SIGN_ID" ] && ! xcrun notarytool history --keychain-profile $LOGIN >/dev/null 2>&1; then
  echo "Apple did not accept the saved login \"$LOGIN\". See the top of mac/dmg.sh for how to save it." >&2; exit 1
fi
mac/package.sh
WORK=$(mktemp -d)
trap 'hdiutil detach -quiet -force "$DISK" 2>/dev/null || true; rm -rf "$WORK"' EXIT

NOTE="If your Mac blocks it the first time: click Done, then open
System Settings › Privacy & Security, scroll down and click Open Anyway."
[ -z "$SIGN_ID" ] || NOTE=
for s in 1 2; do swift mac/backdrop.swift "$WORK/$s.png" $s ${NOTE:+"$NOTE"}; done
tiffutil -cathidpicheck "$WORK/1.png" "$WORK/2.png" -out "$WORK/backdrop.tiff" >/dev/null 2>&1

hdiutil create -quiet -size 300m -fs HFS+ -volname "$VOLUME" "$WORK/rw.dmg"
hdiutil attach -quiet -noautoopen "$WORK/rw.dmg"
cp -R "dist/Nova Pinball.app" "$DISK/"
ln -s /Applications "$DISK/Applications"
mkdir "$DISK/.background"
cp "$WORK/backdrop.tiff" "$DISK/.background/"
osascript >/dev/null <<A
tell application "Finder" to tell disk "$VOLUME"
  open
  set w to container window
  set current view of w to icon view
  set toolbar visible of w to false
  set statusbar visible of w to false
  set bounds of w to {200, 140, 840, 568}
  set o to icon view options of w
  set arrangement of o to not arranged
  set icon size of o to 128
  set text size of o to 13
  set background picture of o to file ".background:backdrop.tiff"
  set position of item "Nova Pinball.app" to {165, 150}
  set position of item "Applications" to {475, 150}
  update without registering applications
  delay 2
  close
end tell
A
# After the Finder, which removes it otherwise.
cp "dist/Nova Pinball.app/Contents/Resources/AppIcon.icns" "$DISK/.VolumeIcon.icns"
xcrun SetFile -a C "$DISK"
sync
for i in 1 2 3 4 5; do hdiutil detach -quiet "$DISK" && break; sleep 2; done
rm -f "dist/$VOLUME.dmg"
hdiutil convert -quiet "$WORK/rw.dmg" -format ULMO -o "dist/$VOLUME.dmg"
if [ -n "$SIGN_ID" ]; then
  codesign --timestamp --sign "$SIGN_ID" "dist/$VOLUME.dmg"
  echo "Waiting for Apple to check it..."
  xcrun notarytool submit "dist/$VOLUME.dmg" --keychain-profile $LOGIN --wait | tee "$WORK/notary.log"
  grep -q "status: Accepted" "$WORK/notary.log" || { echo "Apple refused it. For the reasons: xcrun notarytool log ID --keychain-profile $LOGIN" >&2; exit 1; }
  xcrun stapler staple -q "dist/$VOLUME.dmg"
  spctl -a -t open --context context:primary-signature -v "dist/$VOLUME.dmg"
fi
hdiutil verify -quiet "dist/$VOLUME.dmg"
echo "dist/$VOLUME.dmg"
