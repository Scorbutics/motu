#!/bin/sh
# The renderer's JVM as a DEVICE: Gradle starts it through this script (motu.gradle sets it as the
# renderer task's `executable`), with MOTU_RENDERER_JAVA the JVM it would have started.
#
# On a phone an app's data folder never moves (/data/user/0/<package>), and apps keep absolute paths to
# their own files (PSDK stores its projects' folder in its database). Robolectric gives each run a new
# temporary one, so data saved by one renderer (a snapshot, AppData.kt) names a folder the next one
# does not have. Here every renderer sees ONE path, MOTU_DEVICE_DIR, as its own: a private tmpfs
# mounted there in a mount namespace of this process alone, so renderers of the same app never share
# it and nothing is left behind when the process ends. The JVM learns it as -Dmotu.dataDir. In that
# namespace the process is its user mapped to root (mount asks for it), so the JVM is told its user's
# own home and name, which it would otherwise read as root's.
#
# Its temporary files go there too (-Djava.io.tmpdir): Robolectric extracts its native runtime and makes
# a folder per run (~140 MB together), deleted when the JVM exits normally and left in /tmp by one that is
# killed or crashes. In the private folder they go with the process, however it ends. Its shared asset
# cache (robolectric-nativeruntime-assets) stays in /tmp, linked: one copy for every renderer.
#
# Where that cannot be done (no `unshare`, user namespaces refused), the JVM starts as before and the
# renderer keeps Robolectric's temporary folder: snapshots then restore with the paths they were taken
# under linked, and say so.
java="${MOTU_RENDERER_JAVA:?renderer-jvm.sh: MOTU_RENDERER_JAVA is not set}"
seen="${MOTU_DEVICE_DIR:-}"
preload="${LD_PRELOAD:-}"
unset LD_PRELOAD
if [ -n "$seen" ] && command -v unshare >/dev/null 2>&1 && mkdir -p "$seen" 2>/dev/null \
   && unshare --user --map-root-user --mount sh -c 'mount -t tmpfs motu-device "$1"' probe "$seen" 2>/dev/null; then
  exec unshare --user --map-root-user --mount sh -c '
    seen="$1"; preload="$2"; shift 2
    mount -t tmpfs -o mode=0700 motu-device "$seen" || { echo "renderer-jvm.sh: could not mount a private data folder at $seen" >&2; exit 97; }
    # The assets of Robolectric (fonts, ICU: ~190 MB) are a cache every run shares: still the one in /tmp.
    mkdir -p "$seen/.tmp" /tmp/robolectric-nativeruntime-assets 2>/dev/null
    ln -s /tmp/robolectric-nativeruntime-assets "$seen/.tmp/robolectric-nativeruntime-assets"
    [ -n "$preload" ] && export LD_PRELOAD="$preload"
    exec "$@"' renderer-jvm "$seen" "$preload" "$java" "-Dmotu.dataDir=$seen" \
      "-Duser.home=${HOME:-$(getent passwd "$(id -u)" | cut -d: -f6)}" "-Duser.name=$(id -un)" "-Djava.io.tmpdir=$seen/.tmp" "$@"
fi
[ -n "$preload" ] && export LD_PRELOAD="$preload"
exec "$java" "$@"
