#!/usr/bin/env sh
# Start the motu Android renderer (NRP v0) on 127.0.0.1:${MOTU_RENDERER_PORT:-8787}.
# Prints MOTU_RENDERER_READY port=<n> once it accepts connections. Stop it with a {"type":"shutdown"} message.
cd "$(dirname "$0")/../.." || exit 2
exec ./gradlew :app:testDebugUnitTest --tests dev.motu.android.MotuRenderer \
  -Pmotu.renderer="${MOTU_RENDERER_PORT:-8787}" --console=plain "$@"
