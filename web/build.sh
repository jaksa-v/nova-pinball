#!/bin/sh
# Builds the browser version into a folder a website can serve: play.html, and play/ with everything it loads.
# usage: web/build.sh OUT [HEAD]   (HEAD is a file with extra <head> lines, such as the page's address)
# The light comes from web/art, which `node web/pack.mjs` makes from assets/ after a new render.
set -eu
OUT=$(mkdir -p "$1" && cd "$1" && pwd)
HEAD=${2:+$(cat "$2")}
cd "$(dirname "$0")/.."
rm -rf "$OUT/play" "$OUT/play.html"
mkdir -p "$OUT/play"
blood build . --target wasm32-unknown-unknown --emit cdylib -o "$OUT/play/game.wasm"
chmod 644 "$OUT/play/game.wasm"
cp -R web/art web/game.js web/stage.js web/sound.js web/table.frag "$OUT/play/"
# Every address carries a version, so browsers can keep the files for good and still get new ones.
V=$(cd "$OUT/play" && find . -type f | sort | xargs shasum | shasum | cut -c1-10)
sed -i.bak "s|'./stage.js'|'./stage.js?v=$V'|; s|'./sound.js'|'./sound.js?v=$V'|" "$OUT/play/game.js" && rm "$OUT/play/game.js.bak"
HEAD="$HEAD" V="$V" perl -pe 's/<!--SITE-->\n/$ENV{HEAD} ? "$ENV{HEAD}\n" : ""/e; s/game\.js"/game.js?v=$ENV{V}"/' web/index.html > "$OUT/play.html"
du -sh "$OUT/play" | cut -f1
