#!/usr/bin/env bash
# The LOCAL improvement loop (GOAL.md's loop, without waiting on CI): the Linux engine recorded on this
# machine, scored against the oracle capture oracle/bundle.json names (fetched once), the dashboard
# printed, and the score compared with the last one kept.
#
#   oracle/local.sh            record both examples, score, compare with the baseline
#   oracle/local.sh --keep     … and make this score the baseline (a fix that was kept)
#   oracle/local.sh --score    score the last recordings again, without recording
#   oracle/local.sh --oracle <run>   against another capture than the bundle's (a preview: not kept)
#   oracle/local.sh --only <regex>   record again only the cases and states it matches (any case), over
#                              the last full recording: a fix's quick look (a preview: not kept)
#
# Each frame's score is kept between runs (compare.mjs --cache): only frames whose answer changed are
# scored again. Both examples record at once.
#
# A fix is kept only if the stage-3 pass count rises, no case that passed a stage now fails it, and the
# held-out cases do not lose a stage: the comparison lists each, and exits 1 when something regressed.
# Writes oracle/coverage/.runs/local/ (recordings, dashboard.json); the baseline is
# oracle/coverage/.runs/local-baseline.json.
#
# Environment: the engine's, as run-renderer.sh takes it (MOTU_OPENSWIFTUI, MOTU_SKIA, OPENSWIFTUI_FONT,
# a Swift 6.3 on PATH). MOTU_LOCAL_PORT: the first of two ports the renderers listen on (default 18941;
# 8787 is the default every renderer takes, so it is left to whoever runs one by hand).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/.." && pwd)"
runs="$here/coverage/.runs"
out="$runs/local"
port="${MOTU_LOCAL_PORT:-18941}"
keep=""; score_only=""; capture=""
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) keep=1 ;;
    --score) score_only=1 ;;
    --oracle) capture="$2"; shift ;;
    --only) export MOTU_ONLY="$2"; shift ;;
    *) echo "usage: oracle/local.sh [--keep] [--score] [--oracle <run>] [--only <regex>]" >&2; exit 2 ;;
  esac
  shift
done
if [ -n "$capture" ] && [ -n "$keep" ]; then echo "local: a score against another capture than the bundle's is not kept" >&2; exit 2; fi
if [ -n "${MOTU_ONLY:-}" ] && [ -n "$keep" ]; then echo "local: a partial recording (--only) is not kept: run the whole loop" >&2; exit 2; fi
if [ -n "${MOTU_ONLY:-}" ] && [ ! -s "$out/ios-engine-ios-samples/linux-recording.jsonl" ]; then echo "local: --only records over the last full recording: run the whole loop once first" >&2; exit 2; fi
[ -n "$capture" ] || capture="$(node -e 'console.log(require(process.argv[1]).run)' "$here/bundle.json")"
oracle="$(node "$here/coverage/fetch-oracle.mjs" "$capture")"

# Each frame's score is kept (compare.mjs --cache): a frame neither side changed is not scored again.
export MOTU_COMPARE_CACHE_DIR="$runs/compare-cache"
mkdir -p "$MOTU_COMPARE_CACHE_DIR"

# The examples (examples.json) this capture has: one it predates is not recorded against it.
examples=()
for example in $(node -e 'console.log(Object.keys(require(process.argv[1]).examples).join(" "))' "$here/examples.json"); do
  if [ -s "$oracle/ios-oracle-$example/ios-lab-recording.jsonl" ]; then examples+=("$example"); else echo "local: capture $capture predates $example: not recorded" >&2; fi
done

if [ -z "$score_only" ]; then
  mkdir -p "$out"
  # Both examples at once, each on its own renderer and port.
  pids=() n=0
  trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT
  for example in "${examples[@]}"; do
    echo "local: recording $example on Linux against capture $capture" >&2
    MOTU_RENDERER_PORT=$((port + n)) "$repo/examples/$example/motu/linux/record.sh" "$out/ios-engine-$example" \
      "$oracle/ios-oracle-$example/ios-lab-recording.jsonl" > "$out/$example.log" 2>&1 &
    pids+=($!)
    n=$((n + 1))
  done
  n=0
  for example in "${examples[@]}"; do
    # 1: it recorded, but some state never settled on Linux (crawl.mjs): those frames are the
    # oracle's only and fail every stage, as they should. Anything else: it could not run.
    rc=0; wait "${pids[$n]}" || rc=$?
    if [ "$rc" = 1 ] && [ -s "$out/ios-engine-$example/linux-recording.jsonl" ]; then
      echo "local: $example: $(grep -c '^✗' "$out/$example.log") state(s) never settled on Linux: scored as failing" >&2
    elif [ "$rc" != 0 ]; then tail -20 "$out/$example.log"; echo "local: recording $example could not run" >&2; exit 2; fi
    tail -1 "$out/$example.log" >&2
    n=$((n + 1))
  done
  # The other devices the capture has (devices.json: the iPad), ios-samples drawn for each
  # (MOTU_DEVICE), one after the other: they build in ios-samples' own folder. Scored by device.mjs.
  for device in $(node -e 'console.log(Object.keys(require(process.argv[1]).devices).join(" "))' "$here/devices.json"); do
    [ -s "$oracle/ios-oracle-ios-samples-$device/ios-lab-recording.jsonl" ] || continue
    node -e 'process.exit(require(process.argv[1]).devices[process.argv[2]].width ? 0 : 1)' "$here/devices.json" "$device" \
      || { echo "local: $device is not measured yet (devices.json, from its capture's display and environment): not recorded" >&2; continue; }
    echo "local: recording ios-samples on Linux for $device against capture $capture" >&2
    MOTU_DEVICE="$device" MOTU_ENVIRONMENTS=0 MOTU_RENDERER_PORT="$port" "$repo/examples/ios-samples/motu/linux/record.sh" "$out/ios-engine-ios-samples-$device" \
      > "$out/ios-samples-$device.log" 2>&1 || { rc=$?; [ "$rc" = 1 ] && [ -s "$out/ios-engine-ios-samples-$device/linux-recording.jsonl" ] \
        || { tail -20 "$out/ios-samples-$device.log"; echo "local: recording ios-samples for $device could not run" >&2; exit 2; }; }
  done
