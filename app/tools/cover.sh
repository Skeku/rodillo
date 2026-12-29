#!/bin/bash
# Cover of a route, taken from its own 3D scenery. With the app running (npm --prefix app run dev -- --port 5200) and the route in app/public/routes/:
#   app/tools/cover.sh <id> <meter> [height in meters, 14 by default]
# Needs Google Chrome; set CHROME to its path if it is not in the usual place.
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=$(mktemp -d)
node app/tools/capture.mjs "http://localhost:${PORT:-5200}/?route=$1&m=$2" "$OUT/cover.png" --cover="$2,${3:-14}" --size=1600x1000
uv run --project generator generator/route.py cover "data/routes/$1.route" "$OUT/cover.png"
