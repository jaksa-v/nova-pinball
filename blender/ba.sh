#!/bin/sh
# Runs a script in the pinball Blender session: blender/ba.sh build.js [params-json]
R=$(cd "$(dirname "$0")/.." && pwd)
P=${2:-'{}'}
exec ba --session pinball script "$R/blender/$1" --root "$R" --module_paths "$R/blender" --timeout_ms 3600000 --params "$P"
