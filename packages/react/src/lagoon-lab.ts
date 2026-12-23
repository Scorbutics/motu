// THE WEB LAGOON AS A LAB PRODUCT — the first adapter of the lab protocol (docs/proposals/lab-protocol.md).
//
// Everything the region flow runner used to do to the page through ad-hoc `page.evaluate` calls is a
// protocol verb here: ENTER a region state (world, dock, null island, reset, seed, remount), FIRE a
// step's stimulus (emit, provide, click), READ facts (keys, what each slot perceivably shows, where it
// is docked, the call ledger). The judge — what a step must hold and for how long — stays motu's, on
// the other side of the wire.
//
// MOVED, NOT REWRITTEN. Each wait, budget and message below is the runner's own, carried over verbatim
// with the reason it exists; the gate for this move is that every region's verdicts are identical
// before and after it. A behaviour change belongs in its own commit, never hidden in this one.
//
// What is NOT here, on purpose: worlds and channels stay the lagoon's own machinery. A world is just a
// name `enter` accepts, and a channel is how the app's source is installed under the region — below
// the protocol, where no other product has an equivalent.

import { createLab, Refuse } from '@motujs/lab';
import type { Lab, LineChannel } from '@motujs/lab';

type Lagoon = NonNullable<Window['__motuLagoon']>;
type Harness = {
  setWorld?: (id: string) => boolean;
  mount?: (target: string, options?: { view?: 'region' | 'mountpoints'; state?: string[] }) => boolean;
};

const lagoon = (): Lagoon | undefined => window.__motuLagoon;
const harness = (): Harness | undefined => (window as unknown as { __motuLagoonHarness?: Harness }).__motuLagoonHarness;
const lagoonState = () => (window as unknown as { __motuLagoonState?: { kind?: string; ok?: boolean; error?: string } }).__motuLagoonState;
const suspects = () => (window as unknown as { __motuSuspects?: { reset?: () => void; list?: () => unknown[] } }).__motuSuspects;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const slotsMounted = () => document.querySelectorAll('[data-motu-slot]').length > 0;
const pending = () => !!document.querySelector('[data-motu-slot] [data-motu-pending]');

/** `page.waitForFunction(fn, { timeout })` with its failure swallowed, as every call site had it. */
async function waitFor(fn: () => boolean, timeoutMs: number, pollMs = 50): Promise<boolean> {
  for (const until = Date.now() + timeoutMs; ; ) {
    if (fn()) return true;
    if (Date.now() >= until) return false;
    await sleep(pollMs);
  }
}

/**
 * A step's values, with their Dates back. The wire is JSON, so the CLI marks each Date before sending
 * (`cli/src/lib/evidence-json.mjs`, same marker): an island handed an ISO string where its app holds a
 * Date throws as soon as it formats it, and the flow reads "the region rendered nothing".
 */
export function reviveDates<T>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(reviveDates) as T;
  const date = (value as { __motuDate?: unknown }).__motuDate;
  if (typeof date === 'string') return new Date(date) as T;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, reviveDates(v)])) as T;
}

// ── What a person can PERCEIVE in a slot ─────────────────────────────────────────────────────────
// Carried from the runner, where each rule is explained at length (inputs' values, accessible names,
// `checked`, `pressed|selected|current`; portals by React fiber and by ARIA ownership, never another
// slot's content, never invisible content).

