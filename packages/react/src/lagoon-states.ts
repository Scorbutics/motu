// THE STATES A LAGOON CAN BE OPENED IN, as addresses.
//
// A lagoon renders one state per target: the region's `seed` from the project's overrides. Every OTHER
// state the project has written down — an island's `scenarios`, a region's flows — lived only in the
// node-side checks (`data-flow`, `snapshot`, `archipelago verify --runtime`), which mount them,
// assert, and throw the page away. Nobody could LOOK at one, which meant the way to see "the frozen
// ambassador" or "the week after the member answered" was to edit the seed, look, and edit it back.
//
// That gap is worse for an agent than for a human: driving `window.__motuLagoon.seed(...)` by hand is
// possible (the checks do it), but it means re-deriving the seed out of an evidence file into a
// browser eval every time, with nothing to compare against if the copy is wrong. What was missing was
// not capability — it was an ADDRESS.
//
//   ?target=island:x-week-actions&scenario=a%20week%20to%20answer
//   ?region=actions&flow=marking%20a%20mission%20done&step=2
//
// Both read by the GALLERY (`motu lagoon serve`) and by the focused entry (`lagoon.html`, which
// `motu island verify` drives), because an address that only one of them honours is one a person
// pastes and watches render something else.
//
// The evidence is already in the bundle (the lagoon's fixtures glob has always read `*.evidence.ts`
// for its `fixtures`; only `scenarios` was dropped on the floor), so this costs a URL parse and the
// same seam the checks use.
//
// A WRONG NAME MUST NOT RENDER. The failure this is built to refuse is the quiet one: ask for a
// scenario that does not exist, get the default state, and believe you are looking at the state you
// named. So an unresolvable state is a banner and a refusal to mount, never a fallback.
import type { RegionScenario, RegionStep, Scenario } from '@motujs/runtime/mock';

/** One archipelago this build can be opened on, as the catalogue lists it. */
export interface LagoonRegionEntry {
  id: string;
  label: string;
}

/** Everything addressable in this build, gathered from the project's evidence files by the entry. */
export interface LagoonEvidence {
  /**
   * Every archipelago, in the order the panel shows them.
   *
   * NOT DERIVABLE FROM `flows`, which is why it is listed separately: a region with no declared flows
   * has no key there and would simply be missing from a catalogue built by reading it. A reader that
   * cannot see a region cannot offer to open it, and "the tool showed fewer regions than exist" is
   * the quiet kind of wrong this module was written to refuse elsewhere.
   */
  archipelagos?: LagoonRegionEntry[];
  /** Island scenarios by element tag (`x-week-actions`), from `<kebab>.evidence.ts`. */
  scenarios?: Record<string, Scenario[]>;
  /** Region flows by archipelago id, from `<id>.evidence.ts` beside the archipelago. */
  flows?: Record<string, RegionScenario[]>;
  /**
   * Composed dock states, as addresses (`?region=base&state=base.dock.equipage.equipage-aside`) —
   * derived from the archipelagos' own `slots`, never authored.
   */
  docks?: { region: string; state: string; slot: string; claimant: string }[];
  /**
   * Each SCREEN's states, by its station id (`screen:<id>`): its flows (`screens.evidence.ts`
   * `scenarios`), and for a native app's screen the RECIPE that reaches the snapshot it opens on and the
   * recipes that start from it (`recipes`, `motu renderer reach`) — their verbs, never their params.
   */
  screens?: Record<string, ScreenStates>;
}

/** A recipe as the lagoon carries it: what it does, never its params (they can be paths on one computer). */
export interface LagoonRecipe {
  name: string;
  from: string | null;
  enter: string;
  steps: { verb: string; name: string; expects: string[] }[];
  /** The screens that open on this recipe's snapshot. */
  screens: string[];
}

