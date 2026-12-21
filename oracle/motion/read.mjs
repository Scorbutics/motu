// Reads what the motion probes reported (run.mjs → <dir>/<probe>.txt) into curves:
//
//   node read.mjs <dir> [probe]      prints each phase's curves, normalised (0 at start, 1 at rest)
//
// A probe's lines (Motion.swift): `<phase> t: <seconds>…`, `<phase> <key>: <x,y,w,h,opacity>…` (a marker or
// the presented view; `-` when not on screen), `<phase> scroll: <offset,tracking,decelerating>…`,
// `<phase> anim <layer> <frame> <keyPath> <class> d=… …`, `drag <n> release t=… velocity vx,vy offset x,y`,
// `spring <name> …: <values>`.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Every phase of a probe's report: times, each key's samples, its animations; releases and springs. */
export function parse(text) {
  const phases = new Map();
  const phase = (name) => {
    if (!phases.has(name)) phases.set(name, { name, t: [], keys: {}, animations: [], release: null });
    return phases.get(name);
  };
  const springs = [];
  for (const line of text.split('\n')) {
    let m;
    if ((m = /^spring (\S+) (.*?): (.*)$/.exec(line))) {
      springs.push({ name: m[1], about: m[2], values: m[3].split(' ').map(Number) });
    } else if ((m = /^(drag \d+) release t=(\S+) velocity (\S+),(\S+) offset (\S+),(\S+)$/.exec(line))) {
      phase(m[1]).release = { t: +m[2], vx: +m[3], vy: +m[4], x: +m[5], y: +m[6] };
    } else if ((m = /^(.+?) anim (.*)$/.exec(line))) {
      phase(m[1]).animations.push(m[2]);
    } else if ((m = /^(.+?) animations \d+$/.exec(line))) {
      phase(m[1]);
    } else if ((m = /^(.+?) t: (.*)$/.exec(line))) {
      phase(m[1]).t = m[2].split(' ').map(Number);
    } else if ((m = /^(.+?) (presented \S+|scroll|[\w.\-]+): (.*)$/.exec(line))) {
      phase(m[1]).keys[m[2]] = m[3].split(' ').map((s) => (s === '-' ? null : s.split(',').map(Number)));
    }
  }
  return { phases: [...phases.values()], springs };
}

/** A series' progress from its first value to its last (0 → 1), or null when it does not move. */
export function progress(values) {
  const known = values.filter((v) => v != null);
  if (known.length < 2) return null;
  const a = known[0], b = known.at(-1);
  if (Math.abs(b - a) < 1e-6) return null;
  return values.map((v) => (v == null ? null : (v - a) / (b - a)));
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const [dir, only] = process.argv.slice(2);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.txt') && (!only || f.startsWith(only)))) {
    const { phases, springs } = parse(readFileSync(join(dir, file), 'utf8'));
    console.log(`== ${file}`);
    for (const s of springs) console.log(`spring ${s.name} ${s.about}`);
    for (const p of phases) {
      console.log(`-- ${p.name}: ${p.t.length} frames over ${(p.t.at(-1) ?? 0).toFixed(3)} s${p.release ? `; released at ${p.release.t} s, ${p.release.vy} pt/s` : ''}`);
      for (const [key, samples] of Object.entries(p.keys)) {
        const axes = key === 'scroll' ? [['y', 0]] : [['x', 0], ['y', 1], ['opacity', 4], ['width', 2]];
        for (const [axis, i] of axes) {
          const series = samples.map((s) => (s ? s[i] : null));
          const pr = progress(series);
          if (!pr) continue;
          const known = series.filter((v) => v != null);
          console.log(`   ${key}.${axis} ${known[0]} → ${known.at(-1)}: ` + pr.map((v, k) => (v == null ? '-' : `${p.t[k]?.toFixed(3)}:${v.toFixed(3)}`)).join(' '));
        }
      }
      for (const a of p.animations) console.log(`   anim ${a}`);
    }
  }
}
