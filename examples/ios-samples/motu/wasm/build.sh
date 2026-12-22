#!/usr/bin/env bash
# The sample apps as one WebAssembly module (Package.swift). Prints its path.
#
#   MOTU_OPENSWIFTUI   a checkout of the OpenSwiftUI fork's linux/wasm branch (required; its folder is
#                      named OpenSwiftUI: SwiftPM names the package after it)
#   MOTU_WASM_BUILD    where the build goes (default: ./.build)
#
# Needs Swift 6.3.3 and its WebAssembly SDK (the fork's Docs/Wasm.md).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
engine="$(cd "${MOTU_OPENSWIFTUI:?a checkout of the fork, linux/wasm branch}" && pwd)"
export MOTU_OPENSWIFTUI="$engine" MOTU_WASM=1
export WASM_PACKAGE_DIR="$here" WASM_SCRATCH="${MOTU_WASM_BUILD:-$here/.build}"
"$here/../../upstream.sh" >&2
"$engine/Scripts/build_wasm.sh" --product motu-lagoon-wasm -c release >&2
echo "$WASM_SCRATCH/wasm32-unknown-wasip1/release/motu-lagoon-wasm.wasm"