function perceivable(el: Element): string {
  const h = el as HTMLElement;
  const parts = [h.innerText ?? h.textContent ?? ''];
  const own = el.getAttribute?.('aria-label');
  if (own) parts.push(own);
  for (const f of el.querySelectorAll('input, textarea, select')) {
    const field = f as HTMLInputElement;
    if (field.type === 'checkbox' || field.type === 'radio') parts.push(field.checked ? 'checked' : 'unchecked');
    else if (field.value) parts.push(field.value);
    if (field.placeholder) parts.push(field.placeholder);
  }
  for (const n of el.querySelectorAll('[aria-label], [alt], [title]')) {
    for (const a of ['aria-label', 'alt', 'title']) {
      const v = n.getAttribute(a);
      if (v) parts.push(v);
    }
  }
  for (const n of el.querySelectorAll('[aria-pressed="true"], [aria-selected="true"], [aria-current]:not([aria-current="false"])')) {
    const nh = n as HTMLElement;
    const name = (n.getAttribute('aria-label') || nh.innerText || n.textContent || '').replace(/\s+/g, ' ').trim();
    const state = n.getAttribute('aria-pressed') === 'true' ? 'pressed' : n.getAttribute('aria-selected') === 'true' ? 'selected' : 'current';
    if (name) parts.push(`${name} ${state}`);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function perceivableRoots(slotEl: Element): Element[] {
  const roots: Element[] = [slotEl];
  const seen = new Set<Element>([slotEl]);
  const visible = (el: Element) => el.getClientRects().length > 0 || (el as HTMLElement).offsetParent !== null;
  const claimable = (el: Element | null): el is Element =>
    !!el && !seen.has(el) && !slotEl.contains(el) && !el.closest('[data-motu-slot]') && visible(el) && !roots.some((r) => r.contains(el));
  type Fiber = { return?: Fiber | null; stateNode?: unknown };
  const fiberOf = (node: Element): Fiber | null => {
    for (const k of Object.keys(node)) {
      if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) return (node as unknown as Record<string, Fiber>)[k];
    }
    return null;
  };
  const renderedInsideSlot = (node: Element) => {
    let f = fiberOf(node);
    for (let hops = 0; f && hops < 4000; hops++, f = f.return ?? null) {
      const sn = f.stateNode as Node | undefined;
      if (sn && sn.nodeType === 1 && slotEl.contains(sn)) return true;
    }
    return false;
  };
  for (const node of Array.from(document.body.children)) {
    if (!claimable(node)) continue;
    if (!renderedInsideSlot(node)) continue;
    seen.add(node);
    roots.push(node);
  }
  for (let i = 0; i < roots.length && roots.length < 64; i++) {
    const from = roots[i];
    const holders = [from, ...from.querySelectorAll('[aria-controls], [aria-owns], [aria-describedby]')];
    for (const holder of holders) {
      for (const attr of ['aria-controls', 'aria-owns', 'aria-describedby']) {
        const raw = holder.getAttribute?.(attr);
        if (!raw) continue;
        for (const id of raw.split(/\s+/)) {
          if (!id) continue;
          let target: Element | null = null;
          try {
            target = document.getElementById(id);
          } catch {
            target = null;
          }
          if (!claimable(target)) continue;
          seen.add(target);
          roots.push(target);
        }
      }
    }
  }
  return roots;
}

const perceivableWithPortals = (slotEl: Element) =>
  perceivableRoots(slotEl).map(perceivable).join(' ').replace(/\s+/g, ' ').trim();

/** What `slot` perceivably renders, through its portals — null when nothing is mounted there. */
export function renderText(slot: string): string | null {
  const el = document.querySelector(`[data-motu-slot="${slot}"]`);
  return el ? perceivableWithPortals(el) : null;
}

/** The dock `slot`'s island sits in (`region.dock`), or null outside every dock. */
export function dockOf(slot: string): string | null {
  const el = document.querySelector(`[data-motu-slot="${slot}"]`);
  const dock = el?.closest('[data-motu-region-dock]');
  return dock ? dock.getAttribute('data-motu-region-dock') : null;
}

/** Every slot's surface — what `motu diff` compares. A slot placed twice is joined with ` | `. */
function surface(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const el of document.querySelectorAll('[data-motu-slot]')) {
    const slot = el.getAttribute('data-motu-slot') ?? '';
    const text = perceivableWithPortals(el);
    out[slot] = out[slot] ? `${out[slot]} | ${text}` : text;
  }
  return out;
}

