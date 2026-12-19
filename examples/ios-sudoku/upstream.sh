#!/usr/bin/env bash
# The app: sudo sudoku (MIT, https://github.com/sudosudoku/sudo-sudoku) at a pinned commit, fetched
# into ./upstream (not committed: nothing of the app is copied into motu). Idempotent: does nothing when
# ./upstream is already at the pin. Everything else here builds the app's own sources from there,
# unchanged. Why this app, and its licence: README.md.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
url=https://github.com/sudosudoku/sudo-sudoku.git
pin=3f7a24df2233fe4ee070ce6162e0f22fa9dee687
dir="$here/upstream"
if [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)" = "$pin" ]; then exit 0; fi
rm -rf "$dir"
git init -q "$dir"
git -C "$dir" fetch -q --depth 1 "$url" "$pin"
git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD
echo "ios-sudoku: sudo sudoku at ${pin:0:7} in $dir" >&2
