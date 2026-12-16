#!/usr/bin/env bash
# The test apps: OpenSwiftUI-Samples (MIT, https://github.com/OpenSwiftUIProject/OpenSwiftUI-Samples) at a
# pinned commit, fetched into ./upstream (not committed: nothing of the samples is copied into motu).
# Idempotent: does nothing when ./upstream is already at the pin. Everything else here builds the
# samples' own sources from there, unchanged.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
url=https://github.com/OpenSwiftUIProject/OpenSwiftUI-Samples.git
pin=53e73be49e592928cb4d2b16fbcd85ec4c3ba027
dir="$here/upstream"
if [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)" = "$pin" ]; then exit 0; fi
rm -rf "$dir"
git init -q "$dir"
git -C "$dir" fetch -q --depth 1 "$url" "$pin"
git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD
echo "ios-samples: OpenSwiftUI-Samples at ${pin:0:7} in $dir" >&2
