// What compare.mjs and tree-compare.mjs read from a renderer recording (MOTU_RECORD): its settled
// frames, keyed by WHAT they show, so the oracle's and the Linux engine's can be paired.
import { readFileSync } from 'node:fs';

/** Canonical JSON: keys sorted, so two equal seeds have one text. */
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
  : JSON.stringify(v));

/** The settled frames of a recording, by what they show. The last answer for a key wins.
 *
 * A screen is seeded island by island, each request answered with the whole screen; which island
 * gets its seed first is not something either renderer decides, so the frames in between are not
 * compared. A screen's state is the one it settles in once a run of mounts and seeds is over (at a
 * tap, a new display, or the end): one entry per island of the screen, the last answer of the run
 * with that island's own place, keyed by the island's seed, its siblings' seeds and the taps sent
 * so far (captures 50366031579, 50403137419 and 50418123278 agree on every such state; keyed by
 * the island's seed alone, the frame kept was whichever intermediate one came last). */
export function frames(path) {
  const conns = new Map(); // conn → { slots: slot → {target, seed, screen, root}, taps, pending }
  const out = new Map();
  const keyOf = (target, screen, seed, rest) => `${target} ${screen ? `in ${screen} ` : ''}${canon(seed)}${rest ? ` with ${rest}` : ''}`;
  /** The screen state a connection's run of mounts and seeds settled in, one entry per island. */
  const flush = (conn) => {
    const reply = conn.pending;
    conn.pending = null;
    if (!reply) return;
    const islands = [...conn.slots].filter(([, s]) => s.root);
    for (const [id, slot] of islands) {
      const siblings = islands.filter(([other, s]) => other !== id && s.root === slot.root)
        .map(([, s]) => `${s.target}=${canon(s.seed)}`).sort();
      const rest = siblings.length || conn.taps.length ? canon({ siblings, taps: conn.taps }) : '';
      // The picture and the places are the screen's, from the run's last answer; the semantics
      // are read for the island asked, so each island keeps those of its own last answer.
      const at = reply.places?.[id] ?? reply.at;
      const semantics = conn.own.get(id)?.semantics ?? reply.semantics;
      out.set(keyOf(slot.target, slot.screen, slot.seed, rest), { target: slot.target, screen: slot.screen, reply: { ...reply, at, semantics } });
    }
  };
  const flushed = (conn) => { flush(conn); conn.own.clear(); };
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const clean = line.replace(/\0/g, '').trim();
    if (!clean) continue;
    let r;
    try { r = JSON.parse(clean); } catch { continue; }
    const q = r.request ?? {};
    if (!conns.has(r.conn)) conns.set(r.conn, { slots: new Map(), taps: [], pending: null, own: new Map() });
    const conn = conns.get(r.conn);
    const id = String(q.slot);
    if (q.type === 'display') {
      flushed(conn);
      if (q.reset) { conn.slots.clear(); conn.taps = []; }
      continue;
    }
    if (q.type === 'mount') {
      conn.slots.set(id, {
        target: q.target,
        seed: { ...(q.seed ?? {}) },
        screen: q.screen ? `${q.screen.root}#${q.screen.param}` : '',
        root: q.screen?.root ?? '',
        taps: [],
      });
    } else if (q.type === 'keys' && conn.slots.has(id)) {
      Object.assign(conn.slots.get(id).seed, q.values ?? {});
    } else {
      // A tap is behaviour: the state it leads to is a frame of its own, keyed by the taps so far (in
      // a screen, every island's; alone, the island's own), whatever is asked next.
      const tapped = conn.slots.get(id);
      const answer = (r.replies ?? []).find((m) => m.type === 'settled');
      if (q.type === 'input' && tapped?.root) {
        flushed(conn);
        conn.taps.push(`${tapped.target}:${q.action}:${q.node ?? q.text}`);
        if (answer) { conn.pending = answer; conn.own.set(id, answer); }
      } else if (q.type === 'input' && tapped) {
        tapped.taps.push(`${q.action}:${q.node ?? q.text}`);
        if (answer) out.set(keyOf(tapped.target, tapped.screen, tapped.seed, canon({ taps: tapped.taps })), { target: tapped.target, screen: tapped.screen, reply: answer });
      }
      continue;
    }
    const slot = conn.slots.get(id);
    const settled = (r.replies ?? []).find((m) => m.type === 'settled');
    if (!slot || !settled) continue;
    if (slot.root) { conn.pending = settled; conn.own.set(id, settled); }
    else out.set(keyOf(slot.target, slot.screen, slot.seed, slot.taps.length ? canon({ taps: slot.taps }) : ''), { target: slot.target, screen: slot.screen, reply: settled });
  }
  for (const conn of conns.values()) flushed(conn);
  return out;
}

