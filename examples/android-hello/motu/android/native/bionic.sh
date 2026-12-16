#!/bin/sh
# Fetch and build bionic_translation — the linker and libc layer that loads an app's Android .so files on
# this machine — at the one commit motu is tested against, into motu's cache. Prints the build folder (the
# value of -Pmotu.bionic) on its last line.
#
#   sh bionic.sh            # build if not built; prints the folder
#   sh bionic.sh --where    # print the folder if built, exit 1 if not (fetches nothing)
#
# bionic_translation is NOT part of motu and is never shipped with it: it is fetched from its own
# repository and built here, on the machine that runs the renderer. It comes from Android Translation
# Layer (GPL-3.0-or-later) and carries code from AOSP (Apache-2.0) and android2gnulinux; its terms are
# its own, in the fetched sources. Do not redistribute a build without honouring them.
#
# Needs: git or curl, a C compiler, pkg-config, meson and ninja (fetched with pip into the cache when
# missing), and the development files of libelf, libunwind (>= 1.8), libbsd and EGL. Without sudo: on
# a Debian/Ubuntu host the missing development packages are downloaded (`apt-get download`) and unpacked
# into the cache, never installed. Exit 0 built · 1 cannot be built here (what is missing is said) ·
# 2 could not run (the network, a download) — retry.
set -eu

REPO=https://gitlab.com/android_translation_layer/bionic_translation
COMMIT=764bd6c823fb1270dd1f19f4d23570fc7e4c7e43
SHORT=$(printf %s "$COMMIT" | cut -c1-7)
CACHE=${MOTU_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/motu}/bionic/$SHORT
SRC=$CACHE/src BUILD=$CACHE/build PREFIX=$CACHE/prefix TOOLS=$CACHE/tools
STAMP=$BUILD/.motu-built

say() { printf 'motu bionic: %s\n' "$*" >&2; }
fail() { say "$*"; exit 1; }
retry() { say "$*"; exit 2; }

built() { [ -f "$STAMP" ] && [ -f "$BUILD/libc_bio.so.0" ] && [ -f "$BUILD/libdl_bio.so.0" ]; }

if [ "${1:-}" = --where ]; then built && { echo "$BUILD"; exit 0; }; exit 1; fi
if built; then echo "$BUILD"; exit 0; fi

say "building bionic_translation @$SHORT into $CACHE (once)"
say "bionic_translation is GPL-3.0-or-later software fetched from $REPO, not part of motu"
mkdir -p "$CACHE"

# 1. The sources, at the pinned commit.
if [ ! -f "$SRC/meson.build" ]; then
    rm -rf "$SRC.part"
    if command -v git >/dev/null 2>&1; then
        git init -q "$SRC.part" &&
        git -C "$SRC.part" fetch -q --depth 1 "$REPO.git" "$COMMIT" &&
        git -C "$SRC.part" checkout -q FETCH_HEAD || retry "could not fetch $REPO at $COMMIT"
        [ "$(git -C "$SRC.part" rev-parse HEAD)" = "$COMMIT" ] || fail "fetched a different commit than $COMMIT"
    elif command -v curl >/dev/null 2>&1; then
        mkdir -p "$SRC.part"
        curl -fsSL "$REPO/-/archive/$COMMIT/bionic_translation-$COMMIT.tar.gz" |
            tar -xz -C "$SRC.part" --strip-components=1 || retry "could not download $REPO at $COMMIT"
    else
        fail "needs git or curl to fetch $REPO"
    fi
    rm -rf "$SRC" && mv "$SRC.part" "$SRC"
fi

# 2. The build tools.
command -v cc >/dev/null 2>&1 || fail "needs a C compiler (cc)"
command -v pkg-config >/dev/null 2>&1 || fail "needs pkg-config"
PATH=$TOOLS/bin:$PATH
if ! command -v meson >/dev/null 2>&1 || ! command -v ninja >/dev/null 2>&1; then
    command -v python3 >/dev/null 2>&1 || fail "needs meson and ninja (or python3 to fetch them)"
    say "fetching meson and ninja into $TOOLS"
    python3 -m venv "$TOOLS" >/dev/null || fail "python3 cannot make a virtual environment (python3-venv) for meson"
    "$TOOLS/bin/pip" install -q meson ninja || retry "could not fetch meson and ninja with pip"
fi

