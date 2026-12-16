#!/usr/bin/env sh
# This app's motu renderer: the shared one (examples/android-hello/motu/android), run in THIS app's
# Gradle project — its classes, its resources, its manifest. Same variables as the shared script.
here="$(cd "$(dirname "$0")" && pwd)"
MOTU_APP_ROOT="$(cd "$here/../.." && pwd)" exec "$here/../../../android-hello/motu/android/run-renderer.sh" "$@"
