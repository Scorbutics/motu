#!/usr/bin/env bash
# Builds Inpenso to WebAssembly, stages the browser build and publishes it as a lagoon of its own. What it needs is
# what ../../ios-apps/motu/publish.sh needs (MOTU_OPENSWIFTUI, MOTU_INTER, MOTU_EMOJI, PYTHON, WASM_OPT, STAGE_ONLY).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
samples="$repo/swift/linux-renderer/examples/ios-samples"
"$here/apps.sh" >&2
module="$(MOTU_PAGE_APPS=only "$repo/swift/linux-renderer/build-wasm.sh" "$samples/motu/linux" | tail -1)"
# Its DEBUG launch arguments restore a backup from its Documents folder: the sample data, given the app's own way.
node "$repo/packages/ios-wasm/stage.mjs" --module "$module" --font "${MOTU_INTER:?InterVariable.ttf}" --out "$here/.web" \
  --locales en --quality "${QUALITY:-11}" --symbols "$samples/symbols/symbols.json" --emoji "${MOTU_EMOJI:?NotoColorEmoji.ttf}" \
  --bundle "Inpenso=$samples/motu/linux/PageApps/bundles/Inpenso" \
  --dated "/var/empty/Documents/sample.json=$here/sample.json" --launch "Inpenso=-importBackup sample.json -importMode replace"
[ -n "${STAGE_ONLY:-}" ] && exit 0
cd "$here"
exec node "$repo/packages/cli/src/cli.mjs" lagoon publish --remote
