#!/usr/bin/env bash
# The larger real apps of the page, at pinned commits, laid out for the browser's build in
# ../../../swift/linux-renderer/examples/ios-samples/motu/linux/PageApps (its oracle/apps/launch.mjs page). Nothing of them is stored here.
#
#   Expenso     Apache-2.0  github.com/sameersyd/Expenso-iOS   (its pods: Lottie, Charts, Apache-2.0; its font Inter, OFL)
#   Go Cycling  MIT         github.com/AnthonyH93/GoCycling    (its package: TelemetryDeck, MIT; the page has no network for it)
#
#   MOTU_COREDATA_CODEGEN   motu-coredata-codegen, built already (else swiftc builds it here)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
apps="$here/.apps"
fetch() { # <owner/name> <commit>
  local dir="$apps/src/${1/\//__}"
  if [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)" = "$2" ]; then return 0; fi
  rm -rf "$dir"
  git init -q "$dir"
  git -C "$dir" fetch -q --depth 1 "https://github.com/$1.git" "$2"
  git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD
  echo "ios-apps: $1 at ${2:0:7}" >&2
}
fetch sameersyd/Expenso-iOS 3117e0457355ee18f5ec1ccec8f22760b29e144b
fetch AnthonyH93/GoCycling afab26fa50227d75b883fce90df30fc24db2c279
if [ -z "${MOTU_COREDATA_CODEGEN:-}" ]; then
  export MOTU_COREDATA_CODEGEN="$apps/motu-coredata-codegen"
  [ -x "$MOTU_COREDATA_CODEGEN" ] || swiftc -O "$repo"/swift/linux-renderer/Sources/Device/CoreDataCodegen/*.swift -o "$MOTU_COREDATA_CODEGEN"
fi
node "$repo/swift/linux-renderer/oracle/apps/launch.mjs" page "$apps/src" "$repo/swift/linux-renderer/examples/ios-samples/motu/linux/PageApps" \
  sameersyd/Expenso-iOS "AnthonyH93/GoCycling:-ScreenshotMode YES -ScreenshotSampleData YES"
