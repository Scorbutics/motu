#!/usr/bin/env bash
# Start the motu iOS renderer (NRP v0) for OpenSwiftUI-Samples in the iOS Simulator, on 127.0.0.1:${MOTU_RENDERER_PORT:-8787}.
# macOS with Xcode (CI: .github/workflows/ios-oracle.yml); XcodeGen on the PATH (brew install xcodegen).
# Elsewhere (or MOTU_IOS_ENGINE=openswiftui) it hands over to ../linux/run-renderer.sh: OpenSwiftUI on Linux.
#
#   MOTU_IOS_DEVICE   the Simulator to use, by name (default: the first available iPhone)
#   MOTU_RECORD       a file every answer is appended to (JSON lines), for a static lagoon
#   MOTU_IOS_BUILD    where builds go (default: ./build)
#   MOTU_IOS_LAB_FONT a font file (InterVariable.ttf): the LAB build, the system UI font drawn in it, as the
#                     Linux engine draws with OPENSWIFTUI_FONT, so the two compare like with like. Loaded
#                     into the lagoon host only (swift/ios-lab-font); the app is untouched.
#
# Generates the registry from the islands' targets (targets.mjs → motu-ios-registry), builds the lagoon
# host, boots the Simulator and launches it attached: prints MOTU_RENDERER_READY port=<n> once it
# accepts connections, and runs until the app exits ({"type":"shutdown"} or Ctrl-C).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# Not a Mac, or asked for: the same islands drawn by OpenSwiftUI on Linux (motu/linux).
if [ "$(uname -s)" != Darwin ] || [ "${MOTU_IOS_ENGINE:-}" = openswiftui ]; then
  exec "$here/../linux/run-renderer.sh"
fi
repo="$(cd "$here/../../../.." && pwd)"
build="${MOTU_IOS_BUILD:-$here/build}"
port="${MOTU_RENDERER_PORT:-8787}"
mkdir -p "$build"
say() { echo "motu-ios: $*" >&2; }

# A spare (the renderer hub's MOTU_RENDERER_SPARE): not on a Simulator. Every renderer here is one installed
# app on one device, and launching it again ends the one running: say ready at once, launch nothing, and
# the hub, seeing a renderer that does not wait as a spare, stops it and asks for none again.
if [ -n "${MOTU_RENDERER_SPARE:-}" ]; then
  say "no spare: one Simulator runs one copy of the app"
  echo "MOTU_RENDERER_READY port=$port"
  exec sleep 86400
fi

# The samples' sources (fetched at their pin), and their modules whose views can be islands.
"$here/../../upstream.sh"
samples="$here/../../upstream/Samples"
modules=(--module "HelloWorld=$samples/HelloWorld/Sources" --module "Game2048=$samples/Game2048/Sources"
  --module "TimingCurves=$samples/TimingCurves/Sources" --module "Wiggles=$here/../../upstream-wiggles/Wiggles-iOS" --module "LabProbes=$here/../../LabProbes/Sources"
  --module "ApiCases=$here/../../ApiCases/Sources")

say "registry: the islands' targets → Generated/Registry.generated.swift"
node "$here/targets.mjs" > "$build/targets.txt"
swift run --quiet --package-path "$repo/swift" --scratch-path "$build/swift" motu-ios-registry \
  "${modules[@]}" --targets-from "$build/targets.txt" --out "$here/Generated/Registry.generated.swift" >&2

if [ -n "${MOTU_IOS_DEVICE:-}" ]; then
  udid="$(xcrun simctl list devices available | grep -m1 -F "    $MOTU_IOS_DEVICE (" | grep -oE '[0-9A-F-]{36}' || true)"
else
  udid="$(xcrun simctl list devices available | grep -m1 -E '^    iPhone' | grep -oE '[0-9A-F-]{36}' || true)"
fi
[ -n "$udid" ] || { say "no available Simulator${MOTU_IOS_DEVICE:+ named $MOTU_IOS_DEVICE}"; exit 2; }

say "building the lagoon host"
(cd "$here" && xcodegen generate --quiet)
xcodebuild -project "$here/MotuLagoon.xcodeproj" -scheme MotuLagoon -configuration Debug \
  -destination "id=$udid" -derivedDataPath "$build/dd" -quiet build >&2
app="$build/dd/Build/Products/Debug-iphonesimulator/MotuLagoon.app"

say "booting $(xcrun simctl list devices | grep -m1 "$udid" | sed -E 's/^ +//')"
xcrun simctl bootstatus "$udid" -b >&2
xcrun simctl install "$udid" "$app"

if [ -n "${MOTU_IOS_LAB_FONT:-}" ]; then
  [ -f "$MOTU_IOS_LAB_FONT" ] || { say "no font at $MOTU_IOS_LAB_FONT"; exit 2; }
  say "lab build: the system UI font drawn as $(basename "$MOTU_IOS_LAB_FONT"), Swift's random stream fixed"
  xcrun -sdk iphonesimulator clang -dynamiclib -O2 -target "$(uname -m)-apple-ios17.0-simulator" \
    -framework CoreText -framework CoreFoundation \
    -DMOTU_LAB_INTERPOSE \
    -o "$build/libmotu-lab-font.dylib" "$repo/swift/ios-lab-font/lab_font.c" \
    "$repo/swift/linux-renderer/Sources/MotuLab/lab_random.c" >&2
  export SIMCTL_CHILD_DYLD_INSERT_LIBRARIES="$build/libmotu-lab-font.dylib"
  export SIMCTL_CHILD_MOTU_LAB_FONT="$MOTU_IOS_LAB_FONT"
  export SIMCTL_CHILD_MOTU_LAB_FONT_LOG=1
fi
# SwiftUI prints its display list per update; the renderer keeps it per frame (PrintTree.swift).
if [ -n "${MOTU_IOS_PRINT_TREE:-}" ]; then export SIMCTL_CHILD_SWIFTUI_PRINT_TREE=1; fi
export SIMCTL_CHILD_MOTU_RENDERER_PORT="$port"
export SIMCTL_CHILD_MOTU_RECORD="${MOTU_RECORD:-}"
export SIMCTL_CHILD_MOTU_XCODE="$(xcodebuild -version | head -1)"
exec xcrun simctl launch --console-pty --terminate-running-process "$udid" dev.motu.lagoon.samples
