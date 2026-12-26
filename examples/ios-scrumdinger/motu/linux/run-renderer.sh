#!/usr/bin/env bash
# Start the motu iOS renderer on LINUX (NRP v0) for Scrumdinger: the app's SwiftUI views drawn by OpenSwiftUI, no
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
#   MOTU_LINUX_BUILD_ONLY  1: build, do not run (what oracle/coverage/prune-linux.mjs builds to find
#                      what does not compile against the engine: excluded.json)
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

# The app's sources (fetched at their pin), and the modules whose views can be islands: <Module>=<its sources>.
"$here/../../upstream.sh"
modules=(--module "Scrum=$here/../../upstream/Library/Sources/Scrum" --module "ScrumIslands=$here/../../Islands")

# The islands whose views do not compile against the engine (excluded.json) are left out of the Linux
# registry, which is this host's own (iOS mounts every island from ios/Generated).
say "registry: the islands' targets, less excluded.json's → Sources/MotuLagoonLinux/Registry.generated.swift"
node "$here/../ios/targets.mjs" | node -e '
  const excluded = new Set(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).islands);
  const lines = require("fs").readFileSync(0, "utf8").split("\n").filter((t) => t && !excluded.has(t));
  process.stdout.write(lines.join("\n") + "\n");' "$here/excluded.json" > "$build/targets.txt"
swift run --quiet --package-path "$repo/swift" --scratch-path "$build/registry" motu-ios-registry \
  "${modules[@]}" --targets-from "$build/targets.txt" --out "$here/Sources/MotuLagoonLinux/Registry.generated.swift" >&2

# excluded.json's files into Package.swift (SwiftPM caches a manifest's evaluation: it would not see the
# list change), only when they differ.
node -e '
  const fs = require("fs");
  const [list, manifest] = process.argv.slice(1);
  const files = JSON.parse(fs.readFileSync(list, "utf8")).files;
  const entries = Object.entries(files).filter(([, f]) => f.length)
    .map(([m, f]) => `    ${JSON.stringify(m)}: [${f.map((x) => JSON.stringify(x)).join(", ")}],`);
  const block = `let excluded: [String: [String]] = ${entries.length ? `[\n${entries.join("\n")}\n]` : "[:]"}`;
  const text = fs.readFileSync(manifest, "utf8");
  const next = text.replace(/(\/\/ BEGIN excluded\.json\n)[\s\S]*?(\n\/\/ END excluded\.json)/, `$1${block}$2`);
  if (next !== text) fs.writeFileSync(manifest, next);' "$here/excluded.json" "$here/Package.swift"

say "building the lagoon host on ${MOTU_OPENSWIFTUI:-the fork, linux/text branch}"
# shellcheck source=../../../../swift/linux-renderer/engine-env.sh
source "$repo/swift/linux-renderer/engine-env.sh"
motu_engine_changed "$here" "$build/host"
swift build --package-path "$here" --scratch-path "$build/host" --product motu-lagoon-linux \
  -c "$config" "${testable[@]}" >&2

if [ -n "${MOTU_LINUX_BUILD_ONLY:-}" ]; then exit 0; fi

# SF Symbols, which are not open: the engine's table (built for ios-samples by its symbols/build.mjs) of their
# boxes as measured on the oracle, open-licence stand-ins inside. The engine reads it where CoreUI is not.
export OPENSWIFTUI_SYMBOLS="${OPENSWIFTUI_SYMBOLS:-$repo/examples/ios-samples/symbols/symbols.json}"
# The app's asset catalogs (its named colours), where the engine reads them on Linux: every *.xcassets of the
# app as fetched (upstream/), colon-separated. Without them a named colour compiles but draws clear.
if [ -z "${OPENSWIFTUI_ASSET_CATALOGS:-}" ]; then
  OPENSWIFTUI_ASSET_CATALOGS="$(find "$here/../../upstream" -type d -name '*.xcassets' -not -path '*/.build/*' | sort | paste -sd: -)"
  export OPENSWIFTUI_ASSET_CATALOGS
fi
# The engine prints the display list it settled on; the renderer keeps it per frame (PrintTree.swift),
# beside SwiftUI's from the oracle (MOTU_IOS_PRINT_TREE, as ios/run-renderer.sh).
if [ -n "${MOTU_IOS_PRINT_TREE:-}" ]; then export OPENSWIFTUI_PRINT_TREE=1; fi
exec "$(swift build --package-path "$here" --scratch-path "$build/host" -c "$config" "${testable[@]}" --show-bin-path)/motu-lagoon-linux"
