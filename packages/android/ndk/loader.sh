#!/bin/sh
# Fetch and build motu's loader — the linker that loads an app's Android .so files on this machine — into
# motu's cache. Prints the build folder (the value of -Pmotu.loader) on its last line.
#
#   sh loader.sh            # build if not built; prints the folder
#   sh loader.sh --where    # print the folder if built, exit 1 if not (fetches nothing)
#
# The linker is AOSP's bionic linker (Android 10), as libhybris carries it for glibc hosts: BSD-2-Clause
# or Apache-2.0 as each file states (The Android Open Source Project), in libhybris's hybris/common/q at
# the commit below (see THIRD_PARTY_NOTICES.md). It is fetched from
# libhybris's repository, patched with loader/linker.patch (where a name nobody loaded here defines goes:
# to the host, and where thread_local storage comes from) and built with loader/loader.cpp, motu's side of
# it. Only hybris/common/q and the headers it includes are kept; nothing else of libhybris is built.
#
# Needs: curl or git, a C++ compiler, patch. Exit 0 built · 1 cannot be built here (what is missing is
# said) · 2 could not run (the network) — retry.
set -eu

REPO=https://github.com/libhybris/libhybris
COMMIT=7079712a42ea2754adf747e70c6cc75764c8596e
SHORT=$(printf %s "$COMMIT" | cut -c1-7)
HERE=$(cd "$(dirname "$0")" && pwd)
CACHE=${MOTU_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/motu}/loader/$SHORT
SRC=$CACHE/src BUILD=$CACHE/build
# A changed patch or glue is a different loader: the build folder is keyed by both.
KEY=$(cat "$HERE/loader/linker.patch" "$HERE/loader/loader.cpp" "$0" | cksum | cut -d' ' -f1)
OUT=$BUILD/$KEY

say() { printf 'motu loader: %s\n' "$*" >&2; }
fail() { say "$*"; exit 1; }
retry() { say "$*"; exit 2; }

built() { [ -f "$OUT/libmotu_loader.so" ] && [ -f "$OUT/libmotu_stub.so" ]; }

if [ "${1:-}" = --where ]; then built && { echo "$OUT"; exit 0; }; exit 1; fi
if built; then echo "$OUT"; exit 0; fi

case $(uname -m) in x86_64) ;; *) fail "the loader is built for x86-64 hosts only (this is $(uname -m))" ;; esac
CXX=${CXX:-c++}
command -v "$CXX" >/dev/null 2>&1 || fail "needs a C++ compiler ($CXX)"
command -v patch >/dev/null 2>&1 || fail "needs patch"

say "building the loader (AOSP's linker from libhybris @$SHORT, BSD-2-Clause) into $OUT (once)"
mkdir -p "$CACHE"

# 1. The linker's sources, at the pinned commit: hybris/common/q and the headers it reaches.
if [ ! -f "$SRC/common/q/linker.cpp" ] || [ ! -f "$SRC/LICENSE.BSD-2" ]; then
    rm -rf "$SRC.part" "$SRC.tar"
    mkdir -p "$SRC.part"
    if command -v curl >/dev/null 2>&1; then
        curl -fsSL -o "$SRC.tar.gz" "$REPO/archive/$COMMIT.tar.gz" || retry "could not download $REPO at $COMMIT"
        tar -xzf "$SRC.tar.gz" -C "$SRC.part" --strip-components=2 \
            "libhybris-$COMMIT/hybris/common/q" "libhybris-$COMMIT/hybris/common/strlcpy.c" \
            "libhybris-$COMMIT/hybris/common/strlcat.c" "libhybris-$COMMIT/hybris/include" ||
            fail "the archive of $COMMIT is not shaped as expected"
        tar -xzf "$SRC.tar.gz" -C "$SRC.part" --strip-components=1 "libhybris-$COMMIT/LICENSE.BSD-2" ||
            fail "the archive of $COMMIT has no LICENSE.BSD-2"
        rm -f "$SRC.tar.gz"
    elif command -v git >/dev/null 2>&1; then
        git init -q "$SRC.git" && git -C "$SRC.git" fetch -q --depth 1 "$REPO.git" "$COMMIT" ||
            retry "could not fetch $REPO at $COMMIT"
        git -C "$SRC.git" archive FETCH_HEAD hybris/common/q hybris/common/strlcpy.c hybris/common/strlcat.c \
            hybris/include LICENSE.BSD-2 | tar -x -C "$SRC.part" --strip-components=1
        mv "$SRC.part/hybris/"* "$SRC.part/" && rmdir "$SRC.part/hybris"
        rm -rf "$SRC.git"
    else
        fail "needs curl or git to fetch $REPO"
    fi
    [ -f "$SRC.part/common/q/linker.cpp" ] && [ -f "$SRC.part/LICENSE.BSD-2" ] || fail "the fetched sources have no common/q/linker.cpp or LICENSE.BSD-2"
    rm -rf "$SRC" && mv "$SRC.part" "$SRC"
