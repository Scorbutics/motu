# Sourced by the shell scripts: S, the WjASM checkout ($WJASM, else ~/dev/WjASM, by its real path: the JVM
# mounts that one), and the app (app.js: APP, CLASSPATH_FILE, WEBN, JVM_MOUNTS).
S="$(cd "${WJASM:-$HOME/dev/WjASM}" 2>/dev/null && pwd -P)"
[[ -f $S/build.sh && -f $S/snap/jvm-node.js ]] || { echo "WJASM=<the WjASM checkout>: $S is not one" >&2; exit 2; }
_M="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP=${APP:-$(node "$_M/app.js" APP)} || exit 2
export APP
CLASSPATH_FILE=$(node "$_M/app.js" CLASSPATH_FILE) || exit 2
WEBN=$(node "$_M/app.js" WEBN) || exit 2
export JVM_MOUNTS=${JVM_MOUNTS:-$(node "$_M/app.js" JVM_MOUNTS)}
