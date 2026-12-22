#!/bin/sh
# Runs a script in the pinball Blender session: blender/ba.sh build.js [params-json]
# Every script also gets this folder's path as params.root.
R=$(cd "$(dirname "$0")/.." && pwd)
P=${2:-'{}'}
REST=${P#\{}
[ "$REST" = '}' ] || REST=",$REST"
P="{\"root\":\"$R\"$REST"
exec ba --session "${SESSION:-pinball}" script "$R/blender/$1" --root "$R" --module_paths "$R/blender" --timeout_ms 3600000 --params "$P"
