#!/bin/bash
# Usage weights: clones each app of apps.txt (shallow, into $1, outside the repository), counts the
# SwiftUI symbols it uses against inventory.json, writes weights.json (the counts, and each app's
# commit). Usage: mine.sh <scratch-dir> <signatures.json>
# The signatures (`swiftui-coverage signatures`, from a capture's sdk-interfaces; never committed) type
# implicit members and modifier bases: `.none` is credited to the type its context expects, or to none.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="${1:?scratch directory}"
signatures="$(cd "$(dirname "${2:?signatures.json}")" && pwd)/$(basename "$2")"
mkdir -p "$work"
tool="$(swift build -c release --package-path "$here/../../swift/linux-renderer/stubs/tool" --show-bin-path)/swiftui-coverage"
repos=()
while read -r repo; do
  [[ -z "$repo" || "$repo" == \#* ]] && continue
  dir="$work/${repo//\//__}"
  [ -d "$dir/.git" ] || git clone -q --depth 1 "https://github.com/$repo.git" "$dir" >&2 || { echo "skip $repo" >&2; continue; }
  repos+=("$repo=$(git -C "$dir" rev-parse HEAD)=$dir")
done < "$here/apps.txt"
node - "$here" "$tool" "$signatures" "${repos[@]}" <<'JS'
const { execFileSync } = require('node:child_process');
const { writeFileSync } = require('node:fs');
const [here, tool, signatures, ...repos] = process.argv.slice(2);
const counts = {}, apps = [];
for (const spec of repos) {
  const [name, sha, dir] = spec.split('=');
  const out = JSON.parse(execFileSync(tool, ['usage', '--inventory', `${here}/inventory.json`, '--signatures', signatures, dir], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }));
  const uses = Object.values(out).reduce((a, b) => a + b, 0);
  apps.push({ repo: name, commit: sha, symbols: Object.keys(out).length, uses });
  for (const [id, n] of Object.entries(out)) counts[id] = (counts[id] ?? 0) + n;
}
writeFileSync(`${here}/weights.json`, JSON.stringify({ apps, counts: Object.fromEntries(Object.entries(counts).sort()) }, null, 1) + '\n');
console.error(`${apps.length} apps, ${Object.keys(counts).length} symbols used, ${Object.values(counts).reduce((a, b) => a + b, 0)} uses`);
JS
