#!/usr/bin/env sh
# Start the motu Android renderer (NRP v0) on ${MOTU_RENDERER_HOST:-127.0.0.1}:${MOTU_RENDERER_PORT:-8787}.
# MOTU_RENDERER_HOST=0.0.0.0 serves it on the LAN too (a lagoon opened on a phone).
# MOTU_RENDERER_ORIGINS=<origin>,…|localhost: only pages from those may drive it (unset: any page).
# MOTU_APP_ROOT (required): the Gradle project of the app to render — the one that applies motu.gradle.
# An app calls this through its own motu/android/run-renderer.sh, which sets it.
# Prints MOTU_RENDERER_READY port=<n> once it accepts connections. Stop it with a {"type":"shutdown"} message.
#
# WITHOUT GRADLE when nothing changed: each start through Gradle records the renderer's launch
# (app/build/motu/renderer-launch, motu.gradle). While no file of the app or of this package is newer than
# that record, every classpath entry is still there, and no Gradle argument is given (but the hub's
# -Pmotu.renderer.public=…), the renderer's JVM is started directly with it. MOTU_RENDERER_GRADLE=1 always
# goes through Gradle. One that serves the app's lab (MOTU_LAB) needs the last build to have compiled it in.
[ -n "$MOTU_APP_ROOT" ] || { echo "run-renderer.sh: set MOTU_APP_ROOT to the app's Gradle root" >&2; exit 2; }
cd "$MOTU_APP_ROOT" || exit 2
# The port, host and origins reach the renderer through the environment, read when it starts (motu.gradle),
# so the same build configuration serves every start: Gradle's configuration cache is kept.
export MOTU_RENDERER_PORT="${MOTU_RENDERER_PORT:-8787}" MOTU_RENDERER_HOST="${MOTU_RENDERER_HOST:-127.0.0.1}" \
  MOTU_RENDERER_ORIGINS="${MOTU_RENDERER_ORIGINS:-}"

launch="$MOTU_APP_ROOT/app/build/motu/renderer-launch"
here="$(cd "$(dirname "$0")" && pwd -P)"
public=false
direct=yes
[ -n "$MOTU_RENDERER_GRADLE" ] && direct=
for a in "$@"; do
  case "$a" in
    -Pmotu.renderer.public=true) public=true ;;
    -Pmotu.renderer.public=false) ;;
    *) direct= ;;
  esac
done
for f in args env java classpath dir home; do [ -f "$launch/$f" ] || direct=; done
# A start that serves the app's lab (MOTU_LAB) needs a build that compiled it in.
[ -n "${MOTU_LAB:-}" ] && ! [ -s "$launch/lab" ] && direct=
if [ -n "$direct" ]; then
  # Anything the build reads, changed since: the app's tree (not what builds write, nor the lagoon's own
  # motu/ project but its android/ part) and this package (the renderer, the native layer, motu.gradle).
  changed=$(find "$MOTU_APP_ROOT" \( -name build -o -name .gradle -o -name .git -o -name .cxx -o -name .idea -o -name node_modules \
      -o \( -path "$MOTU_APP_ROOT/motu/*" ! -path "$MOTU_APP_ROOT/motu/android" ! -path "$MOTU_APP_ROOT/motu/android/*" \) \) -prune \
      -o -type f -newer "$launch/args" -print -quit 2>/dev/null)
  # The app's motu side when it is not in the app's tree (motuHome: an app fetched beside its motu project).
  [ -z "$changed" ] && changed=$(find "$(cat "$launch/home")" \( -name build -o -name node_modules \) -prune \
      -o -type f -newer "$launch/args" -print -quit 2>/dev/null)
  [ -z "$changed" ] && changed=$(find "$here" -name node_modules -prune -o -type f -newer "$launch/args" -print -quit 2>/dev/null)
  if [ -n "$changed" ]; then
    echo "run-renderer.sh: $changed changed since the last build: building"
    direct=
  else
    while IFS= read -r entry; do
      [ -e "$entry" ] || { echo "run-renderer.sh: $entry is gone: building"; direct=; break; }
    done < "$launch/classpath"
  fi
fi
if [ -n "$direct" ]; then
  echo "MOTU_RENDERER_STEP build Nothing changed since the last build: no Gradle"
  echo "MOTU_RENDERER_STEP android"
  . "$launch/env"
  cd "$(cat "$launch/dir")" || exit 2
  exec "$(cat "$launch/java")" "@$launch/args" \
    "-Dmotu.renderer=$MOTU_RENDERER_PORT" "-Dmotu.renderer.host=$MOTU_RENDERER_HOST" \
    "-Dmotu.renderer.origins=$MOTU_RENDERER_ORIGINS" "-Dmotu.renderer.public=$public" \
    "-Dmotu.renderer.token=${MOTU_RENDERER_TOKEN:-}" \
    "-Dmotu.snapshots=${MOTU_SNAPSHOTS:-$HOME/.cache/motu/snapshots}" "-Dmotu.snapshot=${MOTU_RENDERER_SNAPSHOT:-}" \
    "-Dmotu.spare=$([ -n "${MOTU_RENDERER_SPARE:-}" ] && echo true)" \
    org.junit.runner.JUnitCore dev.motu.android.MotuRenderer
fi
exec ./gradlew :app:testDebugUnitTest --tests dev.motu.android.MotuRenderer -Pmotu.renderer=env --console=plain "$@"
