#!/usr/bin/env sh
# This app's motu renderer: @motujs/android's, run in the app's own Gradle project (../../upstream, fetched
# by upstream.sh) — its classes, its shared module, its resources, its manifest.
here="$(cd "$(dirname "$0")" && pwd)"
[ -x "$here/../../upstream/gradlew" ] || { echo "run-renderer.sh: run examples/kmp-wishapp/upstream.sh first (the app is not stored here)" >&2; exit 2; }
MOTU_APP_ROOT="$(cd "$here/../../upstream" && pwd)" exec "$here/../node_modules/@motujs/android/run-renderer.sh" "$@"
