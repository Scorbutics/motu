#!/usr/bin/env sh
# This app's motu renderer: @motujs/android's, run in THIS app's Gradle project — its classes, its
# resources, its manifest. Same variables as that script (MOTU_RENDERER_PORT, _HOST, _ORIGINS).
here="$(cd "$(dirname "$0")" && pwd)"
MOTU_APP_ROOT="$(cd "$here/../.." && pwd)" exec "$here/../node_modules/@motujs/android/run-renderer.sh" "$@"
