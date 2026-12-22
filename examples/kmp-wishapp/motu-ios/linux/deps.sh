#!/usr/bin/env bash
# The app's own Swift packages that Linux can compile, at the revisions its Package.resolved pins, into
# Sources/deps (not committed). Idempotent.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
pins="$here/../../upstream/iosApp/WishApp.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved"
fetch() { # <identity> <directory>
  local dir="$here/Sources/deps/$2" url revision
  read -r url revision < <(node -e '
    const pin = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).pins.find((p) => p.identity === process.argv[2]);
    console.log(pin.location, pin.state.revision);' "$pins" "$1")
  [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)" = "$revision" ] && return
  rm -rf "$dir"
  git init -q "$dir"
  git -C "$dir" fetch -q --depth 1 "$url" "$revision"
  git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD
  echo "kmp-wishapp: $1 at ${revision:0:7}" >&2
}
fetch kmp-nativecoroutines KMP-NativeCoroutines
fetch swiftui-flow-layout swiftui-flow-layout
fetch swiftuisnackbar SwiftUISnackbar
