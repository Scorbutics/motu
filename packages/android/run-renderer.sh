#!/usr/bin/env sh
# Start the motu Android renderer (NRP v0) on ${MOTU_RENDERER_HOST:-127.0.0.1}:${MOTU_RENDERER_PORT:-8787}.
# MOTU_RENDERER_HOST=0.0.0.0 serves it on the LAN too (a lagoon opened on a phone).
# MOTU_RENDERER_ORIGINS=<origin>,…|localhost: only pages from those may drive it (unset: any page).
# MOTU_APP_ROOT (required): the Gradle project of the app to render — the one that applies motu.gradle.
# An app calls this through its own motu/android/run-renderer.sh, which sets it.
# Prints MOTU_RENDERER_READY port=<n> once it accepts connections. Stop it with a {"type":"shutdown"} message.
[ -n "$MOTU_APP_ROOT" ] || { echo "run-renderer.sh: set MOTU_APP_ROOT to the app's Gradle root" >&2; exit 2; }
cd "$MOTU_APP_ROOT" || exit 2
exec ./gradlew :app:testDebugUnitTest --tests dev.motu.android.MotuRenderer \
  -Pmotu.renderer="${MOTU_RENDERER_PORT:-8787}" -Pmotu.renderer.host="${MOTU_RENDERER_HOST:-127.0.0.1}" \
  -Pmotu.renderer.origins="${MOTU_RENDERER_ORIGINS:-}" --console=plain "$@"
