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
# fetch <url> <pin> <dir> <name>: the repository at the pin, once.
fetch() {
  if [ "$(git -C "$3" rev-parse HEAD 2>/dev/null || true)" = "$2" ]; then return 0; fi
  rm -rf "$3"
  git init -q "$3"
  git -C "$3" fetch -q --depth 1 "$1" "$2"
  git -C "$3" -c advice.detachedHead=false checkout -q FETCH_HEAD
  echo "ios-samples: $4 at ${2:0:7} in $3" >&2
}
fetch "$url" "$pin" "$dir" OpenSwiftUI-Samples
# Wiggles (Apache-2.0, https://github.com/sameersyd/Wiggles-iOS): a real app with navigation — a list
# that pushes a detail screen — beside the samples, which have none. Its own sources, unchanged, in
# ./upstream-wiggles; nothing of it is copied into motu. Its font (Sailec, commercial) is not used on
# either side: both draw the system font in its place.
fetch https://github.com/sameersyd/Wiggles-iOS.git 351cdd2030296ba731a7d94a81a022b891e8ea6f "$here/upstream-wiggles" Wiggles
# Skailer (Apache-2.0, https://github.com/sameersyd/Skailer): a music player's screens, for the browser
# (../ios-apps). Its own sources, unchanged; its font is Lato (OFL), its pictures are Unsplash's.
fetch https://github.com/sameersyd/Skailer.git 4620b28d17ac53506e09cefd7dced8fc32b6105d "$here/upstream-skailer" Skailer
