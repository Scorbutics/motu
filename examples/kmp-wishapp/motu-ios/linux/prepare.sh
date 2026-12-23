#!/usr/bin/env bash
# prepare.sh [--wasm]: what Package.swift compiles, from the app's own sources: its Swift packages (deps.sh), its
# Kotlin (Generated/; for a browser, GeneratedWasm/) and its SwiftUI (App/).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../../.." && pwd)"
kotlin=(--out "$here/Generated" --linux-lib napier:2.7.1)
if [ "${1:-}" = --wasm ]; then kotlin=(--out "$here/GeneratedWasm" --wasm); fi

"$here/../../upstream.sh"
"$here/deps.sh"

# The app's Kotlin. Its iOS side at this commit still calls TagEntity(id:title:) and a WishEntity without the
# parameters its shared module has added since (each with a default): Kotlin's export has no default arguments,
# so on a Mac those calls do not compile either. --default-arguments writes them.
"$repo/packages/ios-kmp/build.sh" --project "$here/../../upstream" "${kotlin[@]}" --default-arguments

# Its SwiftUI: links to its files (App/), less excluded.json, `@objc` and `#selector` rewritten where used.
node "$repo/swift/linux-renderer/objc-free.mjs" "$here/../../upstream/iosApp/WishApp" "$here/App" > /dev/null
node -e 'for (const f of Object.keys(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).files)) require("fs").rmSync(`${process.argv[2]}/${f}`);' "$here/excluded.json" "$here/App"
