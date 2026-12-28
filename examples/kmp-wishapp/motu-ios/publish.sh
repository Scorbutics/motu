#!/usr/bin/env bash
# Builds WishApp's iOS app to WebAssembly (linux/Package.swift, and what swift/linux-renderer/build-wasm.sh needs), stages the browser build and
# publishes the lagoon to the host of ~/.config/motu/host.json (or MOTU_HOST_URL / MOTU_HOST_TOKEN).
#
#   MOTU_INTER         InterVariable.ttf (required): the font the app is measured and drawn with
#   WASM_OPT           binaryen's wasm-opt, when it is not on the PATH
#   PYTHON             a python3 with fonttools
#   STAGE_ONLY=1       stops before publishing: `node packages/ios-wasm/stage.mjs --serve <this>/.web`, then
#                      `?app=WishApp.WishApp`
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
app="$here/../upstream/iosApp/WishApp"
"$here/linux/prepare.sh" --wasm >&2
module="$("$repo/swift/linux-renderer/build-wasm.sh" "$here/linux" | tail -1)"
symbols="$(mktemp)"
trap 'rm -f "$symbols"' EXIT
node "$here/symbols/build.mjs" "$symbols"
# The app's bundle: its Info.plist and strings, and its packages' resources. Not AppKeys.plist: the key in it is
# the author's analytics', which nothing here may use.
files=(--file "/App.app/Info.plist=$app/Info.plist")
for each in "$app"/Resources/*.lproj; do files+=(--file "/App.app/$(basename "$each")=$each"); done
# A package looks for its resources where they were built.
snackbar="$(dirname "$module")/WishAppLagoonLinux_SwiftUISnackbar.resources"
files+=(--file "$snackbar=$snackbar")
node "$repo/packages/ios-wasm/stage.mjs" --module "$module" --kotlin "$here/linux/GeneratedWasm/kotlin" --font "${MOTU_INTER:?InterVariable.ttf}" \
  --out "$here/.web" --locales en --quality 11 --symbols "$symbols" --catalog "WishApp=$app/Resources/Assets.xcassets" "${files[@]}"
[ -n "${STAGE_ONLY:-}" ] && exit 0
cd "$here"
exec node "$repo/packages/cli/src/cli.mjs" lagoon publish --remote
