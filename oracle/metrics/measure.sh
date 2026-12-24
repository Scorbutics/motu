#!/usr/bin/env bash
# How large iOS says its text and symbols are, asked in the pinned Simulator with public calls (Measure.swift).
#
#   measure.sh <simulator name> <out dir>     Exit: 0 all measured · 1 a part was not
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; device="$1"; mkdir -p "$2"; out="$(cd "$2" && pwd)"
cut -d' ' -f1 "$here/../../examples/ios-samples/symbols/stand-ins.txt" | grep -v '^#' | grep . > "$out/names.base"
# Each symbol as itself and filled, and the ones measure.mjs measured.
{ cat "$out/names.base"; sed 's/$/.fill/' "$out/names.base"
  node -p 'Object.keys(require(process.argv[1]).symbols).join("\n")' "$here/../../examples/ios-samples/symbols/symbols.json"; } | sort -u > "$out/names.txt"
rm "$out/names.base"
xcrun simctl bootstatus "$device" -b > /dev/null || exit 1
arch="$(uname -m)"
xcrun -sdk iphonesimulator swiftc -O -target "$arch-apple-ios17.0-simulator" "$here/Measure.swift" -o "$out/Measure" 2> "$out/build.log" \
  || { cat "$out/build.log"; exit 1; }
status=0
run() { xcrun simctl spawn "$device" "$out/Measure" "$@" 2> "$out/$1.log" || { echo "::error::$1 was not measured"; tail -20 "$out/$1.log"; status=1; }; }
run text "$out/text.json"
run symbols "$out/names.txt" "$out/symbols.json"
run sheet "$out/names.txt" "$out"
run swiftui "$out/names.txt" "$out/swiftui.json"
rm -f "$out/Measure"; ls -la "$out"
exit $status
