// What compare.mjs and tree-compare.mjs read from a renderer recording (MOTU_RECORD): its settled
// frames, keyed by WHAT they show, so the oracle's and the Linux engine's can be paired.
import { readFileSync } from 'node:fs';

/** Canonical JSON: keys sorted, so two equal seeds have one text. */
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
  : JSON.stringify(v));

/** The settled frames of a recording, by what they show. The last answer for a key wins. */
export function frames(path) {
  const slots = new Map(); // conn/slot → {target, seed, screen}
  const out = new Map();
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const clean = line.replace(/\0/g, '').trim();
    if (!clean) continue;
    let r;
    try { r = JSON.parse(clean); } catch { continue; }
    const q = r.request ?? {};
    const id = `${r.conn}/${q.slot}`;
    if (q.type === 'mount') {
      slots.set(id, { target: q.target, seed: { ...(q.seed ?? {}) }, screen: q.screen ? `${q.screen.root}#${q.screen.param}` : '' });
    } else if (q.type === 'keys' && slots.has(id)) {
      Object.assign(slots.get(id).seed, q.values ?? {});
    } else {
      continue;
    }
    const slot = slots.get(id);
    const settled = (r.replies ?? []).find((m) => m.type === 'settled');
    if (!slot || !settled) continue;
    const key = `${slot.target} ${slot.screen ? `in ${slot.screen} ` : ''}${canon(slot.seed)}`;
    out.set(key, { target: slot.target, screen: slot.screen, reply: settled });
  }
  return out;
}

