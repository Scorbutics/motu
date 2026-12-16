#!/usr/bin/env sh
# Start the motu Android renderer (NRP v0) on ${MOTU_RENDERER_HOST:-127.0.0.1}:${MOTU_RENDERER_PORT:-8787}.
# MOTU_RENDERER_HOST=0.0.0.0 serves it on the LAN too (a lagoon opened on a phone).
# MOTU_RENDERER_ORIGINS=<origin>,…|localhost: only pages from those may drive it (unset: any page).
# MOTU_APP_ROOT: the Gradle project of the app to render (default: this example's). Another app that
# applies motu.gradle starts its renderer through this script with its own root.
# Prints MOTU_RENDERER_READY port=<n> once it accepts connections. Stop it with a {"type":"shutdown"} message.
cd "${MOTU_APP_ROOT:-$(dirname "$0")/../..}" || exit 2
exec ./gradlew :app:testDebugUnitTest --tests dev.motu.android.MotuRenderer \
  -Pmotu.renderer="${MOTU_RENDERER_PORT:-8787}" -Pmotu.renderer.host="${MOTU_RENDERER_HOST:-127.0.0.1}" \
  -Pmotu.renderer.origins="${MOTU_RENDERER_ORIGINS:-}" --console=plain "$@"
