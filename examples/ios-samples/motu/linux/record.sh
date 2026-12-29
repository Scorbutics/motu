#!/usr/bin/env bash
# Record the Linux engine's lagoon and score it against the oracle's: the loop step 3 improves the
# engine in. Starts the Linux renderer (run-renderer.sh) recording, opens every declared state once
# (ios/crawl.mjs), stops it, then compares the recording with the oracle's (compare.mjs).
#
#   record.sh <out-dir> [oracle.jsonl]
#
# Writes <out-dir>/linux-recording.jsonl, renderer.log, live.html and, given an oracle recording,
# compare.json and diffs/ (per frame: oracle | Linux | where they differ). MOTU_RENDERER_PORT picks
# the port (default 8787). The rest is run-renderer.sh's.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../../.." && pwd)"
out="$(mkdir -p "$1" && cd "$1" && pwd)"
oracle="${2:-}"
port="${MOTU_RENDERER_PORT:-8787}"
cli="$repo/packages/cli/src/cli.mjs"
cd "$here/.."

export MOTU_RECORD="$out/linux-recording.jsonl" MOTU_RENDERER_PORT="$port"
# MOTU_ONLY (the local loop's --only): only the frames it matches are recorded again, after the last
# recording's, so each matched frame's new answer replaces its old one (the last answer for a frame wins).
previous=""
if [ -n "${MOTU_ONLY:-}" ] && [ -s "$MOTU_RECORD" ]; then previous="$out/previous-recording.jsonl"; mv "$MOTU_RECORD" "$previous"; fi
: > "$MOTU_RECORD"
"$here/run-renderer.sh" > "$out/renderer.log" 2>&1 &
renderer=$!
trap 'kill $renderer 2>/dev/null || true; pkill -P $renderer 2>/dev/null || true' EXIT
# Stopped (the loop interrupted): exit, so the renderer is stopped too and does not keep its port.
trap 'exit 143' TERM INT
for _ in $(seq 1 360); do
  grep -q MOTU_RENDERER_READY "$out/renderer.log" && break
  kill -0 $renderer 2>/dev/null || { tail -40 "$out/renderer.log"; echo "the Linux renderer exited before it was ready" >&2; exit 2; }
  sleep 5
done
grep MOTU_RENDERER_READY "$out/renderer.log" || { echo "the Linux renderer was not ready in 30 min" >&2; exit 2; }

node "$cli" lagoon publish --live --out "$out/live.html" > /dev/null
status=0
# The islands this host leaves out by design (excluded.json): their states are scored (stage 1 fails),
# not counted as the crawl's failures.
leftout=()
[ -f "$here/excluded.json" ] && leftout=(MOTU_CRAWL_LEFT_OUT="$here/excluded.json")
env "${leftout[@]}" MOTU_RENDERER_URL="ws://127.0.0.1:$port" node "$here/../ios/crawl.mjs" "$out/live.html" || status=$?
# Every generated API case, straight over the protocol (oracle/coverage/record-cases.mjs). A case that
# stops the renderer leaves it and those after it unrecorded: they fail every stage, as they should.
if [ -f "$here/../../ApiCases/cases.json" ]; then
  node "$repo/oracle/coverage/record-cases.mjs" "$port" || echo "record-cases: the renderer stopped (exit $?): the cases after it are not recorded" >&2
fi

# The renderer records an answer after sending it: wait until the recording stops growing, so the
# last answer is in it before it is scored.
last=-1
for _ in $(seq 1 20); do
  size=$(wc -c < "$MOTU_RECORD")
  [ "$size" = "$last" ] && break
  last=$size
  sleep 1
done

if [ -n "$previous" ]; then cat "$previous" "$MOTU_RECORD" > "$MOTU_RECORD.merged" && mv "$MOTU_RECORD.merged" "$MOTU_RECORD" && rm -f "$previous"; fi

if [ -n "$oracle" ]; then
  # MOTU_COMPARE_CACHE_DIR (the local loop's): each frame's score kept there, so a frame neither side
  # changed is not scored again (compare.mjs --cache).
  cache=()
  [ -n "${MOTU_COMPARE_CACHE_DIR:-}" ] && cache=(--cache "$MOTU_COMPARE_CACHE_DIR/$(basename "$(cd "$here/../.." && pwd)").json")
  node "$repo/swift/linux-renderer/compare.mjs" "$oracle" "$MOTU_RECORD" "${cache[@]}"
  node "$repo/swift/linux-renderer/compare.mjs" "$oracle" "$MOTU_RECORD" --json --diffs "$out/diffs" "${cache[@]}" > "$out/compare.json"
  # Where the display lists part (SwiftUI's printed tree beside OpenSwiftUI's), when both printed one:
  # a diagnosis, never a verdict.
  node "$repo/swift/linux-renderer/tree-compare.mjs" "$oracle" "$MOTU_RECORD" > "$out/tree-compare.txt" 2>&1 || true
  node "$repo/swift/linux-renderer/tree-compare.mjs" "$oracle" "$MOTU_RECORD" --json > "$out/tree-compare.json" 2>/dev/null || true
fi
exit $status