# 3. The libraries it links: the host's own, else their development files unpacked into the cache.
case $(uname -m) in x86_64) TRIPLE=x86_64-linux-gnu ;; aarch64|arm64) TRIPLE=aarch64-linux-gnu ;; *) TRIPLE=$(uname -m)-linux-gnu ;; esac
LIBDIR=$PREFIX/usr/lib/$TRIPLE
export PKG_CONFIG_PATH="$LIBDIR/pkgconfig:$PREFIX/usr/share/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
missing() {
    out=
    pkg-config --exists libelf || out="$out libelf-dev"
    pkg-config --exists 'libunwind >= 1.8.0' || out="$out libunwind-dev"
    pkg-config --exists libbsd || out="$out libbsd-dev libmd-dev"
    pkg-config --exists egl || out="$out libegl-dev"
    printf %s "$out"
}
need=$(missing)
if [ -n "$need" ]; then
    command -v apt-get >/dev/null 2>&1 && command -v dpkg-deb >/dev/null 2>&1 ||
        fail "needs the development files of:$need (install them, or point PKG_CONFIG_PATH at them)"
    say "unpacking$need into $PREFIX (downloaded, not installed)"
    mkdir -p "$CACHE/debs" "$PREFIX"
    (cd "$CACHE/debs" && apt-get download $need >/dev/null 2>&1) || retry "apt-get download$need failed"
    for deb in "$CACHE"/debs/*.deb; do dpkg-deb -x "$deb" "$PREFIX"; done
    # Their .pc files name /usr: point them at the cache.
    for pc in "$LIBDIR"/pkgconfig/*.pc "$PREFIX"/usr/share/pkgconfig/*.pc; do
        [ -f "$pc" ] && sed -i "s|^prefix=/usr\$|prefix=$PREFIX/usr|" "$pc"
    done
    # Their link names (libunwind.so -> libunwind.so.8.2.0) point at the runtime library, which is the
    # HOST's, not in the cache: point each at the host's, or the linker quietly takes the static archive
    # beside it instead — whose own dependencies then go missing at load time. No archive is kept.
    rm -f "$LIBDIR"/*.a
    for so in "$LIBDIR"/*.so; do
        [ -L "$so" ] || continue
        [ -e "$so" ] && continue
        target=$(basename "$(readlink "$so")")
        [ -L "$LIBDIR/$target" ] && continue # a link name to another link name here: fixed by its own turn
        host=
        for d in /usr/lib/$TRIPLE /lib/$TRIPLE /usr/lib64 /usr/lib; do
            [ -e "$d/$target" ] && { host=$d/$target; break; }
        done
        # A different patch level on the host: its library of the same soname.
        [ -n "$host" ] || host=$(ldconfig -p 2>/dev/null | grep -F "$(basename "$so")." | grep -F "$TRIPLE" | head -1 | sed 's/.*=> //')
        [ -n "$host" ] || host=$(ldconfig -p 2>/dev/null | grep -F "$(basename "$so")." | head -1 | sed 's/.*=> //')
        [ -n "$host" ] && ln -sf "$host" "$so" || say "the host has no runtime library for $(basename "$so")"
    done
    need=$(missing)
    [ -z "$need" ] || fail "still missing after unpacking:$need"
fi

# 4. Build. The cache's libraries are only headers and link names; the runtime ones are the host's.
rm -rf "$BUILD"
meson setup "$BUILD" "$SRC" \
    -Dc_args="-I$PREFIX/usr/include" -Dcpp_args="-I$PREFIX/usr/include" \
    -Dc_link_args="-L$LIBDIR" -Dcpp_link_args="-L$LIBDIR" >&2 || fail "meson could not configure (see $BUILD/meson-logs)"
ninja -C "$BUILD" >&2 || fail "the build failed (see above)"
for lib in libc_bio.so.0 libdl_bio.so.0 libstdc++_bio.so.0; do
    [ -f "$BUILD/$lib" ] || fail "the build produced no $lib"
    # Built is not loadable: every symbol it needs must be found by this host's loader.
    if command -v ldd >/dev/null 2>&1 && ldd -r "$BUILD/$lib" 2>&1 | grep -q 'undefined symbol'; then
        ldd -r "$BUILD/$lib" 2>&1 | grep 'undefined symbol' | head -5 >&2
        fail "$lib links symbols this host does not answer"
    fi
done
echo "$COMMIT" > "$STAMP"
say "built: $BUILD"
echo "$BUILD"