export interface ScreenStates {
  flows: { name: string; steps: number }[];
  /** The snapshot a native screen opens on (null: the app's own data, as it was last left); undefined for a web screen. */
  snapshot?: string | null;
  /** The recipe that makes the snapshot this screen opens on (null: a fresh install, or none declared). */
  reachedBy: LagoonRecipe | null;
  /** The recipes that start from this screen's state. */
  leadsTo: LagoonRecipe[];
}

/** What the URL asked for. All three absent is the ordinary case — the lagoon's own seeded view. */
export interface StateRequest {
  scenario: string | null;
  flow: string | null;
  /** 1-based, and `null` means "the whole flow" — the state it ends in. */
  step: number | null;
  /**
   * Which region a `flow` belongs to, when its name alone does not say.
   *
   * Flow names are scoped to their region and they DO collide across regions — acme has "each slot
   * renders its own island" in two, which is a good name in both. Resolving that by taking the first
   * match would open a different region than the one asked for and look exactly like success.
   */
  region: string | null;
}

/** What actually happened, for whoever is driving: `window.__motuLagoonState`. */
export interface StateOutcome {
  ok: boolean;
  target: string;
  /** Stopped because another state was asked for on the region meanwhile: nothing to report. */
  superseded?: true;
  /**
   * `region`: the region's PLAIN view (`?region=<id>`, no state) — reported once its islands have
   * mounted, so a reader has something to read before believing a screenshot of it, exactly as for a
   * named state. Without it `__motuLagoonState` stayed undefined, which a driver cannot tell from a
   * page that has not booted.
   */
  /** `recipe`: a recipe was played live on the screen on view (the dock's "Leads to"). */
  kind: 'scenario' | 'flow' | 'dock' | 'region' | 'recipe' | 'none';
  /** For a dock state: the docked island's slot, once it is INSIDE the dock. */
  placed?: string;
  /** For the plain region view: which view was mounted (`region`, `mountpoints`, `page`). */
  view?: string;
  /** For the plain region view: how many island slots rendered. */
  slots?: number;
  /**
   * For the plain region view: where each dock-related island is, read from the DOM — this region's
   * own islands that dock elsewhere (`fallback` while that region is absent, `docked` when it is on
   * screen, `nowhere` when neither) and the docks it opens (`empty` / `filled`).
   */
  docks?: RegionDockPlacement[];
  /** The state's declared name, as resolved (not as typed). */
  name?: string;
  /** For a flow: how many steps were applied. */
  applied?: number;
  of?: number;
  error?: string;
  /** What this target DOES offer, whenever the request could not be met. */
  available?: string[];
}

/** One row of `StateOutcome.docks` for the plain region view. */
export type RegionDockPlacement =
  | { slot: string; dock: string; fallback: 'here' | 'none'; placed: 'fallback' | 'docked' | 'nowhere' }
  | { opens: string; placed: 'empty' | 'filled' };

declare global {
  interface Window {
    /** Every state this build can be opened in — the catalogue behind `motu lagoon states`. */
    __motuLagoonStates?: LagoonEvidence;
    /** The state this page was asked for, and whether it was reached. */
    __motuLagoonState?: StateOutcome;
  }
}

/** `A Week To Answer` and `a-week-to-answer` address the same state — a URL should not need the accents. */
export function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Declared names, in declaration order — what an unresolvable request gets told. */
export function stateNames(list: { name?: string }[] | undefined): string[] {
  return (list ?? []).map((s, i) => s.name ?? `#${i + 1}`);
}

/**
 * Resolve a requested state against what a target declares.
 *
 * Three forms, most specific first: `#2` (1-based position, for a state nobody named), the exact
 * declared name, then its slug. Position is last-resort on purpose — a name survives someone
 * reordering the file and an index does not.
 */
export function pickState<T extends { name?: string }>(list: T[] | undefined, wanted: string): T | undefined {
  const all = list ?? [];
  const byIndex = /^#(\d+)$/.exec(wanted.trim());
  if (byIndex) return all[Number(byIndex[1]) - 1];
  const exact = all.find((s) => s.name === wanted);
  if (exact) return exact;
  const target = slug(wanted);
  return all.find((s) => s.name && slug(s.name) === target);
}

