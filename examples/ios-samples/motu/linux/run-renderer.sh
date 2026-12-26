#!/usr/bin/env bash
# Start the motu iOS renderer on LINUX (NRP v0) for OpenSwiftUI-Samples: the samples' SwiftUI views drawn by OpenSwiftUI, no
# Simulator and no Apple hardware, on 127.0.0.1:${MOTU_RENDERER_PORT:-8787}. ios/run-renderer.sh comes
# here on any machine that is not a Mac.
#
#   MOTU_OPENSWIFTUI   a checkout of the engine (the OpenSwiftUI fork) to build against; default: its
#                      linux/text branch, fetched
#   OPENSWIFTUI_FONT   the font text is measured and drawn with (default: Inter if installed, else
#                      DejaVu Sans): the oracle draws SF Pro, which is not on Linux
#   MOTU_RECORD        a file every answer is appended to (JSON lines), for a static lagoon
#   MOTU_LINUX_BUILD   where builds go (default: ./.build)
#   MOTU_LINUX_CONFIG  debug (default: quicker to build, what the checks use) or release (what live use
#                      wants: a page streaming the app at 60 frames a second; the first build takes ~10 min)
#
# Needs Swift 6.3 and libharfbuzz-dev, libfreetype-dev, zlib1g-dev, libsqlite3-dev, pkg-config. Generates the registry
# from the islands' targets (as the iOS host does), builds the host, and runs it attached: prints
# MOTU_RENDERER_READY port=<n> once it accepts connections.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../../.." && pwd)"
build="${MOTU_LINUX_BUILD:-$here/.build}"
mkdir -p "$build"
say() { echo "motu-linux: $*" >&2; }
config="${MOTU_LINUX_CONFIG:-debug}"
# The registry reaches the apps' own (internal) views with `@testable import`: a release build allows it.
testable=()
if [ "$config" = release ]; then testable=(-Xswiftc -enable-testing); fi
# A module the engine changes under is built again whole: the app's code inlines the engine's opaque
# result types, and an incremental build across modules misses a change to one (an app object left
# from before then reads a layout the engine no longer has, and crashes).
testable+=(-Xswiftc -disable-incremental-imports)

# The samples' sources (fetched at their pin), and their modules whose views can be islands.
"$here/../../upstream.sh"
samples="$here/../../upstream/Samples"
modules=(--module "HelloWorld=$samples/HelloWorld/Sources" --module "Game2048=$samples/Game2048/Sources"
  --module "TimingCurves=$samples/TimingCurves/Sources" --module "Wiggles=$here/../../upstream-wiggles/Wiggles-iOS" --module "LabProbes=$here/../../LabProbes/Sources"
  --module "ApiCases=$here/../../ApiCases/Sources")

say "registry: the islands' targets → ios/Generated/Registry.generated.swift"
node "$here/../ios/targets.mjs" > "$build/targets.txt"
swift run --quiet --package-path "$repo/swift" --scratch-path "$build/registry" motu-ios-registry \
  "${modules[@]}" --targets-from "$build/targets.txt" --out "$here/../ios/Generated/Registry.generated.swift" >&2

# A target whose sources declare Objective-C names, which Swift on Linux cannot compile: its mirror
# without them (ObjCFree/<target>), which Package.swift compiles in its place.
for target in "$here"/Sources/*; do
  [ -L "$target" ] || continue
  node "$repo/swift/linux-renderer/objc-free.mjs" "$target" "$here/ObjCFree/$(basename "$target")" > /dev/null
done

say "building the lagoon host on ${MOTU_OPENSWIFTUI:-the fork, linux/text branch}"
# shellcheck source=../../../../swift/linux-renderer/engine-env.sh
source "$repo/swift/linux-renderer/engine-env.sh"
motu_engine_changed "$here" "$build/host"
# Core Data's accessors of the probes' @NSManaged declarations, which iOS supplies at run time: read
# from LabProbes' object files (left undefined there), written into Sources/ManagedAccessors, linked.
say "Core Data: the probes' @NSManaged accessors → Sources/ManagedAccessors"
swift build --package-path "$here" --scratch-path "$build/host" --target LabProbes -c "$config" "${testable[@]}" >&2
bin="$(swift build --package-path "$here" --scratch-path "$build/host" -c "$config" "${testable[@]}" --show-bin-path)"
node "$repo/swift/linux-renderer/managed-accessors.mjs" "$here/Sources/ManagedAccessors/Accessors.generated.swift" "$bin/LabProbes.build" >&2
swift build --package-path "$here" --scratch-path "$build/host" --product motu-lagoon-linux \
  -c "$config" "${testable[@]}" >&2

# SF Symbols, which are not open: their boxes as measured on the oracle, open-licence stand-ins inside
# (../../symbols, built by its build.mjs). The engine reads the table where CoreUI is not.
export OPENSWIFTUI_SYMBOLS="${OPENSWIFTUI_SYMBOLS:-$here/../../symbols/symbols.json}"
# The engine prints the display list it settled on; the renderer keeps it per frame (PrintTree.swift),
# beside SwiftUI's from the oracle (MOTU_IOS_PRINT_TREE, as ios/run-renderer.sh).
if [ -n "${MOTU_IOS_PRINT_TREE:-}" ]; then export OPENSWIFTUI_PRINT_TREE=1; fi
exec "$(swift build --package-path "$here" --scratch-path "$build/host" -c "$config" "${testable[@]}" --show-bin-path)/motu-lagoon-linux"
