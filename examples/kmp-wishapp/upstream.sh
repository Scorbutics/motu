#!/usr/bin/env bash
# The app: WishApp (Apache-2.0, https://github.com/VitaliyBelyaev/WishApp) at a pinned commit, fetched
# into ./upstream (not committed: nothing of the app is copied into motu). Idempotent: does nothing when
# ./upstream is already at the pin and adopted. Why this app, and its licence: README.md.
#
# Then ADOPTED: one line at the end of app/build.gradle.kts applies motu.gradle, as in any Android app (tests
# only), and one at the end of shared/build.gradle.kts motu-kmp.gradle, for the iOS side (adds nothing without
# -Pmotu.kmp). Nothing reaches the app. Everything else motu adds is beside it, in ./motu and ./motu-ios.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
url=https://github.com/VitaliyBelyaev/WishApp.git
pin=c0ca274f35a353330ad5d7b7b4683728be0a654a
dir="$here/upstream"
if [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)" != "$pin" ]; then
  rm -rf "$dir"
  git init -q "$dir"
  GIT_LFS_SKIP_SMUDGE=1 git -C "$dir" fetch -q --depth 1 "$url" "$pin"
  git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD
  echo "kmp-wishapp: WishApp at ${pin:0:7} in $dir" >&2
fi
line='apply(from = "../../motu/node_modules/@motujs/android/motu.gradle")'
grep -qF "$line" "$dir/app/build.gradle.kts" || printf '\n// motu (examples/kmp-wishapp/upstream.sh): the renderer, in the unit-test source set only.\nextra["motuHome"] = file("../../motu/android")\n%s\n' "$line" >> "$dir/app/build.gradle.kts"
line='apply(from = "../../../../packages/ios-kmp/motu-kmp.gradle")'
grep -qF "$line" "$dir/shared/build.gradle.kts" || printf '\n// motu (examples/kmp-wishapp/upstream.sh): adds nothing without -Pmotu.kmp.\n%s\n' "$line" >> "$dir/shared/build.gradle.kts"