/** The state this URL asks for. */
export function readStateRequest(search?: string): StateRequest {
  const params = new URLSearchParams(
    search ?? (typeof location !== 'undefined' ? location.search : ''),
  );
  const step = params.get('step');
  const n = step === null ? null : Number(step);
  return {
    scenario: params.get('scenario'),
    flow: params.get('flow'),
    step: n !== null && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null,
    region: params.get('region'),
  };
}

/**
 * The target this URL asks for, or null.
 *
 * The FOCUSED entry has always read this — it is what lets one dev server answer for every island —
 * and the gallery did not. So an island address opened on the lagoon a human actually runs
 * (`motu lagoon serve` builds the GALLERY) resolved to no target at all and rendered the first
 * region: the exact silent substitution the top of this file exists to refuse, one layer above where
 * it was being refused. Both entries read the target from here now.
 */
export function readTarget(search?: string): string | null {
  const params = new URLSearchParams(
    search ?? (typeof location !== 'undefined' ? location.search : ''),
  );
  return params.get('target');
}

/** The tag an `island:<tag>` target names — '' for a region target, or for no target at all. */
export function islandTag(target: string | null | undefined): string {
  return typeof target === 'string' && target.startsWith('island:') ? target.slice('island:'.length) : '';
}

/**
 * The SEED a named island scenario means, or the refusal that has to stop the mount.
 *
 * Shared by both entries on purpose: a name that does not exist must be refused identically whether
 * it was typed at `lagoon.html` or at the gallery, because the two now accept the same address.
 */
export function resolveIslandScenario(
  scenarios: Record<string, Scenario[]> | undefined,
  tag: string,
  wanted: string,
): { seed?: Record<string, unknown>; afterMount?: Record<string, unknown>; outcome: StateOutcome } {
  const target = `island:${tag}`;
  const declared = scenarios?.[tag];
  const found = pickState(declared, wanted);
  if (!found) {
    return {
      outcome: {
        ok: false,
        target,
        kind: 'scenario',
        error: `no scenario "${wanted}" in ${tag}'s evidence`,
        available: stateNames(declared),
      },
    };
  }
  return { seed: found.seed, afterMount: found.afterMount, outcome: { ok: true, target, kind: 'scenario', name: found.name ?? wanted } };
}

/** EVERY region declaring a flow by this name — plural because the name alone can be ambiguous. */
export function regionsForFlow(evidence: LagoonEvidence | undefined, wanted: string): string[] {
  const flows = evidence?.flows ?? {};
  return Object.keys(flows).filter((id) => pickState(flows[id], wanted));
}

/**
 * The region a flow request means, or why it does not mean one.
 *
 * A bare `?flow=` is allowed to pick the station only when it CAN: one region declaring that name.
 * Two, and it says so and applies nothing — the alternative is opening a region nobody asked for,
 * with a screen that looks like the state they wanted.
 */
export function resolveFlowRegion(
  evidence: LagoonEvidence | undefined,
  request: StateRequest,
): { region: string } | { error: string; available: string[] } {
  const wanted = request.flow!;
  const candidates = regionsForFlow(evidence, wanted);
  const all = () =>
    Object.entries(evidence?.flows ?? {}).flatMap(([id, list]) => stateNames(list).map((n) => `${id}: ${n}`));

  if (request.region) {
    if (candidates.includes(request.region)) return { region: request.region };
    return { error: `region "${request.region}" declares no flow "${wanted}"`, available: all() };
  }
  if (candidates.length === 1) return { region: candidates[0]! };
  if (!candidates.length) return { error: `no region declares a flow "${wanted}"`, available: all() };
  return {
    error: `"${wanted}" is declared by ${candidates.length} regions (${candidates.join(', ')}) — add &region=<id> to say which`,
    available: candidates.map((id) => `${id}: ${wanted}`),
  };
}

// --- saying so --------------------------------------------------------------------------------

