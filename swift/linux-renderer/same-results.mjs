#!/usr/bin/env node
// Two backends, the same results: two Linux recordings of the same states, scored against the same
// oracle (compare.mjs --json), must give exactly the same comparison (the summary and every number of
// every frame) and, given the recordings, the same pictures byte for byte.
//
//   same-results.mjs <a/compare.json> <b/compare.json> [--recordings a.jsonl,b.jsonl] [--labels a,b]
//
// Exit 0 the same · 1 not the same · 2 could not read them.
import fs from 'node:fs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const valued = new Set(['--labels', '--recordings'].map((n) => args.indexOf(n) + 1).filter((i) => i > 0));
const files = args.filter((a, i) => !a.startsWith('--') && !valued.has(i));
const labels = option('--labels')?.split(',') ?? ['a', 'b'];
const read = (f) => fs.readFileSync(f, 'utf8');
let A, B;
try {
  [A, B] = files.map((f) => JSON.parse(read(f)));
} catch (e) {
  console.error(`same-results: ${e.message}`);
  process.exit(2);
}
if (!A?.frames || !B?.frames) {
  console.error('same-results: give two compare.mjs --json outputs');
  process.exit(2);
}

const problems = [];
const show = (v) => JSON.stringify(v);
if (show(A.summary) !== show(B.summary)) {
  problems.push(`summaries differ:\n  ${labels[0]} ${show(A.summary)}\n  ${labels[1]} ${show(B.summary)}`);
}
if (A.frames.length !== B.frames.length) problems.push(`${A.frames.length} frames against ${B.frames.length}`);
// Every number of every frame (not the paths of the diff pictures, which name their folder).
for (let i = 0; i < Math.min(A.frames.length, B.frames.length); i++) {
  const x = A.frames[i], y = B.frames[i];
  const keys = new Set([...Object.keys(x), ...Object.keys(y)].filter((k) => k !== 'diff'));
  const differ = [...keys].filter((k) => show(x[k]) !== show(y[k]));
  if (differ.length) problems.push(`${x.target}${x.screen ? ` in ${x.screen}` : ''}: ${differ.map((k) => `${k} ${show(x[k])} / ${show(y[k])}`).join(' · ')}`);
}

let pictures = '';
const recordings = option('--recordings')?.split(',');
if (recordings) {
  const hashes = (f) => read(f).trim().split('\n').flatMap((l) => (JSON.parse(l).replies ?? []).filter((r) => r.pngSha256).map((r) => r.pngSha256));
  let ha, hb;
  try { [ha, hb] = recordings.map(hashes); } catch (e) { console.error(`same-results: ${e.message}`); process.exit(2); }
  const same = ha.filter((h, i) => h === hb[i]).length;
  pictures = ` · pictures ${same}/${Math.max(ha.length, hb.length)} byte-identical`;
  if (same !== ha.length || ha.length !== hb.length) problems.push(`${Math.max(ha.length, hb.length) - same} picture(s) differ`);
}

console.log(`${A.frames.length} frames${pictures}`);
if (problems.length) {
  for (const p of problems) console.log(`✗ ${p}`);
  console.log(`${labels[0]} and ${labels[1]} do not give the same results`);
  process.exit(1);
}
console.log(`${labels[0]} and ${labels[1]} give exactly the same results`);