fi

node "$here/coverage/dashboard.mjs" --local "$out" --oracle "$capture"
node "$here/coverage/dashboard.mjs" --local "$out" --oracle "$capture" --json > "$out/dashboard.json"
# The agreement corpus (oracle/agreement): does Linux show an edit as iOS does? Totals only, held out;
# a capture that predates the corpus has none (exit 2), and says so.
for device in $(node -e 'console.log(Object.keys(require(process.argv[1]).devices).join(" "))' "$here/devices.json"); do
  [ -s "$out/ios-engine-ios-samples-$device/linux-recording.jsonl" ] && [ -s "$oracle/ios-oracle-ios-samples-$device/ios-lab-recording.jsonl" ] \
    && node "$here/coverage/device.mjs" "$device" --local "$out" --oracle "$capture"
done
node "$here/agreement/score.mjs" --local "$out" --oracle "$capture" || echo "local: no agreement score (the capture predates the corpus?)" >&2

status=0
if [ -f "$runs/local-baseline.json" ]; then
  # The capture the baseline was scored against, when it is another: a case whose oracle answer
  # changed between the two (a probe given a row, a case written anew) is a new case, judged afresh.
  then_run="$(node -e 'console.log(String(require(process.argv[1]).oracle).match(/(\d+)$/)?.[1] ?? "")' "$runs/local-baseline.json")"
  then_oracle=""
  if [ -n "$then_run" ] && [ "$then_run" != "$capture" ]; then then_oracle="$(node "$here/coverage/fetch-oracle.mjs" "$then_run")"; fi
  node --input-type=module - "$runs/local-baseline.json" "$out/dashboard.json" "$then_oracle" "$oracle" "$repo" <<'JS' || status=$?
import { readFileSync, existsSync } from 'node:fs';
const [beforePath, afterPath, thenOracle, nowOracle, repo] = process.argv.slice(2);
const [before, after] = [beforePath, afterPath].map((f) => JSON.parse(readFileSync(f, 'utf8')));
const names = ['renders', 'structure', 'layout', 'pixels'];
const was = new Map(before.cases.map((c) => [c.key, c]));
// What the score reads of an oracle answer (compare.mjs): two alike are the same case.
const { frames } = await import(`${repo}/swift/linux-renderer/recording.mjs`);
const stable = (r) => JSON.stringify([r.png, r.semantics, r.inspect, r.at, r.width, r.height, r.density]);
const changed = new Set();
if (thenOracle) {
  for (const example of Object.keys(JSON.parse(readFileSync(`${repo}/oracle/examples.json`, 'utf8')).examples)) {
    const file = (dir) => `${dir}/ios-oracle-${example}/ios-lab-recording.jsonl`;
    if (!existsSync(file(thenOracle)) || !existsSync(file(nowOracle))) continue;
    const [a, b] = [frames(file(thenOracle)), frames(file(nowOracle))];
    for (const [key, f] of b) if (a.has(key) && stable(a.get(key).reply) !== stable(f.reply)) changed.add(`${example} ${key}`);
  }
}
const lost = [], gained = [], anew = [];
for (const c of after.cases) {
  const b = was.get(c.key);
  if (!b) continue;
  if (changed.has(c.key)) { anew.push(`${c.key}: ${c.stages.filter(Boolean).length ? names[c.stages.lastIndexOf(true)] : 'nothing'} passed`); continue; }
  for (let k = 0; k < 4; k++) {
    if (b.stages[k] && !c.stages[k]) lost.push(`${c.heldOut ? '[held out] ' : ''}${c.key}: no longer passes ${names[k]}`);
    if (!b.stages[k] && c.stages[k] && k === 2) gained.push(c.key);
  }
}
const s3 = (d) => d.cases.filter((c) => !c.environment && c.stages[2]).length;
console.log(`\nagainst the baseline: stage 3 ${s3(before)} → ${s3(after)} · usage-weighted ${before.usageWeighted.pct}% → ${after.usageWeighted.pct}%`);
for (const g of gained.slice(0, 40)) console.log(`  + ${g}`);
if (gained.length > 40) console.log(`  + … ${gained.length - 40} more`);
for (const l of lost) console.log(`  ✗ ${l}`);
if (anew.length) console.log(`  oracle answer changed since the baseline's capture (judged anew, not compared):`);
for (const a of anew) console.log(`    ~ ${a}`);
process.exit(lost.length ? 1 : 0);
JS
fi
if [ -n "$keep" ]; then
  [ "$status" = 0 ] || { echo "local: not kept: something regressed" >&2; exit 1; }
  cp "$out/dashboard.json" "$runs/local-baseline.json"
  echo "local: this score is the baseline now" >&2
fi
exit "$status"
