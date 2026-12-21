#!/usr/bin/env bash
# build/robo-direct.jar (DIRECT=1): motu's engine-neutral loader patches (packages/android-browser/patches),
# copied into robo/direct-patches; MotuClassFix there gates its CheerpJ workaround (-Dmotu.classfix.inner).
set -euo pipefail
R="$(cd "$(dirname "$0")/.." && pwd)"  # packages/android-browser/wjasm
S="$(cd "${WJASM:-$HOME/dev/WjASM}" 2>/dev/null && pwd -P)"; [[ -f $S/build.sh && -f $S/snap/jvm-node.js ]] || { echo "WJASM=<the WjASM checkout>: $S is not one" >&2; exit 2; }
. "$S/env.sh"
CP=$(grep -v "^$" "$CLASSPATH_FILE" | paste -sd:)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
"$S/build/host/images/jdk/bin/javac" --release 11 -nowarn -d "$T" -cp "$CP" $(find "$R/robo/direct-patches" -name '*.java')
"$S/build/host/images/jdk/bin/jar" --create --date=2010-01-01T00:00:02Z --file "$S/build/robo-direct.jar" -C "$T" .
unzip -l "$S/build/robo-direct.jar" | tail -1

# build/direct-deps/<android-all>.jar: the framework jar staged as motu's stage.mjs does (MotuPrefix runs
# MotuClassFix over every class once; then native/ and icu/ are dropped), but with the CheerpJ workaround
# off, as at run time. Written beside and renamed over: the old file may be a hard link into motu's build.
ALLV=15-robolectric-14663667-2-i7; ALLJ=android-all-instrumented-$ALLV.jar
SRC=$HOME/.m2/repository/org/robolectric/android-all-instrumented/$ALLV/$ALLJ
(cd "$(dirname "$SRC")" && echo "$(cat "$ALLJ.sha512" | cut -c1-128)  $ALLJ" | sha512sum --quiet -c -) || { echo "$SRC does not match its .sha512" >&2; exit 1; }
"$S/build/host/images/jdk/bin/javac" --release 11 -nowarn -d "$T" -cp "$T:$CP" "$R/robo/direct-tools/MotuPrefix.java"
OUTJ="$S/build/direct-deps/$ALLJ"
# Only when what it depends on changed: a restaged jar under an existing snapshot breaks its restore.
P="$R/robo/direct-patches/org/robolectric/internal/bytecode"
if [[ -f "$OUTJ" && "$OUTJ" -nt "$P/MotuClassFix.java" && "$OUTJ" -nt "$P/MotuDirect.java" && "$OUTJ" -nt "$R/robo/direct-tools/MotuPrefix.java" && "$OUTJ" -nt "$SRC" ]]; then
  echo "$OUTJ is up to date"; exit 0
fi
"$S/build/host/images/jdk/bin/java" -Dmotu.classfix.inner=false -cp "$T:$CP" MotuPrefix "$SRC" "$OUTJ.tmp"
zip -q -d "$OUTJ.tmp" 'native/*' 'icu/*' || [[ $? == 12 ]]
mv -f "$OUTJ.tmp" "$OUTJ"
ls -la "$OUTJ"
