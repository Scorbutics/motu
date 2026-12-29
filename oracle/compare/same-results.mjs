#!/usr/bin/env node
// Two backends judged against the oracle: two Linux recordings of the same states, scored against the
// same oracle (compare.mjs --json). The second must do no worse than the first: no frame that passes a
// stage with the first (text, roles, layout within 1.5 px, pixels within the tolerance) fails it with
// the second, and no summary count gets worse. Where they differ otherwise (a frame's pixel share, a
// picture's bytes) it is reported, not judged. With --exact, the two must give exactly the same
// comparison (the summary and every number of every frame) and, given the recordings, the same pictures.
//
//   same-results.mjs <a/compare.json> <b/compare.json> [--recordings a.jsonl,b.jsonl] [--labels a,b] [--exact]
//
// Exit 0 holds · 1 does not · 2 could not read them.
import fs from 'node:fs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const valued = new Set(['--labels', '--recordings'].map((n) => args.indexOf(n) + 1).filter((i) => i > 0));
const files = args.filter((a, i) => !a.startsWith('--') && !valued.has(i));
const labels = option('--labels')?.split(',') ?? ['a', 'b'];
const exact = args.includes('--exact');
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

const show = (v) => JSON.stringify(v);
const tolerance = A.summary.pixelTolerancePct ?? 0.05;
const verdict = (f) => ({
  text: f.matched === f.texts,
  roles: f.roles === 0,
  layout: (f.maxBoundsPx ?? 0) <= 1.5 && Math.abs(f.dHeight ?? 0) <= 1.5 && Math.abs(f.dWidth ?? 0) <= 1.5,
  pixels: f.pixelsOutsideText != null && f.pixelsOutsideText <= tolerance,
});
const problems = [];
const notes = [];

if (A.frames.length !== B.frames.length) problems.push(`${A.frames.length} frames against ${B.frames.length}`);
if (exact) {
  if (show(A.summary) !== show(B.summary)) problems.push(`summaries differ:\n  ${labels[0]} ${show(A.summary)}\n  ${labels[1]} ${show(B.summary)}`);
} else {
  // Counts where more is better, and where less is.
  const better = ['framesPixelPerfect', 'textAgreement'], worse = ['roleMismatches', 'oracleOnly', 'linuxOnly'];
  for (const k of better) if ((B.summary[k] ?? 0) < (A.summary[k] ?? 0)) problems.push(`${k}: ${A.summary[k]} with ${labels[0]}, ${B.summary[k]} with ${labels[1]}`);
  for (const k of worse) if ((B.summary[k] ?? 0) > (A.summary[k] ?? 0)) problems.push(`${k}: ${A.summary[k]} with ${labels[0]}, ${B.summary[k]} with ${labels[1]}`);
}

let moved = 0;
for (let i = 0; i < Math.min(A.frames.length, B.frames.length); i++) {
  const x = A.frames[i], y = B.frames[i];
  // The key, not the target alone: one target (a generated API case) can stand for many frames.
  const name = `${x.key}${x.screen ? ` in ${x.screen}` : ''}`;
  if (x.key !== y.key) { problems.push(`frame ${i}: ${x.target} against ${y.target}`); continue; }
  const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => k !== 'diff');
  const differ = keys.filter((k) => show(x[k]) !== show(y[k]));
  if (exact) {
    if (differ.length) problems.push(`${name}: ${differ.map((k) => `${k} ${show(x[k])} / ${show(y[k])}`).join(' · ')}`);
    continue;
  }
  const vx = verdict(x), vy = verdict(y);
  for (const stage of Object.keys(vx)) {
    if (vx[stage] && !vy[stage]) problems.push(`${name}: ${stage} passes with ${labels[0]}, fails with ${labels[1]}`);
    if (!vx[stage] && vy[stage]) notes.push(`${name}: ${stage} fails with ${labels[0]}, passes with ${labels[1]}`);
  }
  if (differ.length) moved++;
}

let pictures = '';
const recordings = option('--recordings')?.split(',');
if (recordings) {
  const hashes = (f) => read(f).trim().split('\n').flatMap((l) => (JSON.parse(l).replies ?? []).filter((r) => r.pngSha256).map((r) => r.pngSha256));
  let ha, hb;
  try { [ha, hb] = recordings.map(hashes); } catch (e) { console.error(`same-results: ${e.message}`); process.exit(2); }
  const same = ha.filter((h, i) => h === hb[i]).length;
  pictures = ` · pictures ${same}/${Math.max(ha.length, hb.length)} byte-identical`;
  if (exact && (same !== ha.length || ha.length !== hb.length)) problems.push(`${Math.max(ha.length, hb.length) - same} picture(s) differ`);
}

const pp = (s) => `${s.framesPixelPerfect}/${s.framesWithPixels} pixel-perfect`;
console.log(`${A.frames.length} frames · ${labels[0]} ${pp(A.summary)}, ${labels[1]} ${pp(B.summary)}${pictures}` +
  (exact ? '' : ` · ${moved} frame(s) whose numbers moved without a verdict getting worse`));
for (const n of notes) console.log(`+ ${n}`);
if (problems.length) {
  for (const p of problems) console.log(`✗ ${p}`);
  console.log(exact ? `${labels[0]} and ${labels[1]} do not give the same results` : `${labels[1]} scores worse than ${labels[0]} against the oracle`);
  process.exit(1);
}
console.log(exact ? `${labels[0]} and ${labels[1]} give exactly the same results` : `${labels[1]} scores no worse than ${labels[0]} against the oracle`);