const BANNER_ID = 'motu-state-banner';

/**
 * A refusal nobody can miss, in the page and in `window.__motuLagoonState`.
 *
 * Both, deliberately. The machine flag is what a check reads; the banner is what survives into a
 * screenshot, which is the artifact a state address most often ends up in.
 */
export function reportState(outcome: StateOutcome): void {
  if (typeof window === 'undefined') return;
  window.__motuLagoonState = outcome;
  if (typeof document === 'undefined') return;
  document.getElementById(BANNER_ID)?.remove();
  if (outcome.ok) return;

  const el = document.createElement('div');
  el.id = BANNER_ID;
  el.setAttribute('role', 'alert');
  el.style.cssText =
    'position:fixed;inset:0 0 auto 0;z-index:2147483646;padding:14px 18px;background:#7f1d1d;color:#fff;' +
    'font:500 13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;box-shadow:0 2px 12px rgba(0,0,0,.35)';
  const lines = [`motu: ${outcome.error ?? 'this state could not be reached'}`];
  if (outcome.available?.length) {
    lines.push(`${outcome.target} declares: ${outcome.available.map((n) => `"${n}"`).join(', ')}`);
  } else if (outcome.available) {
    lines.push(`${outcome.target} declares no ${outcome.kind === 'flow' ? 'flows' : 'scenarios'} at all.`);
  }
  el.textContent = lines.join('  ·  ');
  el.setAttribute('data-motu-chrome', '');
  document.body.appendChild(el);
  console.error(lines.join('\n'));
}

/** Publish the catalogue, so a page can be asked what it can be opened in without loading a file. */
export function publishStates(
  evidence: LagoonEvidence | undefined,
  archipelagos: LagoonRegionEntry[] = [],
  docks: NonNullable<LagoonEvidence['docks']> = [],
  screens: NonNullable<LagoonEvidence['screens']> = {},
): void {
  if (typeof window === 'undefined') return;
  window.__motuLagoonStates = {
    scenarios: evidence?.scenarios ?? {},
    flows: evidence?.flows ?? {},
    archipelagos,
    docks,
    screens,
  };
}

// --- replaying a flow -------------------------------------------------------------------------

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Wait until nothing in the region has changed for a beat.
 *
 * Compares the values the region HOLDS, not just which keys exist: a source answering replaces a
 * value under a key that was already there. Bounded, and it returns rather than throws when the
 * region simply never settles — a region that writes continuously is a finding for the lens, not a
 * reason to refuse to drive a flow.
 */
async function waitForQuiet(lagoon: FlowSeam | undefined, stillMs = 200, budgetMs = 2000): Promise<void> {
  // No source installed on the region: nothing can answer late and overwrite the seed (the reason this
  // waits), so there is nothing to wait for. A lagoon that cannot say waits as before.
  if (lagoon?.sourcesInstalled && lagoon.sourcesInstalled() === 0) return;
  const snapshot = () => {
    const l = lagoon;
    try {
      return JSON.stringify((l?.held() ?? []).map((k) => [k, l?.read(k)]));
    } catch {
      return ''; // a value that will not serialise tells us nothing; do not stall on it
    }
  };
  const until = Date.now() + budgetMs;
  let last = snapshot();
  while (Date.now() < until) {
    await settle(stillMs);
    const now = snapshot();
    if (now === last) return;
    last = now;
  }
}

