#!/usr/bin/env bash
# Builds the apps to WebAssembly, stages the browser build and publishes the lagoon to the host of
# ~/.config/motu/host.json (or MOTU_HOST_URL / MOTU_HOST_TOKEN).
#
#   MOTU_OPENSWIFTUI   a checkout of the OpenSwiftUI fork's linux/text branch, which has linux/wasm in it (required)
#   MOTU_INTER         InterVariable.ttf (required): the font the apps are measured and drawn with
#   MOTU_EMOJI         NotoColorEmoji.ttf (required): github.com/googlefonts/noto-emoji, OFL
#   PYTHON             a python3 with fonttools
#   WASM_OPT           binaryen's wasm-opt, when it is not on the PATH
#   STAGE_ONLY=1       stops before publishing: `node packages/ios-wasm/stage.mjs --serve <this>/.web`
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
samples="$repo/swift/linux-renderer/examples/ios-samples"
"$samples/upstream.sh" >&2
"$here/apps.sh" >&2
module="$("$repo/swift/linux-renderer/build-wasm.sh" "$samples/motu/linux" | tail -1)"
node "$repo/packages/ios-wasm/stage.mjs" --module "$module" --font "${MOTU_INTER:?InterVariable.ttf}" --out "$here/.web" \
  --warm "$here/warm" --locales en --quality 11 \
  --symbols "$samples/symbols/symbols.json" --catalog "Wiggles=$samples/upstream-wiggles/Wiggles-iOS/Assets.xcassets" \
  --catalog "Skailer=$samples/upstream-skailer/Skailer/Assets.xcassets" --apart yes --fonts "Skailer=$samples/upstream-skailer/Skailer/Lato" --emoji "${MOTU_EMOJI:?NotoColorEmoji.ttf}" \
  --bundle "Expenso_iOS=$samples/motu/linux/PageApps/bundles/Expenso_iOS" --bundle "GoCycling=$samples/motu/linux/PageApps/bundles/GoCycling"
[ -n "${STAGE_ONLY:-}" ] && exit 0
cd "$here"
exec node "$repo/packages/cli/src/cli.mjs" lagoon publish --remote