// ── Click, by accessible name ────────────────────────────────────────────────────────────────────

const CLICKABLE =
  'button, [role="button"], input[type="checkbox"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="tab"], a[href], label, summary';

function clickByName(raw: string): void {
  const name = String(raw).trim();
  const nameOf = (el: Element) => {
    const aria = el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.getAttribute('alt');
    const h = el as HTMLElement;
    return `${aria ?? ''} ${h.innerText ?? el.textContent ?? ''}`.replace(/\s+/g, ' ').trim();
  };
  const candidates = [...document.querySelectorAll(CLICKABLE)].filter(
    (el) => (el as HTMLElement).offsetParent !== null || el.getClientRects().length > 0,
  );
  const el =
    candidates.find((c) => nameOf(c) === name) ??
    candidates.filter((c) => nameOf(c).includes(name)).sort((a, b) => nameOf(a).length - nameOf(b).length)[0];
  if (!el) {
    const available = [...new Set(candidates.map(nameOf).filter(Boolean))].slice(0, 12);
    throw new Refuse(
      `nothing clickable is named "${name}" — clickable here: ` + (available.length ? available.map((n) => `"${n}"`).join(', ') : '(nothing clickable is rendered)'),
      'click',
    );
  }
  (el as HTMLElement).click();
}

const safe = (v: unknown) => {
  try {
    return JSON.parse(JSON.stringify(v ?? null));
  } catch {
    return String(v);
  }
};

/**
 * Build the web lagoon's lab. One per page: it survives the mounts it triggers (`harness.mount`
 * replaces `window.__motuLagoon`, so every handler reads it afresh).
 */
