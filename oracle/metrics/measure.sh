#!/usr/bin/env bash
# How large iOS says its text and symbols are, asked in the pinned Simulator with public calls (Measure.swift).
#
#   measure.sh <simulator name> <out dir>     Exit: 0 all measured · 1 a part was not
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; device="$1"; mkdir -p "$2"; out="$(cd "$2" && pwd)"
symbols="$here/../../examples/ios-samples/symbols"
# The symbols that have a stand-in, and names that may be symbols (more-symbols.txt): iOS says which are.
{ cut -d' ' -f1 "$symbols/stand-ins.txt" | grep -v '^#' | grep .; cat "$here/more-symbols.txt"; } | sort -u > "$out/names.txt"
xcrun simctl bootstatus "$device" -b > /dev/null || exit 1
arch="$(uname -m)"
xcrun -sdk iphonesimulator swiftc -O -target "$arch-apple-ios17.0-simulator" "$here/Measure.swift" -o "$out/Measure" 2> "$out/build.log" \
  || { cat "$out/build.log"; exit 1; }
status=0
run() { xcrun simctl spawn "$device" "$out/Measure" "$@" 2> "$out/$1.log" || { echo "::error::$1 was not measured"; tail -20 "$out/$1.log"; status=1; }; }
run text "$out/text.json"
run symbols "$out/names.txt" "$out/symbols.json"
run large "$out/names.txt" "$out/large.json"
run sheet "$out/names.txt" "$out"
run swiftui "$out/names.txt" "$out/swiftui.json"
rm -f "$out/Measure"; ls -la "$out"
exit $status
