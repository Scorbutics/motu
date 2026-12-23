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
"$MOTU_OPENSWIFTUI/Scripts/build_wasm.sh" --product motu-lagoon-wasm -c release >&2
echo "$WASM_SCRATCH/wasm32-unknown-wasip1/release/motu-lagoon-wasm.wasm"