/**
 * PLAY AN ISLAND SCENARIO'S INTERACTIONS, so the state a name PROMISES is the state a URL opens in.
 *
 * Without this, a scenario carrying `interactions` was addressable and unfaithful: the lagoon applied
 * the seed, ran nothing, and reported `ok: true` under the scenario's own name. Opening acme's
 * "une sélection réelle survit à un refetch qui échoue" showed the plain seeded panel — no selection
 * made, no refetch failed, identical to the scenario before it — while the one signal a viewer is
 * told to trust before believing a screenshot vouched for it. A snapshot baseline took the picture
 * under that name too. That is exactly the failure `render`'s "AN UNRESOLVABLE STATE MUST NOT RENDER
 * SOMETHING ELSE" refusal exists for, one layer further in: the state resolved, and then did not
 * happen.
 *
 * The same `?step=` vocabulary a region flow already uses, and for the same reason — the states
 * BETWEEN the clicks are worth opening, not just the last one.
 *
 * Accessible name, never a selector: the vocabulary `expectRender` reads FROM and `Scenario.click`
 * declares. This resolver is deliberately smaller than Playwright's (no full ARIA name computation) —
 * it is the same rule stated twice, and if the two ever disagree the check is the one that decides.
 */
function accessibleName(el: Element): string {
  const aria = el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.getAttribute('alt');
  return `${aria ?? ''} ${(el as HTMLElement).innerText ?? el.textContent ?? ''}`.replace(/\s+/g, ' ').trim();
}

const CLICKABLE = 'button, [role="button"], input[type="checkbox"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="tab"], a[href], label, summary';

/** The control a `click` names, or null. Portals are why this searches the DOCUMENT, not the island:
 *  a dialog opened by an earlier step renders as a sibling of the island, not inside it. */
function findClickable(name: string): HTMLElement | null {
  const wanted = name.trim();
  const candidates = [...document.querySelectorAll<HTMLElement>(CLICKABLE)].filter(
    (el) => el.offsetParent !== null || el.getClientRects().length > 0,
  );
  // Exact first, so a short name is not stolen by a longer control that merely contains it; then the
  // narrowest containing match, which is the innermost control rather than a wrapper around it.
  return (
    candidates.find((el) => accessibleName(el) === wanted) ??
    candidates
      .filter((el) => accessibleName(el).includes(wanted))
      .sort((a, b) => accessibleName(a).length - accessibleName(b).length)[0] ??
    null
  );
}

/**
 * The control a `click` names, once it EXISTS — not once the DOM merely stopped moving.
 *
 * `waitForDomQuiet` answers "has rendering settled?", which is not the same question. A region whose
 * source is still fetching is perfectly quiet between two awaits: the base hub loads its teams, then
 * their details, then each next meeting, and publishes ONE state at the end. Resolve during that gap
 * and the fold that lists the closed teams has not rendered yet — `ClosedTeamsSection` returns null
 * while its list is empty — so the click failed with "nothing clickable is named" on a control that
 * appeared 50ms later. Intermittent, machine-dependent, and it looked like a bad flow rather than a
 * race.
 *
 * So: poll for the name until it shows up, and only then give up. Failing on the FIRST miss is what
 * made a slow fetch indistinguishable from a control that does not exist.
 */
function clickableNames(): string[] {
  const candidates = [...document.querySelectorAll<HTMLElement>(CLICKABLE)].filter(
    (el) => el.offsetParent !== null || el.getClientRects().length > 0,
  );
  return [...new Set(candidates.map(accessibleName).filter(Boolean))].slice(0, 12);
}

/** "nothing clickable is named X" alone turns writing a flow into guessing at the names a component
 *  happens to produce. The CLI side has printed them for a while; this side had not, so the same
 *  failure was legible in one place and a dead end in the other. */
function noClickableNamed(step: number, name: string): string {
  const available = clickableNames();
  return (
    `step ${step}: nothing clickable is named "${name}" — clickable here: ` +
    (available.length ? available.map((n) => `"${n}"`).join(', ') : '(nothing clickable is rendered)')
  );
}

/**
 * An island still drawing its state: `data-motu-pending`, motu's own "not settled" marker (the CLI's
 * harness waits on it too). A native island marks itself so while its renderer works — and an Android
 * renderer running in THIS browser on a phone takes seconds to draw a region that was just remounted.
 * Counting those seconds against a step's budget failed the flow with "nothing clickable is rendered"
 * on a screen that was simply not drawn yet.
 */
