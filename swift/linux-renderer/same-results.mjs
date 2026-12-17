#!/usr/bin/env node
// Two backends, the same results: the comparisons of two Linux recordings against the same oracle
// (compare.mjs --json) must print the same summary and give every frame the same verdict at every
// stage (text, roles, layout within 1.5 px, pixels within the tolerance). Pixels themselves may differ
// by a few levels (blending rounds differently): that is reported, not judged.
//
//   same-results.mjs <a/compare.json> <b/compare.json> [--labels a,b]
//
// Exit 0 the same · 1 not the same · 2 could not read them.
import fs from 'node:fs';

const args = process.argv.slice(2);
const at = args.indexOf('--labels');
const files = args.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
const labels = at >= 0 ? args[at + 1].split(',') : ['a', 'b'];
let A, B;
try {
  [A, B] = files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
} catch (e) {
  console.error(`same-results: ${e.message}`);
  process.exit(2);
}
if (!A?.frames || !B?.frames) {
  console.error('same-results: give two compare.mjs --json outputs');
  process.exit(2);
}

const tolerance = A.summary.pixelTolerancePct ?? 0.05;
const verdict = (f) => ({
  text: f.matched === f.texts,
  roles: f.roles === 0,
  layout: (f.maxBoundsPx ?? 0) <= 1.5 && Math.abs(f.dHeight ?? 0) <= 1.5 && Math.abs(f.dWidth ?? 0) <= 1.5,
  pixels: f.pixelsOutsideText != null && f.pixelsOutsideText <= tolerance,
});
const problems = [];
const summary = (s) => JSON.stringify(s);
if (summary(A.summary) !== summary(B.summary)) {
  problems.push(`summaries differ:\n  ${labels[0]} ${summary(A.summary)}\n  ${labels[1]} ${summary(B.summary)}`);
}
if (A.frames.length !== B.frames.length) problems.push(`${A.frames.length} frames against ${B.frames.length}`);
let moved = 0;
for (let i = 0; i < Math.min(A.frames.length, B.frames.length); i++) {
  const x = A.frames[i], y = B.frames[i];
  if (x.key !== y.key) { problems.push(`frame ${i}: ${x.target} against ${y.target}`); continue; }
  const vx = verdict(x), vy = verdict(y);
  for (const stage of Object.keys(vx)) {
    if (vx[stage] !== vy[stage]) problems.push(`${x.target}${x.screen ? ` in ${x.screen}` : ''}: ${stage} ${vx[stage] ? 'passes' : 'fails'} with ${labels[0]}, ${vy[stage] ? 'passes' : 'fails'} with ${labels[1]}`);
  }
  if (x.pixelsOutsideText !== y.pixelsOutsideText || x.pixels !== y.pixels) moved++;
}
console.log(`${A.frames.length} frames · summary ${problems.length && summary(A.summary) !== summary(B.summary) ? 'differs' : 'the same'} · ` +
  `${moved} frame(s) whose pixel shares moved without changing a verdict`);
if (problems.length) {
  for (const p of problems) console.log(`✗ ${p}`);
  console.log(`${labels[0]} and ${labels[1]} do not give the same results`);
  process.exit(1);
}
console.log(`${labels[0]} and ${labels[1]} give the same results`);