export function lagoonLab(): Lab {
  // The lane's own state, which the runner used to keep in node: what the page is composed as, and
  // which world it is in. Both persist across flows — re-aiming only when a flow asks for different.
  let composedAs: string | null = null;
  let activeWorld = 'default';
  let mountMark = 0;

  const lastSeq = () => Math.max(0, ...((lagoon()?.calls?.() ?? []).map((c) => c.seq)));

  async function composeFor(region: string, dock: string | null): Promise<true | string | false> {
    const want = dock ? `${region}.dock.${dock}` : null;
    if (want === composedAs) return true;
    let ok: boolean;
    try {
      ok = harness()?.mount?.(`archipelago:${region}`, want ? { view: 'region', state: [want] } : { view: 'mountpoints' }) ?? false;
    } catch {
      ok = false;
    }
    if (!ok) return false;
    composedAs = want;
    await waitFor(slotsMounted, 10000);
    if (want) {
      await waitFor(() => {
        const st = lagoonState();
        return st?.kind === 'dock' && !!(st.ok || st.error);
      }, 10000);
      const st = lagoonState();
      if (!st?.ok) return st?.error ?? false;
    }
    await sleep(300);
    return true;
  }

  async function switchWorld(want: string): Promise<boolean> {
    if (want === activeWorld) return true;
    let ok = false;
    try {
      ok = harness()?.setWorld?.(want) ?? false;
    } catch {
      ok = false;
    }
    if (!ok) return false;
    activeWorld = want;
    await waitFor(slotsMounted, 10000);
    await sleep(600);
    return true;
  }

  const lab = createLab({
    product: 'web-lagoon',
    // THE REGION'S VOCABULARY IS WHAT IS MOUNTED: its keys and its slots, registered when asked.
    onDescribe: () => {
      const l = lagoon();
      for (const key of Object.keys(l?.snapshot?.() ?? {})) lab.fact(`key.${key}`, 'json?', () => safe(lagoon()?.read(key)));
      for (const el of document.querySelectorAll('[data-motu-slot]')) {
        const slot = el.getAttribute('data-motu-slot') ?? '';
        lab.fact(`render.${slot}`, 'string?', () => renderText(slot));
        lab.fact(`dock.${slot}`, 'string?', () => dockOf(slot));
      }
    },
    // …and any slot or key may be READ by name, mounted or not: "nothing mounted under that slot" is an
    // answer (null), not an unknown fact.
    resolveFact: (name) => {
      if (name.startsWith('render.')) return { type: 'string?', read: () => renderText(name.slice(7)) };
      if (name.startsWith('dock.')) return { type: 'string?', read: () => dockOf(name.slice(5)) };
      if (name.startsWith('key.')) return { type: 'json?', read: () => safe(lagoon()?.read(name.slice(4))) };
      return null;
    },
  });

  lab
    // A REGION STATE, entered the way every flow starts: its composition, its world, a null island for
    // a mutant, a fresh store with the region's own seed, the flow's seed, then a mount IN that state.
    .state(
      'region',
      {
        id: 'string',
        seed: 'json?',
        world: 'string?',
        dock: 'string?',
        nullIsland: { optional: { slot: 'string', mode: 'string?' } },
      },
      async (p: { id: string; seed?: Record<string, unknown>; world?: string; dock?: string; nullIsland?: { slot: string; mode?: string } }) => {
        const composed = await composeFor(p.id, p.dock ?? null);
        if (composed !== true) {
          throw new Refuse(`could not compose dock state ${p.id}.dock.${p.dock}${typeof composed === 'string' ? ` — ${composed}` : ''}`, 'dock');
        }
        if (!(await switchWorld(p.world ?? 'default'))) throw new Refuse(`world "${p.world}" is not declared in the lagoon`, 'world');
        // Cleared for every flow; set before the reset and remount below, so the region mounts nulled.
        const set = lagoon()?.nullIsland;
        if (set) {
          set(null);
          if (p.nullIsland) set(p.nullIsland.slot, (p.nullIsland.mode ?? null) as 'defaults' | 'nothing' | null);
        } else if (p.nullIsland) {
          throw new Refuse('this mount path cannot null an island', 'nullIsland');
        }
        // A fresh REGION per flow: forget the store, re-apply the region's seed (see the runner for the
        // tautology this isolation prevents). Then let the restarted sources land BEFORE the flow seeds.
        lagoon()?.reset?.();
        await sleep(400);
        // SEED, THEN MOUNT — the mount happens in the flow's own state.
        const l = lagoon();
        for (const [k, v] of Object.entries(reviveDates(p.seed ?? {}))) (l?.seed ?? l?.provide)?.(k, v);
        // Step 1's calls start HERE: the mount is part of what the flow's first state does.
        mountMark = lastSeq();
        // A separate task from the reset above: tearing the tree down in the same tick as the store
        // reset once destroyed the execution context mid-call.
        await sleep(0);
        lagoon()?.remount?.();
        await waitFor(slotsMounted, 10000);
      },
    )
    // ONE STEP'S STIMULUS, with what the runner did around it: re-seed on a flow's first step, wait
    // out an out-of-process island's stale frame, clear the suspects ledger, act, then let the region
    // settle its pending frames within the step's budget. What must HOLD afterwards is judged by motu.
    .action(
      'step',
      {
        seedNow: 'json?',
        emit: { optional: { slot: 'string', event: 'string', detail: 'json?' } },
        provide: 'json?',
        click: 'string?',
        budgetMs: 'int?',
      },
      async (st: { seedNow?: Record<string, unknown>; emit?: { slot: string; event: string; detail?: unknown }; provide?: Record<string, unknown>; click?: string; budgetMs?: number }) => {
        const l = lagoon();
        if (!l || typeof l.emit !== 'function') throw new Refuse('no emit seam on this mount path', 'emit');
        if (st.seedNow) {
          for (const [k, v] of Object.entries(reviveDates(st.seedNow))) (l.seed ?? l.provide)(k, v);
          await sleep(120);
        }
        for (const until = Date.now() + 10000; Date.now() < until && pending(); ) await sleep(50);
        suspects()?.reset?.();
        if (st.emit) {
          if (!l.emit(st.emit.slot, st.emit.event, reviveDates(st.emit.detail))) throw new Refuse(`no island mounted under slot "${st.emit.slot}"`, 'emit');
        } else if (st.provide) {
          for (const [k, v] of Object.entries(reviveDates(st.provide))) l.provide(k, v);
        } else if (st.click) {
          clickByName(st.click);
        }
        await sleep(60);
        // Every native answer, NOT on the step's budget: a mutant's 300ms is for an effect that will
        // never come, but a renderer's answer always comes, and one island after another (~200ms each
        // on the iOS Simulator) outlasts it. Cut short, the read mixed one slot's new frame with its
        // neighbour's old one, and that mix held a mutant's assertion.
        for (const until = Date.now() + 10000; Date.now() < until && pending(); ) await sleep(50);
      },
    )
    .action('remount', {}, async () => {
      lagoon()?.remount?.();
      await waitFor(slotsMounted, 10000);
    })
    .action('outputs.reset', {}, () => lagoon()?.resetOutputs?.())
    // Back to the lane's own view, so a pooled page is never inherited in a state nobody asked for.
    .action('restore', { id: 'string' }, async ({ id }: { id: string }) => {
      if (composedAs) await composeFor(id, null);
      lagoon()?.nullIsland?.(null);
      if (activeWorld !== 'default') await switchWorld('default');
    })
    .fact('keys', 'json', () => safe(lagoon()?.snapshot?.() ?? {}))
    .fact('surface', 'json', () => surface())
    .fact('alive', 'bool', () => slotsMounted())
    .fact('calls', 'json', () => (lagoon()?.calls?.() ?? []).map((c) => ({ ...c })))
    .fact('calls.mount-mark', 'int', () => mountMark)
    .fact('outputs', 'json', () => (typeof lagoon()?.outputs === 'function' ? lagoon()!.outputs() : []))
    .fact('suspects', 'json', () => safe(suspects()?.list?.() ?? []))
    .fact('host-calls', 'json', () => (typeof lagoon()?.hostCalls === 'function' ? safe(lagoon()!.hostCalls()) : []))
    .fact('outbound', 'json', () => (typeof lagoon()?.outbound === 'function' ? safe(lagoon()!.outbound()) : []))
    .fact('channels', 'json?', () => (typeof lagoon()?.channels === 'function' ? safe(lagoon()!.channels()) : null))
    .fact('held', 'json', () => (typeof lagoon()?.held === 'function' ? lagoon()!.held() : []));
  return lab;
}