const somethingPending = () => document.querySelector('[data-motu-pending]') !== null;
/** How long a step waits for pending islands at most, past its own budget. */
const PENDING_CAP_MS = 180_000;

async function waitForClickable(name: string, budgetMs = 4000): Promise<HTMLElement | null> {
  let until = Date.now() + budgetMs;
  const cap = Date.now() + PENDING_CAP_MS;
  for (;;) {
    const el = findClickable(name);
    if (el) return el;
    // The budget starts when nothing is drawing any more, not while an island is still on its way.
    if (somethingPending() && Date.now() < cap) until = Math.max(until, Date.now() + budgetMs);
    if (Date.now() >= until) return null;
    await new Promise((r) => setTimeout(r, 50));
  }
}

/**
 * Settle on the DOM, not the store — `waitForQuiet` watches region KEYS, and an island's own click
 * handler (a fetch, a catch block, a dialog opening) can move the whole screen without writing one.
 * Using the store version here would return after the first tick and click into a page still filling
 * in, which is precisely the race `waitForStableRender` exists for on the check side.
 */
async function waitForDomQuiet(stillMs = 120, budgetMs = 4000): Promise<void> {
  const snapshot = () => document.body.innerHTML.length;
  let until = Date.now() + budgetMs;
  const cap = Date.now() + PENDING_CAP_MS;
  let last = -1;
  while (Date.now() < until) {
    // Not quiet while an island is still drawing (see `somethingPending`).
    if (somethingPending() && Date.now() < cap) {
      until = Math.max(until, Date.now() + budgetMs);
      last = -1;
      await settle(stillMs);
      continue;
    }
    const now = snapshot();
    if (now === last) return;
    last = now;
    await settle(stillMs);
  }
}

/** Does this scenario need anything applied after its seed has mounted? */
export const hasPostMount = (scenario: Scenario | null | undefined): boolean =>
  !!scenario && (!!scenario.interactions?.length || Object.keys(scenario.afterMount ?? {}).length > 0);

/** The mounted island's `provide`, once it exists and the DOM has settled — or null after a timeout. */
async function waitForProvideSeam(timeoutMs = 5000): Promise<((key: string, value: unknown) => void) | null> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const arch = document.querySelector('motu-archipelago') as unknown as { provide?: (k: string, v: unknown) => void } | null;
    const lagoon = (window as unknown as { __motuLagoon?: { provide?: (k: string, v: unknown) => void } }).__motuLagoon;
    const seam = typeof arch?.provide === 'function' ? arch.provide.bind(arch) : lagoon?.provide;
    if (seam && regionMounted()) {
      await waitForDomQuiet();
      return seam;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

/** An island alone: its scenario's `afterMount` goes through whichever seam this page mounted. */
/** `provide`, once `mounted()` holds and the DOM has settled — or null after a timeout. */
async function waitForMounted(
  mounted: (() => boolean) | undefined,
  provide: (key: string, value: unknown) => void,
  timeoutMs = 5000,
): Promise<((key: string, value: unknown) => void) | null> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (!mounted || mounted()) {
      await waitForDomQuiet();
      return provide;
    }
    await settle(50);
  }
  return null;
}

export async function replayInteractions(scenario: Scenario, upTo: number | null): Promise<StateOutcome> {
  return replayInteractionsIn(scenario, upTo, { afterMount: scenario.afterMount });
}

/**
 * A scenario's post-mount half — `afterMount`, then `interactions` — against a given seam. The state
 * player passes its region's (`provide`, the region keys `afterMount` maps to, and what counts as
 * mounted); an island alone falls back to the page's one seam.
 */
