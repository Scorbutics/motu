#!/usr/bin/env bash
# The app: Scrumdinger, a modular rebuild (MIT, https://github.com/Sedlacek-Solutions/Scrumdinger) at a
# pinned commit, fetched into ./upstream (not committed: nothing of the app is copied into motu).
# Idempotent: does nothing when ./upstream is already at the pin. Everything else here builds the app's
# own sources from there, unchanged. Why this app, and its licence: README.md.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
url=https://github.com/Sedlacek-Solutions/Scrumdinger.git
pin=d575833721b0428ab407ceef10a7d43cffb7ad9f
dir="$here/upstream"
if [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)" = "$pin" ]; then exit 0; fi
rm -rf "$dir"
git init -q "$dir"
git -C "$dir" fetch -q --depth 1 "$url" "$pin"
git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD
echo "ios-scrumdinger: Scrumdinger (a modular rebuild) at ${pin:0:7} in $dir" >&2