/**
 * Install the lab on this page: `window.__motuLab.call(line)` answers one request line with one answer
 * line. Request/response, not a stream, because the CLI reaches the page through `page.evaluate` — and
 * a call whose page went away then REJECTS, which the client reads as an unreachable wire (exit 2),
 * never as an answer.
 */
export function installLagoonLab(): void {
  const w = window as unknown as { __motuLab?: { call: (line: string) => Promise<string> } };
  if (w.__motuLab) return;
  const waiting = new Map<unknown, (line: string) => void>();
  const listeners: Array<(line: string) => void> = [];
  const channel: LineChannel = {
    send(line) {
      let id: unknown;
      try {
        id = JSON.parse(line).id;
      } catch {
        return;
      }
      const resolve = waiting.get(id);
      if (!resolve) return; // a pushed fact — the page channel has no stream to carry it
      waiting.delete(id);
      resolve(line);
    },
    onLine(cb) {
      listeners.push(cb);
    },
    onClose() {},
    close() {},
  };
  lagoonLab().serve(channel);
  w.__motuLab = {
    call(line: string) {
      const { id } = JSON.parse(line) as { id: unknown };
      return new Promise<string>((resolve) => {
        waiting.set(id, resolve);
        for (const cb of listeners) cb(line);
      });
    },
  };
}