export async function replayInteractionsIn(
  scenario: Scenario,
  upTo: number | null,
  seam: {
    afterMount?: Record<string, unknown>;
    provide?: (key: string, value: unknown) => void;
    mounted?: () => boolean;
  },
): Promise<StateOutcome> {
  const steps = scenario.interactions ?? [];
  const base: StateOutcome = { ok: false, target: '', kind: 'scenario', name: scenario.name, of: steps.length };
  const limit = upTo === null ? steps.length : Math.min(upTo, steps.length);
  if (upTo !== null && upTo > steps.length) {
    return { ...base, applied: 0, error: `step ${upTo} does not exist — "${scenario.name ?? 'scenario'}" has ${steps.length} interaction(s)` };
  }
  // WHAT ARRIVES AFTER MOUNT first (`Scenario.afterMount`): once the island has mounted and gone
  // quiet, through the same seam the page and the checks use — so a component that tells "already
  // there" from "just happened" sees news. Then the clicks, if any, against what that arrival drew.
  if (seam.afterMount && Object.keys(seam.afterMount).length) {
    const provide = seam.provide ? await waitForMounted(seam.mounted, seam.provide) : await waitForProvideSeam();
    if (!provide) return { ...base, applied: 0, error: 'the island never mounted, so `afterMount` had nothing to arrive at' };
    for (const [k, v] of Object.entries(seam.afterMount)) provide(k, v);
  }
  for (let i = 0; i < limit; i++) {
    const { click } = steps[i];
    if (!click) continue;
    // Each click can reveal the control the next one names, so settle between them rather than
    // resolving the whole list up front.
    await waitForDomQuiet();
    const el = await waitForClickable(click);
    if (!el) {
      return { ...base, applied: i, error: noClickableNamed(i + 1, click) };
    }
    el.click();
  }
  await waitForDomQuiet();
  return { ...base, ok: true, applied: limit };
}

/**
 * Has the region mounted anything yet?
 *
 * TWO VIEWS, TWO SHAPES, and this used to know only one. The `mountpoints` view — the one every
 * check opens — frames each slot in a `[data-motu-slot]` cell. The `region` view — the one a PERSON
 * opens, and the gallery's default — renders the archipelago's own layout, whose slots are bare
 * `<motu-island slot>` markers with no cell around them. Looking only for the cell meant every flow
 * address opened in the gallery waited out the full timeout over a region that had mounted at once,
 * then refused with "the region never mounted" beneath a screen showing it mounted. The checks stayed
 * green throughout because they never open that view.
 *
 * A marker counts once it holds something: an empty marker is a slot whose island has not rendered
 * (or is `planned`), and a region whose every marker is empty has not mounted.
 */
function regionMounted(): boolean {
  if (document.querySelector('[data-motu-slot]')) return true;
  return Array.from(document.querySelectorAll('motu-island[slot]')).some(
    (el) => el.childElementCount > 0 || (el.shadowRoot?.childElementCount ?? 0) > 0,
  );
}

/** Wait until the region has mounted something, so step 1 does not fire into an empty page. */
async function waitForRegion(timeoutMs = 10_000): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    if (regionMounted()) return true;
    if (Date.now() >= until) return false;
    await settle(50);
  }
}

/**
 * Drive a region to the state a flow reaches — the SAME seam `runRegionFlows` drives.
 *
 * Deliberately not a second implementation of the flow runner: no assertions, no mutants, no
 * verdict. A flow's steps are the only vocabulary either one has (`emit` a declared output, `provide`
 * a host-fed key), so replaying the stimulus half of a flow reaches the state the check asserts on,
 * and cannot reach a state the check could not.
 *
 * `upTo` is 1-based; `null` runs the whole flow. `upTo: 0` is the seed alone — the state the flow
 * STARTS from, which is a state worth looking at and one no check ever renders on its own.
 */
/** What replaying a flow needs from a region — `window.__motuLagoon`, or a per-region harness. */
type FlowSeam = Pick<NonNullable<Window['__motuLagoon']>, 'provide' | 'seed' | 'emit' | 'held' | 'read'> & Partial<Pick<NonNullable<Window['__motuLagoon']>, 'sourcesInstalled'>>;

