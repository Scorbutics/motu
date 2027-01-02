#!/usr/bin/env bash
# Inpenso at a pinned commit, laid out for the browser's build in
# ../../../swift/linux-renderer/examples/ios-samples/motu/linux/PageApps (its oracle/apps/launch.mjs page). Nothing of it is stored here.
#
#   Inpenso  MIT  github.com/VintusS/Inpenso  (Copyright (c) 2025 Dragomir Mindrescu)
#
#   MOTU_COREDATA_CODEGEN   motu-coredata-codegen, built already (else swiftc builds it here)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
app=VintusS/Inpenso commit=cffe086a49c085abe8b0081990205033b96e1306
dir="$here/.apps/src/${app/\//__}"
if [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)" != "$commit" ]; then
  rm -rf "$dir"
  git init -q "$dir"
  git -C "$dir" fetch -q --depth 1 "https://github.com/$app.git" "$commit"
  git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD
fi
if [ -z "${MOTU_COREDATA_CODEGEN:-}" ]; then
  export MOTU_COREDATA_CODEGEN="$here/.apps/motu-coredata-codegen"
  [ -x "$MOTU_COREDATA_CODEGEN" ] || swiftc -O "$repo"/swift/linux-renderer/Sources/Device/CoreDataCodegen/*.swift -o "$MOTU_COREDATA_CODEGEN"
fi
node "$repo/swift/linux-renderer/oracle/apps/launch.mjs" page "$here/.apps/src" "$repo/swift/linux-renderer/examples/ios-samples/motu/linux/PageApps" "$app"
