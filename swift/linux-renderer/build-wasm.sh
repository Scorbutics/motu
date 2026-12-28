#!/usr/bin/env bash
# build-wasm.sh <package>: an app's lagoon host for a BROWSER, from the package that builds it on Linux
# (examples/*/motu*/linux, which reads MOTU_WASM as this one does). Prints the module's path.
#
#   MOTU_OPENSWIFTUI   a checkout of the OpenSwiftUI fork's linux/wasm branch (required; its folder is
#                      named OpenSwiftUI: SwiftPM names the package after it)
#   MOTU_WASM_BUILD    where the build goes (default: <package>/.build/wasm)
#
# Needs Swift 6.3.3 and its WebAssembly SDK (the fork's Docs/Wasm.md).
set -euo pipefail
package="$(cd "$1" && pwd)"
MOTU_OPENSWIFTUI="$(cd "${MOTU_OPENSWIFTUI:?a checkout of the fork, linux/wasm branch}" && pwd)"
export MOTU_OPENSWIFTUI MOTU_WASM=1
export WASM_PACKAGE_DIR="$package" WASM_SCRATCH="${MOTU_WASM_BUILD:-$package/.build/wasm}"
build="$MOTU_OPENSWIFTUI/Scripts/build_wasm.sh"
release="$WASM_SCRATCH/wasm32-unknown-wasip1/release"
# The larger apps laid out for the page (oracle/apps/launch.mjs page): what Core Data gives one's @NSManaged
# properties is written from the app's own object files, so those are built first.
if [ -f "$package/PageApps/page-apps.json" ]; then
  for app in $(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).filter((m) => m.coreData).map((m) => m.name).join(" ")' "$package/PageApps/page-apps.json"); do
    "$build" --target "$app" -c release >&2
    accessors="$package/PageApps/Sources/${app}_Accessors/Accessors.swift"
    node "$(dirname "${BASH_SOURCE[0]}")/managed-accessors.mjs" "$accessors.new" "$release/$app.build" >&2
    if cmp -s "$accessors.new" "$accessors"; then rm "$accessors.new"; else mv "$accessors.new" "$accessors"; fi
  done
fi
"$build" --product motu-lagoon-wasm -c release >&2
echo "$release/motu-lagoon-wasm.wasm"
