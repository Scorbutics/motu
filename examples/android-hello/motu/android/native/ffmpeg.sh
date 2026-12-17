#!/bin/sh
# The development headers of the FFmpeg this machine already runs (its libavformat, libavcodec, libswresample,
# the ones `ffmpeg` itself uses), fetched into motu's cache once: native/media.c decodes what an app plays
# with them. Prints the include folder on its last line.
#
#   sh ffmpeg.sh            # fetch if not fetched; prints the folder
#   sh ffmpeg.sh --where    # print the folder if fetched, exit 1 if not (fetches nothing)
#
# Beside the folder, link.txt: the linker arguments for the host's libraries of that release.
#
# FFmpeg is NOT part of motu and is never shipped with it: the libraries are the host's own, and only the
# headers of the same release are fetched, from ffmpeg.org. FFmpeg is LGPL-2.1-or-later (GPL-2.0-or-later
# when built with its GPL parts, as distributions do); its terms are its own, in the fetched sources.
#
# Exit 0 fetched · 1 cannot be used here (no ffmpeg on this machine, or its libraries are missing) ·
# 2 could not run (the network, a download) — retry.
set -eu

say() { printf 'motu ffmpeg: %s\n' "$*" >&2; }
fail() { say "$*"; exit 1; }
retry() { say "$*"; exit 2; }

command -v ffmpeg >/dev/null 2>&1 || fail "no ffmpeg on this machine: what the app plays through MediaPlayer, SoundPool and MediaCodec stays silent"
# "ffmpeg version 8.0.1-3ubuntu2 Copyright ..." -> 8.0.1
VERSION=$(ffmpeg -hide_banner -version 2>/dev/null | sed -n '1s/^ffmpeg version n\{0,1\}\([0-9][0-9.]*\).*/\1/p')
[ -n "$VERSION" ] || fail "cannot tell which FFmpeg this is: $(ffmpeg -version 2>&1 | head -1)"
CACHE=${MOTU_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/motu}/ffmpeg/$VERSION
INCLUDE=$CACHE/include
STAMP=$INCLUDE/.motu-fetched

if [ "${1:-}" = --where ]; then [ -f "$STAMP" ] && { echo "$INCLUDE"; exit 0; }; exit 1; fi
if [ -f "$STAMP" ]; then echo "$INCLUDE"; exit 0; fi

say "fetching the headers of FFmpeg $VERSION (the release this machine runs) into $CACHE (once)"
mkdir -p "$CACHE"
TARBALL=$CACHE/ffmpeg-$VERSION.tar.xz
if [ ! -s "$TARBALL" ]; then
    curl -fsSL -o "$TARBALL.part" "https://ffmpeg.org/releases/ffmpeg-$VERSION.tar.xz" || retry "could not download ffmpeg-$VERSION.tar.xz from ffmpeg.org"
    mv "$TARBALL.part" "$TARBALL"
fi
rm -rf "$INCLUDE" "$CACHE/src"
mkdir -p "$CACHE/src" "$INCLUDE"
tar -xJf "$TARBALL" -C "$CACHE/src" --strip-components=1 || retry "could not unpack ffmpeg-$VERSION.tar.xz"
for lib in libavutil libavcodec libavformat libswresample; do
    mkdir -p "$INCLUDE/$lib"
    cp "$CACHE/src/$lib"/*.h "$INCLUDE/$lib/"
done
# The libraries to link: the sonames of this release, which the host's own are.
for lib in avformat avcodec swresample avutil; do
    major=$(sed -n "s/^#define LIB$(echo $lib | tr a-z A-Z)_VERSION_MAJOR *\([0-9]*\).*/\1/p" "$INCLUDE/lib$lib/version_major.h")
    [ -n "$major" ] || major=$(sed -n "s/^#define LIB$(echo $lib | tr a-z A-Z)_VERSION_MAJOR *\([0-9]*\).*/\1/p" "$INCLUDE/lib$lib/version.h")
    printf -- '-l:lib%s.so.%s\n' "$lib" "$major"
done > "$CACHE/link.txt"
# What FFmpeg's configure generates for an x86_64 or arm64 little-endian host.
cat > "$INCLUDE/libavutil/avconfig.h" <<'EOF'
#ifndef AVUTIL_AVCONFIG_H
#define AVUTIL_AVCONFIG_H
#define AV_HAVE_BIGENDIAN 0
#define AV_HAVE_FAST_UNALIGNED 1
#endif
EOF
rm -rf "$CACHE/src" "$TARBALL"
touch "$STAMP"
echo "$INCLUDE"
