#!/usr/bin/env bash
# Start the motu iOS renderer on LINUX for WishApp's iOS app: its own SwiftUI over its own Kotlin (compiled
# from ../../upstream/shared, packages/ios-kmp), drawn by OpenSwiftUI, on 127.0.0.1:${MOTU_RENDERER_PORT:-8787}.
#
#   MOTU_OPENSWIFTUI       a checkout of the engine to build against (default: its linux/text branch, fetched)
#   MOTU_SKIA              a Skia build to draw with (default: the one fetch-skia.sh fetches; empty: none)
#   OPENSWIFTUI_FONT       the font text is drawn with (default: Inter if installed, else DejaVu Sans)
#   MOTU_RECORD            a file every answer is appended to (JSON lines), for a static lagoon
#   MOTU_LINUX_BUILD       where builds go (default: ./.build)
#   MOTU_LINUX_CONFIG      debug (default) or release (for live use)
#   MOTU_LINUX_BUILD_ONLY  1: build, do not run
#   MOTU_APP_HOME          where the app keeps its database and settings (default: a new empty folder, so each
#                          renderer starts the app as on a fresh install)
#
# Needs a JDK 17+, ANDROID_HOME (the app's Gradle build has an Android module), Swift 6.3, and
# libsqlite3-dev libharfbuzz-dev libfreetype-dev zlib1g-dev pkg-config.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../../.." && pwd)"
app="$here/../../upstream/iosApp/WishApp"
build="${MOTU_LINUX_BUILD:-$here/.build}"
mkdir -p "$build"
say() { echo "motu-linux: $*" >&2; }
config="${MOTU_LINUX_CONFIG:-debug}"
testable=()
if [ "$config" = release ]; then testable=(-Xswiftc -enable-testing); fi
# As the other hosts: the app's code inlines the engine's opaque types (examples/ios-scrumdinger/motu/linux).
testable+=(-Xswiftc -disable-incremental-imports)

"$here/../../upstream.sh"
"$here/deps.sh"

# The app's Kotlin. Its iOS side at this commit still calls TagEntity(id:title:) and a WishEntity without the
# parameters its shared module has added since (each with a default): Kotlin's export has no default arguments,
# so on a Mac those calls do not compile either. --default-arguments writes them.
"$repo/packages/ios-kmp/build.sh" --project "$here/../../upstream" --out "$here/Generated" --linux-lib napier:2.7.1 --default-arguments

# Its SwiftUI: links to its files (App/), less excluded.json, `@objc` and `#selector` rewritten where used.
node "$repo/swift/linux-renderer/objc-free.mjs" "$app" "$here/App" > /dev/null
node -e 'for (const f of Object.keys(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).files)) require("fs").rmSync(`${process.argv[2]}/${f}`);' "$here/excluded.json" "$here/App"

say "registry: the islands' targets → Sources/MotuLagoonLinux/Registry.generated.swift"
node "$here/../ios/targets.mjs" > "$build/targets.txt"
swift run --quiet --package-path "$repo/swift" --scratch-path "$build/registry" motu-ios-registry \
  --module "WishApp=$app" --targets-from "$build/targets.txt" --out "$here/Sources/MotuLagoonLinux/Registry.generated.swift" >&2

# Skia draws a frame many times faster than the renderer's own canvas, which it falls back to (MOTU_SKIA=
# asks for that one).
if [ -z "${MOTU_SKIA+set}" ]; then MOTU_SKIA="$("$repo/swift/linux-renderer/fetch-skia.sh" || true)"; fi
export MOTU_SKIA

say "building the lagoon host on ${MOTU_OPENSWIFTUI:-the fork, linux/text branch}"
# shellcheck source=../../../../swift/linux-renderer/engine-env.sh
source "$repo/swift/linux-renderer/engine-env.sh"
motu_engine_changed "$here" "$build/host"
swift build --package-path "$here" --scratch-path "$build/host" --product motu-lagoon-linux -c "$config" "${testable[@]}" >&2
bin="$(swift build --package-path "$here" --scratch-path "$build/host" -c "$config" "${testable[@]}" --show-bin-path)"

# The app's bundle, flat as an iPhone's: Foundation's main bundle is the folder the executable is in, so the
# executable goes there (a hard link: its own path must be that one) with the app's Info.plist and strings.
# Not AppKeys.plist: the key in it is the author's analytics', which nothing here may use.
bundle="$build/WishApp.app"
rm -rf "$bundle"
mkdir -p "$bundle"
ln -f "$bin/motu-lagoon-linux" "$bundle/WishApp"
ln -s "$app/Info.plist" "$app"/Resources/*.lproj "$bin"/*.resources "$bundle/"

if [ -n "${MOTU_LINUX_BUILD_ONLY:-}" ]; then exit 0; fi

# SF Symbols: the samples' table, and the app's others (symbols/build.mjs).
node "$here/../symbols/build.mjs" "$build/symbols.json"
export OPENSWIFTUI_SYMBOLS="${OPENSWIFTUI_SYMBOLS:-$build/symbols.json}"
export OPENSWIFTUI_ASSET_CATALOGS="${OPENSWIFTUI_ASSET_CATALOGS:-$app/Resources/Assets.xcassets}"
if [ -n "${MOTU_IOS_PRINT_TREE:-}" ]; then export OPENSWIFTUI_PRINT_TREE=1; fi
if [ -z "${MOTU_APP_HOME:-}" ]; then MOTU_APP_HOME="$(mktemp -d "${TMPDIR:-/tmp}/motu-wishapp.XXXXXX")"; fi
export HOME="$MOTU_APP_HOME"
exec "$bundle/WishApp"