export async function replayFlow(
  flow: RegionScenario,
  upTo: number | null,
  lagoon: FlowSeam | undefined = window.__motuLagoon,
  /**
   * Told after the seed has settled (0) and after each step has settled (1, 2, …) — the moments a
   * state address can name. The chart reads the region's store here, so it compares what the region
   * HOLDS at each step rather than what the step said it would do.
   */
  onStep?: (applied: number) => void | Promise<void>,
  /**
   * Still the state asked for? False once another was asked for on the region: the flow stops before
   * its next step. Without it, a flow left mid-way went on clicking — into the NEXT state's islands,
   * which a native island (its renderer slot kept across the switch) then counted as its own.
   */
  current: () => boolean = () => true,
): Promise<StateOutcome> {
  const base: StateOutcome = { ok: false, target: '', kind: 'flow', name: flow.name, of: (flow.steps ?? []).length };
  if (!lagoon || typeof lagoon.emit !== 'function') {
    // The element mount path has `provide` and nothing else — a flow needs the emit seam, and saying
    // which capability is missing beats "nothing happened".
    return { ...base, error: 'this lagoon mounts islands as elements; replaying a flow needs the React mount path' };
  }
  if (!(await waitForRegion())) return { ...base, error: 'the region never mounted, so no step could be applied' };
  // WAIT FOR THE REGION TO STOP MOVING, and this is not politeness — it is correctness.
  //
  // A source starts working when it is installed and publishes when it answers. A flow opened from a
  // URL used to seed its state into a region whose source had not answered yet, and the answer landed
  // a moment later and overwrote it: the flow reported "applied 1/1", the panel agreed, and the screen
  // showed a different state entirely. Found by looking at one — `onboardingState` read `ready` under
  // a flow that seeds `unavailable`.
  await waitForQuiet(lagoon);

  // A flow's `seed` is the page ESTABLISHING a starting value, even for a key an island owns — the
  // same distinction the flow runner draws, and for the same reason: applying it as a host write
  // makes the harness itself look like a host reaching into island-owned state.
  for (const [k, v] of Object.entries(flow.seed ?? {})) (lagoon.seed ?? lagoon.provide)(k, v);
  await settle(120);
  if (onStep) await onStep(0);

  const steps = flow.steps ?? [];
  const limit = upTo === null ? steps.length : Math.min(upTo, steps.length);
  if (upTo !== null && upTo > steps.length) {
    return { ...base, applied: 0, error: `step ${upTo} does not exist — "${flow.name ?? 'flow'}" has ${steps.length}` };
  }

  for (let i = 0; i < limit; i++) {
    if (!current()) return { ...base, applied: i, superseded: true, error: 'another state was asked for' };
    const step = steps[i] as RegionStep;
    if (step.emit) {
      if (!lagoon.emit(step.emit.slot, step.emit.event, step.emit.detail)) {
        return { ...base, applied: i, error: `step ${i + 1}: no island mounted under slot "${step.emit.slot}"` };
      }
    } else if (step.provide) {
      for (const [k, v] of Object.entries(step.provide)) lagoon.provide(k, v);
    } else if (step.click) {
      // THE USER'S HALF OF THE COUPLING. `emit` enters the region past the component's own handler, so
      // a control whose callback was dropped leaves every emit-only flow green while the screen is
      // dead. Clicking drives the rendered control and lets the component fire its own declared
      // output — the same path a person takes.
      //
      // Settle FIRST: an earlier step can reveal the control this one names, and resolving before the
      // DOM is quiet finds the page mid-render. Same order `replayInteractions` uses, for the same
      // reason.
      await waitForDomQuiet();
      const el = await waitForClickable(step.click);
      if (!el) {
        return { ...base, applied: i, error: noClickableNamed(i + 1, step.click) };
      }
      if (!current()) return { ...base, applied: i, superseded: true, error: 'another state was asked for' };
      el.click();
    }
    // A step that only asserts (`expectRender`) moves nothing — it is still a step, and skipping it
    // silently would make `step=3` mean different things here and in the check.
    await settle(150);
    if (onStep) await onStep(i + 1);
  }
  return { ...base, ok: true, applied: limit };
}