fi

# 2. Patched, in a copy: the fetched sources stay as fetched.
WORK=$CACHE/work.$$
rm -rf "$WORK"
cp -r "$SRC" "$WORK"
trap 'rm -rf "$WORK"' EXIT
patch -s -p1 -d "$WORK/common/q" < "$HERE/loader/linker.patch" || fail "loader/linker.patch does not apply to $COMMIT"

# 3. Built: the linker's own sources (its Makefile.am's list), then motu's side.
Q=$WORK/common/q
FLAGS="-O2 -g -fPIC -fvisibility=hidden -fno-stack-protector -std=gnu++17 -w -I$Q -I$WORK/include -I$WORK/common
    -I$Q/bionic/libc -I$Q/bionic/libc/include -DDEFAULT_HYBRIS_LD_LIBRARY_PATH=\"\" -D_USING_LIBCXX -DWANT_LINKER_Q"
OBJ=$WORK/obj
mkdir -p "$OBJ"
for f in hybris_compat.cpp bionic/libc/bionic/bionic_call_ifunc_resolver.cpp dlfcn.cpp linker_allocator.cpp \
         linker_block_allocator.cpp linker.cpp linker_cfi.cpp linker_config.cpp linker_dlwarning.cpp \
         linker_gdb_support.cpp linker_globals.cpp linker_logger.cpp linker_main.cpp \
         linker_mapped_file_fragment.cpp linker_memory.cpp linker_namespaces.cpp linker_phdr.cpp \
         linker_sdk_versions.cpp linker_soinfo.cpp linker_tls.cpp linker_utils.cpp rt.cpp \
         bionic/libc/bionic/bionic_elf_tls.cpp bionic/libc/bionic/bionic_allocator.cpp; do
    # shellcheck disable=SC2086
    "$CXX" $FLAGS -c "$Q/$f" -o "$OBJ/$(basename "$f").o" 2>>"$WORK/log" || { cat "$WORK/log" >&2; fail "could not compile $f"; }
done
for f in strlcpy.c strlcat.c; do
    # shellcheck disable=SC2086
    "${CC:-cc}" -O2 -fPIC -fvisibility=hidden -w -c "$WORK/common/$f" -o "$OBJ/$f.o" || fail "could not compile $f"
done
# shellcheck disable=SC2086
"$CXX" $FLAGS -c "$HERE/loader/loader.cpp" -o "$OBJ/motu_loader.o" 2>>"$WORK/log" ||
    { cat "$WORK/log" >&2; fail "could not compile loader/loader.cpp"; }
# Only what motu and the app call is exported: the C++ library's templates stay inside.
printf '{ global: motu_loader_start; bionic_*; __loader_*; rtld_db_dlactivity; local: *; };\n' > "$WORK/exports.map"

mkdir -p "$OUT.part"
"$CXX" -shared -o "$OUT.part/libmotu_loader.so" "$OBJ"/*.o -Wl,-soname,libmotu_loader.so -Wl,--no-undefined \
    -Wl,--version-script="$WORK/exports.map" \
    -lpthread -ldl || fail "could not link the loader"
# The stand-in an Android library name loads as: an empty object, so DT_NEEDED and dlopen() succeed.
# Its soname is a placeholder that loader.cpp overwrites with the Android name it stands in for.
printf '' | "${CC:-cc}" -shared -nostdlib -x c -o "$OUT.part/libmotu_stub.so" - \
    -Wl,-soname,motu-stub-soname-placeholder-0123456789abcdefghijklmnopqrstuvwxyz || fail "could not build the stand-in library"
cp "$SRC/LICENSE.BSD-2" "$OUT.part/LICENSE.linker"
rm -rf "$OUT" && mv "$OUT.part" "$OUT"
say "built $OUT"
echo "$OUT"
