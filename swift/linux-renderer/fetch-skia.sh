#!/usr/bin/env bash
# Fetch the Skia the Linux renderer draws with (MotuSkia) and print where it is: set MOTU_SKIA to that
# before building (see Package.swift). A prebuilt static Skia from JetBrains/skia-pack (Skia: BSD-3,
# skia-pack's scripts: Apache-2.0), pinned and checked by its SHA-256. Nothing of it is committed.
#
#   fetch-skia.sh [dir]   default dir: ${XDG_CACHE_HOME:-~/.cache}/motu/skia
set -euo pipefail
release="m144-e2e6623374-4"
asset="Skia-$release-linux-Release-x64.zip"
sha256="895628ecaf8f60dee5b4c3b04574a290335408049110a008d79ad4668382a79b"
[ "$(uname -m)" = x86_64 ] || { echo "fetch-skia.sh: only the x64 build is pinned" >&2; exit 2; }

root="${1:-${XDG_CACHE_HOME:-$HOME/.cache}/motu/skia}/$release"
if [ ! -f "$root/out/Release-linux-x64/libsvg.a" ]; then
  mkdir -p "$root"
  zip="$root.zip"
  curl -fsSL -o "$zip" "https://github.com/JetBrains/skia-pack/releases/download/$release/$asset"
  echo "$sha256  $zip" | sha256sum -c --quiet - || { echo "fetch-skia.sh: $asset is not the pinned build" >&2; rm -f "$zip"; exit 2; }
  unzip -q -o "$zip" 'include/*' 'modules/*' 'src/*' 'out/Release-linux-x64/libskia.a' \
    'out/Release-linux-x64/libsvg.a' 'out/Release-linux-x64/libskshaper.a' 'out/Release-linux-x64/libskresources.a' -d "$root"
  rm -f "$zip"
fi
echo "$root"
