# Sourced before building anything on the Linux engine (swift/linux-renderer, motu/linux hosts): the settings
# OpenSwiftUI's own build reads, as its Linux CI sets them. Compute is the attribute graph that runs a
# whole view graph on Linux.
#
#   MOTU_OPENSWIFTUI   a checkout of the fork to build against (default: the fork's linux/text branch)
#   OPENSWIFTUI_FONT   the font text is measured and drawn with (default: the engine's search paths)
export OPENSWIFTUI_WERROR="${OPENSWIFTUI_WERROR:-0}"
export OPENSWIFTUI_OPENATTRIBUTESHIMS_ATTRIBUTEGRAPH="${OPENSWIFTUI_OPENATTRIBUTESHIMS_ATTRIBUTEGRAPH:-0}"
export OPENSWIFTUI_OPENATTRIBUTESHIMS_COMPUTE="${OPENSWIFTUI_OPENATTRIBUTESHIMS_COMPUTE:-1}"
export OPENSWIFTUI_OPENATTRIBUTESHIMS_COMPUTE_BINARY="${OPENSWIFTUI_OPENATTRIBUTESHIMS_COMPUTE_BINARY:-0}"
export OPENSWIFTUI_OPENATTRIBUTESHIMS_COMPUTE_SOURCE_VERSION="${OPENSWIFTUI_OPENATTRIBUTESHIMS_COMPUTE_SOURCE_VERSION:-0.6.4-bugfix.2}"
export OPENSWIFTUI_SWIFT_LOG="${OPENSWIFTUI_SWIFT_LOG:-1}"
export OPENSWIFTUI_SWIFT_CRYPTO="${OPENSWIFTUI_SWIFT_CRYPTO:-1}"
if [[ -z "${OPENSWIFTUI_LIB_SWIFT_PATH:-}" ]]; then
  swift_binary="$(readlink -f "$(command -v swift)")"
  OPENSWIFTUI_LIB_SWIFT_PATH="$(dirname "$(dirname "$swift_binary")")/lib/swift"
fi
export OPENSWIFTUI_LIB_SWIFT_PATH
swift_library_path="$(dirname "$OPENSWIFTUI_LIB_SWIFT_PATH")"
export LIBRARY_PATH="$swift_library_path${LIBRARY_PATH:+:$LIBRARY_PATH}"
export LD_LIBRARY_PATH="$swift_library_path:$OPENSWIFTUI_LIB_SWIFT_PATH/linux${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

# A host's own modules are compiled again whole when the engine changes under them. Without library
# evolution an app module inlines the engine's types' layouts (a view's stored properties included), and
# a change to a private stored property leaves the engine's interface as it was, so an incremental build
# keeps the app's old objects: they then copy a value by a layout the engine no longer has, and crash.
# The engine's state (its checkout's HEAD and uncommitted diff) is stamped in the host's build; when it
# changes, the build products of the host package's own targets (`swift package describe`) are dropped.
#   motu_engine_changed <host package dir> <scratch path>
motu_engine_changed() {
  local package="$1" scratch="$2" engine stamp old target dir
  engine="${MOTU_OPENSWIFTUI:-$scratch/checkouts/OpenSwiftUI}"
  [ -d "$engine/.git" ] || [ -f "$engine/.git" ] || return 0
  stamp="$(git -C "$engine" rev-parse HEAD) $(git -C "$engine" diff HEAD -- Sources | sha1sum | cut -c1-12)"
  old="$(cat "$scratch/.engine-stamp" 2>/dev/null || true)"
  [ "$stamp" = "$old" ] && return 0
  if [ -n "$old" ]; then
    echo "motu-linux: the engine changed ($old → $stamp): the host's own modules are built again" >&2
    for target in $(swift package describe --package-path "$package" --type json 2>/dev/null \
        | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const t of JSON.parse(s).targets??[])console.log(t.c99name??t.name)})'); do
      for dir in "$scratch"/*-unknown-linux-gnu/debug "$scratch"/*-unknown-linux-gnu/release; do
        [ -d "$dir" ] && rm -rf "${dir:?}/${target:?}.build"
      done
    done
    # The build plan names the dropped products' files: it is made again with them.
    rm -f "$scratch/debug.yaml" "$scratch/release.yaml"
  fi
  mkdir -p "$scratch"
  echo "$stamp" > "$scratch/.engine-stamp"
}
