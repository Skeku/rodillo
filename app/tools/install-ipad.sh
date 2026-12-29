#!/bin/bash
# Builds in Release, installs on the iPad and copies the routes in data/routes. With the iPad connected and unlocked:
#   app/tools/install-ipad.sh            everything
#   app/tools/install-ipad.sh app        the app without the routes: those already on the iPad stay
#   app/tools/install-ipad.sh build      only builds, no iPad needed
# Your own values go in app/ios/App/local.xcconfig (see local.example.xcconfig), which is never committed.
# With a free Apple account the signature expires after 7 days: run it again.
set -euo pipefail
cd "$(dirname "$0")/../.."
CONFIG=app/ios/App/local.xcconfig; OUT=data/xcode
[ -f "$CONFIG" ] || { echo "Missing $CONFIG: copy local.example.xcconfig and fill it in"; exit 1; }
setting() { sed -n "s/^ *$1 *= *//p" "$CONFIG" | tail -1; }
APP=$(setting PRODUCT_BUNDLE_IDENTIFIER); IPAD=${IPAD:-$(setting IPAD_UDID)}
mkdir -p "$OUT"
npm --prefix app run build >"$OUT/web.log" 2>&1 || { tail -20 "$OUT/web.log"; exit 1; }
(cd app && npx cap sync ios) >>"$OUT/web.log" 2>&1
[ "${1:-}" = build ] && TARGET="generic/platform=iOS" || TARGET="id=${IPAD:?Set IPAD_UDID in $CONFIG}"
xcodebuild -project app/ios/App/App.xcodeproj -scheme App -configuration Release -destination "$TARGET" -derivedDataPath "$OUT" -xcconfig "$CONFIG" \
  -allowProvisioningUpdates build >"$OUT/xcode.log" 2>&1 || { grep -E "error|ERROR" "$OUT/xcode.log" | head; exit 1; }
echo "Built"
[ "${1:-}" = build ] && exit 0
# The iPad sometimes drops the connection right after installing: each step is tried up to four times.
retry() { for _ in 1 2 3 4; do "$@" >"$OUT/ipad.log" 2>&1 && return 0; sleep 4; done; tail -4 "$OUT/ipad.log"; return 1; }
retry xcrun devicectl device install app --device "$IPAD" "$OUT/Build/Products/Release-iphoneos/App.app"
[ "${1:-}" = app ] && { echo "Installed"; exit 0; }
for f in data/routes/*.route; do
  [ -e "$f" ] || continue
  retry xcrun devicectl device copy to --device "$IPAD" --domain-type appDataContainer --domain-identifier "$APP" --source "$f" --destination "Documents/$(basename "$f")"
done
echo "Installed with its routes"
