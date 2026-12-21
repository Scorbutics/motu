// The lagoon harness entry, framework-side. A composition root's lagoon entry is a thin shim: it reads
// the build-injected target/fit and hands this the project's element registry + fixtures + archipelago
// resolver. Everything else — mock transport wiring, the default host, target resolution, mount — is
// generic and lives here so every project's lagoon entry stays 3 lines.
import { installLagoonLab } from './lagoon-lab';
import { currentWorld, declaredWorlds, installWorlds, onWorldChange, setWorld, worldExists, DEFAULT_WORLD, type Worlds } from './lagoon-worlds';
import { configure } from '@motujs/runtime';
import { MockTransport, type Fixture } from '@motujs/runtime/mock';
import { FailingTransport } from '@motujs/runtime/mock';
import { applyMotuChrome, bindEntries, markSandbox } from '@motujs/core';
import { installMotuChrome } from '@motujs/chrome/css';
import type { DeclaredChannel } from '@motujs/core';
import { disposeArchipelago, pinRegionKeys } from '@motujs/core';
import type { ReactNode } from 'react';
import type { HostBridge, MotuFit, ArchipelagoConfig, Channel, MotuChromeTheme } from '@motujs/core';
import { defineLagoon, lagoonArchipelagoConfig, type ElementSpec, type LagoonTarget } from './bootstrap';
import { mountReactLagoon, type DockGuest, type ReactLagoonOptions, type RegionRefOptions } from './lagoon-react-mount';
import { awaitDockPlacement, dockComposition, exposeChart, parseStateParam, resolveDockState, type DockStateRef } from './lagoon-player';
import { regionOverrides } from './lagoon-overrides';
import type { LagoonOverrides } from './lagoon-gallery';
import {
  pickState,
  publishStates,
  readStateRequest,
  resolveIslandScenario,
  replayFlow,
  replayInteractions,
  hasPostMount,
  reportState,
  stateNames,
  type LagoonEvidence,
  type StateOutcome,
  type StateRequest,
} from './lagoon-states';

export interface LagoonBootstrapOptions {
  /** The project's element registry (same one the real composition roots use). */
  elements: ElementSpec[];
  /** Compiled island stylesheet text. */
  css?: string;
  /** MockTransport fixtures replayed offline (no backend/login). */
  fixtures?: Fixture[];
  /** Roles the mock caller holds, satisfying the fixtures' role gates. */
  roles?: string[];
  /** Resolve an archipelago config by id (the project's registry lookup). */
  resolveArchipelago: (id: string) => ArchipelagoConfig | undefined;
  /** "island:x-some-tag" | "archipelago:members"; empty => the members archipelago. */
  target?: string;
  /** "native" | "legacy" — only meaningful for an island target. */
  fit?: string;
  /** Outward channel; a console-logging no-op by default. */
  host?: HostBridge;
  /** 'region' (the app's arrangement) or 'mountpoints' (every declared slot, framed separately). */
  view?: 'region' | 'mountpoints' | 'page';
  /** The page component, called with the archipelago's declared props. */
  page?: (props: never) => ReactNode;
  /** Initial store contents so bound islands render meaningfully. Overrides `overrides.seed`. */
  seed?: Record<string, unknown>;
  /** Inbound channels: host signals mirrored into the store (same as the real composition roots). */
  channels?: DeclaredChannel[];
  /**
   * The project's lagoon overrides — the same `lagoon.ts` the GALLERY entry uses, keyed by archipelago
   * id.
   *
   * Without this the focused lagoon ran with no region seed at all, while the gallery ran with one:
   * the two entries showed different things from the same sources, and the focused entry is the one
   * `motu island verify` / `motu archipelago verify` drive. So every runtime check was asserting
   * against defaults, never against the state the region is actually fed — a weaker claim than
   * "renders in the lagoon" sounds like. The region is resolved from the target, including for an
   * island target (the region that declares it).
   */
  overrides?: LagoonOverrides;
  /** Every archipelago, so an `island:` target can find the region that declares it. */
  archipelagos?: Record<string, { islands: { slot?: string; element: string; bind?: Record<string, string> }[] }>;
  /**
   * The project's declared states — island `scenarios` and region flows — so a URL can ADDRESS one.
   *
   * Gathered by the entry from the same evidence files the checks read, which is what keeps the state
   * a human opens and the state a check asserts on the same object rather than two copies.
   */
  evidence?: LagoonEvidence;
  /** Element id to append the archipelago into (default 'lagoon'). */
  mountId?: string;
  /** When set, every contract call fails with this HTTP status — verify's error-resilience mount. */
  forceErrorStatus?: number;
  /**
   * Point motu's chrome at this application's colours (see `applyMotuChrome`). The focused lagoon
   * shows little chrome of its own, but the tokens also reach anything mounted alongside it — the
   * seam lens above all — so a project's colour should not depend on which entry you opened.
   *
   * Any CSS colour works, which is the point: reference the host's token to follow a rebrand
   * (`hsl(var(--primary))`), reach for a darker one it already defines (`hsl(var(--primary-control))`),
   * or derive one when a brand primary is too bright to sit under white chrome
   * (`color-mix(in srgb, hsl(var(--primary)) 70%, #000)`).
   */
  chrome?: MotuChromeTheme;
  /**
   * How islands attach — and it must match what the host application does, or the lagoon verifies a
   * mount path the project does not ship.
   *
   *   'element' (default) <motu-island> custom elements, one React root each. The ocean case.
   *   'react'   islands render in the lagoon's own React tree, exactly as they do in a React host.
   */
  mount?: 'element' | 'react';
}

/** Parse the "kind:value" target string into a LagoonTarget, resolving archipelagos via the project. */
function resolveTarget(opts: LagoonBootstrapOptions): LagoonTarget {
  const raw = (typeof opts.target === 'string' && opts.target) || 'archipelago:members';
  const [kind, ...rest] = raw.split(':');
  const value = rest.join(':');
  if (kind === 'island') {
    const fit = (typeof opts.fit === 'string' && opts.fit) as MotuFit | '';
    return { kind: 'island', tag: value, fit: fit || undefined };
  }
  const config = opts.resolveArchipelago(value);
  if (!config) throw new Error(`lagoon: unknown archipelago "${value}"`);
  return { kind: 'archipelago', config };
}

/**
 * Install `window.__motuLagoonHarness` — re-render this page against another target.
 *
 * Separate from `window.__motuLagoon` (which the CURRENT mount installs, and replaces every time it
 * mounts): this one has to survive the mounts it triggers.
 */
function installHarness(opts: LagoonBootstrapOptions, host: HostBridge): void {
  const w = window as unknown as { __motuLagoonHarness?: unknown };
  /** What is mounted now, so a world change re-renders the same target. */
  let last: { target: string; options?: { fit?: string; forceError?: number; scenario?: string; view?: 'region' | 'mountpoints'; state?: string[] } } = { target: opts.target ?? '' };
  const harness = {
    /**
     * Switch the lagoon's world and re-render what is mounted, its channels rebuilt with the world's
     * args. False when no such world is declared — nothing changes then.
     */
    setWorld(id: string) {
      return setWorld(id);
    },
    world() {
      return currentWorld();
    },
    mount(target: string, options?: { fit?: string; forceError?: number; scenario?: string; view?: 'region' | 'mountpoints'; state?: string[] }) {
      last = { target, options };
      // The transport is part of what is being asked for: 'the same island, but the backend fails'.
      configure(
        options?.forceError
          ? new FailingTransport(options.forceError)
          : new MockTransport(opts.fixtures ?? [], opts.roles ?? []),
      );
      // A re-aim states its own state (see `render`): no scenario asked for means the target's
      // ordinary seeded view, never the one the previous URL happened to name.
      render({
        ...opts,
        target,
        fit: options?.fit ?? opts.fit,
        // A re-aim may ask for a VIEW: a composed dock state is the region view, and the flow lane's
        // page is in mountpoints. Absent, the page keeps the one it booted with.
        view: options?.view ?? opts.view,
        host,
        state: options?.scenario ? { scenario: options.scenario, flow: null, step: null, region: null } : undefined,
        docks: options?.state ?? [],
      });
      return true;
    },
  };
  w.__motuLagoonHarness = harness;
  onWorldChange(() => harness.mount(last.target, last.options));
  // The lab protocol's page end: the flow runner enters, fires and reads through it.
  installLagoonLab();
}

/**
 * Boot the lagoon focused on ONE target in isolation, backed by MockTransport. Configures the mock
 * transport from the supplied fixtures, resolves the target, mounts it, and returns the element.
 */
/**
 * The archipelago id whose seed applies to this target.
 *
 * An `archipelago:` target names it. An `island:` target does not — the island's seed lives on the
 * region that declares it, so find the region holding that tag. An island in no region (or in two)
 * gets nothing rather than a guess.
 */
function regionIdFor(target: LagoonTarget, opts: LagoonBootstrapOptions): string | undefined {
  if (target.kind === 'archipelago') return target.config.id;
  const owners = Object.entries(opts.archipelagos ?? {}).filter(([, cfg]) =>
    cfg.islands?.some((i) => i.element === target.tag),
  );
  // Guarded by the length check above; `noUncheckedIndexedAccess` cannot see that, and adopting
  // projects type-check this source.
  return owners.length === 1 ? owners[0]![0] : undefined;
}

/**
 * Translate a REGION seed into the namespace a single-island target uses.
 *
 * A lone island is mounted through a synthesised config whose binds are SAME-NAMED (prop `missions` ->
 * key `missions`), which is what lets an island with no region be driven at all, and what the
 * `scenarios` in every evidence file are written against. The region's own binds are not same-named —
 * `missions` comes from `receivedMissions` — so handing the region seed over untranslated puts keys in
 * the store that nothing reads, and the island renders its empty state while the region view shows
 * data. Translate through the region's bind instead of changing the synthesised binds, so existing
 * scenarios keep working.
 */
function translateRegionSeed(
  seed: Record<string, unknown> | undefined,
  target: LagoonTarget,
  regionId: string | undefined,
  opts: LagoonBootstrapOptions,
): Record<string, unknown> | undefined {
  if (!seed || target.kind !== 'island' || !regionId) return seed;
  const island = opts.archipelagos?.[regionId]?.islands?.find((i) => i.element === target.tag);
  if (!island?.bind) return seed;
  const out: Record<string, unknown> = { ...seed };
  for (const [prop, key] of bindEntries(island)) {
    if (key in seed) out[prop] = seed[key];
  }
  return out;
}

/**
 * THE ISLAND STYLESHEET, on the React path.
 *
 * `css` reaches `defineLagoon` on the ELEMENT path and reached nothing at all on the React one — a
 * project with `"mount": "react"` bundled its `shared/styles.css` and never inserted it here. The
 * gallery fixed exactly this and the fix was never carried across, so the focused entry — the one
 * `motu island verify`, the flow checks and both snapshot lanes drive — rendered every island naked.
 *
 * Light DOM, so one <style> in the head; the element path adopts the same text per shadow root and
 * must not get a second copy, which is what the `mount` test is for. Same id as the gallery uses, so
 * whichever entry runs first wins and neither doubles up.
 */
function installIslandStyles(opts: LagoonBootstrapOptions): void {
  if (opts.mount !== 'react' || !opts.css || typeof document === 'undefined') return;
  const ID = 'motu-island-styles';
  if (document.getElementById(ID)) return;
  const style = document.createElement('style');
  style.id = ID;
  style.textContent = opts.css;
  document.head.appendChild(style);
}

/**
 * Translate the region's per-slot PROPS for whatever is actually mounted.
 *
 * Same shape of problem as `translateRegionSeed`, and the same cause: a lone island is mounted
 * through a synthesised one-slot config whose slot is literally `'lagoon'`, so the region's own slot
 * key ("diff-viewer") matches nothing and the island is mounted without the prop. The review
 * console's viewer takes its image URL that way — it rendered `<img src="">` in every island check
 * and every baseline, while the gallery, which mounts the real region, showed the picture.
 */
function propsFor(
  target: LagoonTarget,
  regionId: string | undefined,
  opts: LagoonBootstrapOptions,
): Record<string, Record<string, unknown>> | undefined {
  const bySlot = regionOverrides(opts.overrides, regionId).props;
  if (!bySlot) return undefined;
  if (target.kind === 'archipelago') return bySlot;
  const slot = opts.archipelagos?.[regionId!]?.islands?.find((i) => i.element === target.tag)?.slot;
  const own = slot ? bySlot[slot] : undefined;
  return own ? { lagoon: own } : undefined;
}

/**
 * A lone island's starting state: the page's props for its slot, underneath whatever seed applies.
 *
 * Exported for the test that pins the precedence: page props are the default, the seed (a scenario,
 * the region's seed, or nothing under `?seed=off`) wins key by key.
 */
export function loneIslandSeed(
  seed: Record<string, unknown> | undefined,
  pageProps: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  return pageProps ? { ...pageProps, ...(seed ?? {}) } : seed;
}

/**
 * The SEED a requested scenario means, or the refusal that stops the mount.
 *
 * Not translated through `translateRegionSeed`: a scenario is authored against the island's own prop
 * names (that is what the synthesised same-named binds make it), while translation maps the REGION's
 * vocabulary onto those props. Running a scenario through it would let a region bind silently
 * overwrite a key the scenario had already set correctly.
 */
function resolveScenario(
  request: StateRequest,
  target: LagoonTarget,
  opts: LagoonBootstrapOptions,
): { seed?: Record<string, unknown>; afterMount?: Record<string, unknown>; outcome: StateOutcome } {
  const name = request.scenario!;
  const label = target.kind === 'island' ? `island:${target.tag}` : `archipelago:${target.config.id}`;
  if (target.kind !== 'island') {
    return {
      outcome: {
        ok: false,
        target: label,
        kind: 'scenario',
        error: `?scenario= addresses an ISLAND's state — this target is a region. Name the island (target=island:x-…), or address the region with ?flow=`,
      },
    };
  }
  // The lookup and its refusal live in lagoon-states, because the gallery now accepts the same
  // address and the two must refuse an unknown name the same way.
  return resolveIslandScenario(opts.evidence?.scenarios, target.tag, name);
}

export function bootstrapLagoon(opts: LagoonBootstrapOptions): HTMLElement {
// THE LAGOON IS NOT PRODUCTION, and coverage must know it before any region mounts. A lagoon that
// beacons posts the states its own FLOWS produce into the corpus, and the next comparison reports
// them as covered in production — the tool validating itself, with a report that looks better rather
// than broken. The fold still runs; only egress is refused. See markSandbox.
markSandbox();
  // THE KIT'S CLASS RULES, on this entry too — and this is the entry EVERY CHECK DRIVES.
  //
  // `applyMotuChrome` below sets --motu-* properties and injects no rules, so an island painted with
  // `@motujs/chrome/react` rendered as unstyled text here while looking correct in the host app, which
  // installs the sheet itself. The note under this one already records the cost of a project having
  // to remember: "the review console installs motu's chrome sheet there". It should not have to, and
  // neither should anyone else — so the lagoon runs motu chrome by default.
  //
  // Idempotent by its own <style id>, and prepended, so a project's sheet still wins where it says so.
  installMotuChrome();
  // Before anything paints, so the chrome never flashes motu's default over the host's palette.
  applyMotuChrome(opts.chrome ?? {});
  // THE PROJECT'S OWN BOOT HOOK, on the focused entry too.
  //
  // The gallery has always called it (`startLagoon` -> `overrides.setup?.()`); this entry never did —
  // and this is the entry EVERY CHECK DRIVES. `motu island verify`, the flow checks, `responsive`,
  // `a11y` and both snapshot lanes all navigate to `lagoon.html`, so a project whose `setup` installs
  // anything a render depends on was measured without it, forever, while the gallery a human opens
  // looked correct. The review console installs motu's chrome sheet there: every one of its visual
  // baselines was an unstyled page, and the checks were green because the baseline was unstyled too.
  //
  // Idempotent by contract — the gallery re-runs it on hot reload — so calling it here is safe even
  // when both entries end up loaded.
  opts.overrides?.setup?.();
  installIslandStyles(opts);
  configure(
    opts.forceErrorStatus
      ? new FailingTransport(opts.forceErrorStatus)
      : new MockTransport(opts.fixtures ?? [], opts.roles ?? []),
  );

  const host: HostBridge = opts.host ?? {
    navigate: (path) => console.log('[lagoon] navigate', path),
    action: (name, detail) => console.log('[lagoon] action', name, detail),
  };

  // RE-AIM THE SAME PAGE.
  //
  // Everything a check needs is already loaded here: the whole registry, every fixture, the mock
  // transport. Reloading the page for the next island (or the next fit, or a forced 500) rebuilt all
  // of that to look at a different corner of it — seconds of boot per question, and the questions are
  // milliseconds. This lets the harness say "now show me x-week-nav, with a failing backend", and the
  // page re-renders in place. It is the same seam the lagoon's own switcher uses; the checks are just
  // another visitor.
  // THE VIEW COMES FROM THE URL WHEN THE ENTRY DID NOT SAY, exactly as the target already does.
  //
  // `?view=mountpoints` is how every check that drives a REGION opens the page — one framed cell per
  // declared slot, so a slot the app's own arrangement would hide still mounts. The scaffolded entry
  // reads the param and passes it; a hand-written one predating that did not, and there was nothing to
  // notice: the region rendered its own layout, no `[data-motu-slot]` cell existed, and every flow step
  // failed with "the region rendered nothing after this step" — which is a true sentence about a page
  // that was never asked for the right view. Defaulted at BOOT and not inside `render`, because the
  // harness re-aims the same page and must be able to state what IT wants (see `render`).
  //
  // AND THE TARGET DOES IT NOW TOO, which the paragraph above claimed it already did.
  //
  // It did not — in the SCAFFOLDED entry, yes, which reads `?target=` and passes the result; in the
  // framework, never. `resolveTarget` reads `opts.target` and nothing else, so a hand-written entry
  // that passes `__MOTU_TARGET__` straight through pinned the whole page to whatever target the dev
  // server was BOOTED with. The URL was accepted and ignored.
  //
  // What that costs: the runtime lane drives one server and navigates. Re-aims go through the
  // harness, so they worked — but every VIEW change is a full load, and the region checks change view
  // three times per region. So the second region onward loaded `?target=archipelago:members` and
  // rendered `<motu-archipelago name="admin">`. `archipelago verify --all` failed three of four
  // regions with "nothing mounted under that slot", each of which passed alone, and the message named
  // the region while the DOM held its predecessor. demo-app's entry predates the scaffold's fix, so
  // motu's own ocean example is the project that had it.
  //
  // URL FIRST, not `??`: a build-time target is a default, and the point of the param is that ONE
  // server answers for every target. At BOOT only, like `view` — the harness re-aims by calling
  // `render` directly and must be able to state what IT wants without the stale URL overruling it.
  const urlParams = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  opts = {
    ...opts,
    target: urlParams?.get('target') || opts.target,
    view:
      opts.view ??
      (urlParams
        ? (({ page: 'page', mountpoints: 'mountpoints', region: 'region' } as const)[
            urlParams.get('view') ?? ''
          ] ?? undefined)
        : undefined),
  };
  installHarness(opts, host);
  // WORLDS, before the first render, as on the gallery: the same address means the same thing on both
  // entries, and a world that names nothing refuses rather than rendering the default.
  installWorlds((opts.overrides as { worlds?: Worlds } | undefined)?.worlds);
  {
    const asked = urlParams?.get('world');
    if (asked && !worldExists(asked)) {
      reportState({ ok: false, target: 'this lagoon', kind: 'none', error: `no world "${asked}"`, available: [DEFAULT_WORLD, ...declaredWorlds()] });
      const el = document.getElementById(opts.mountId ?? 'lagoon');
      el?.replaceChildren();
      return el as HTMLElement;
    }
    if (asked) setWorld(asked);
  }
  // WHAT THIS PAGE CAN BE OPENED IN, published before it is opened in anything — the list is most
  // needed by whoever just got a name wrong, which is exactly when the mount may not have happened.
  publishStates(opts.evidence);
  exposeChart(opts.evidence);

  const request = readStateRequest();
  // COMPOSED DOCK STATES (`?state=<region>.dock.<host>.<dock>`), honoured here as on the gallery: an
  // address only one entry honours is one a person pastes and watches render something else.
  const docks = (urlParams?.getAll('state') ?? []).filter((raw) => raw.split('.')[1] === 'dock');
  const el = render({ ...opts, host, state: request, docks });

  // A FLOW IS NOT A SEED. Its steps fire islands' declared outputs, so they need islands mounted
  // first — this cannot ride along with the initial render the way a scenario's seed does. Nothing
  // here awaits it: the outcome lands in `window.__motuLagoonState`, which is what a driver reads.
  if (request.flow) void applyFlow(request, opts);
  // AND NEITHER ARE A SCENARIO'S INTERACTIONS. Same reason, same shape: they drive the mounted
  // island's own handlers, so they cannot ride along with the seed either. Without this the state a
  // scenario NAMES and the state its URL opens in were different things, silently — see
  // `replayInteractions`.
  else if (request.scenario) void applyInteractions(request, opts);
  return el;
}

/** Play a requested scenario's interactions against the island that just mounted. */
async function applyInteractions(request: StateRequest, opts: LagoonBootstrapOptions): Promise<void> {
  const target = resolveTarget(opts);
  if (target.kind !== 'island') return; // the seed path already refused this
  const found = pickState(opts.evidence?.scenarios?.[target.tag], request.scenario!);
  // A scenario with no interactions is complete the moment its seed lands — `render` already
  // reported it, and saying anything else here would overwrite a correct outcome with a louder one.
  if (!hasPostMount(found)) return;
  reportState({ ...(await replayInteractions(found!, request.step)), target: `island:${target.tag}` });
}

/** Replay a requested flow against the region that just mounted, and say what happened either way. */
async function applyFlow(request: StateRequest, opts: LagoonBootstrapOptions): Promise<void> {
  const name = request.flow!;
  const target = resolveTarget(opts);
  if (target.kind !== 'archipelago') {
    reportState({
      ok: false,
      target: `island:${target.tag}`,
      kind: 'flow',
      error: `?flow= addresses a REGION's state — this target is one island. Name the region (target=archipelago:…), or address the island with ?scenario=`,
    });
    return;
  }
  const id = target.config.id;
  const declared = opts.evidence?.flows?.[id];
  const flow = pickState(declared, name);
  if (!flow) {
    reportState({
      ok: false,
      target: `archipelago:${id}`,
      kind: 'flow',
      error: `no flow "${name}" in ${id}'s evidence`,
      available: stateNames(declared),
    });
    return;
  }
  reportState({ ...(await replayFlow(flow, request.step)), target: `archipelago:${id}` });
}

/**
 * Render one target into the lagoon's mount element. Called on boot and by the harness.
 *
 * `state` is passed rather than read from the URL here, and that is the whole point: a re-aim
 * (`__motuLagoonHarness.mount`) must state what IT wants. Reading `location.search` on every render
 * would carry the first island's `?scenario=` onto every island the page is later re-aimed at, where
 * that name means nothing — and the refusal below would then stop a check that never asked for a
 * state at all.
 */
function render(opts: LagoonBootstrapOptions & { host: HostBridge; state?: StateRequest; docks?: string[] }): HTMLElement {
  const host = opts.host;
  const target = resolveTarget(opts);
  const mountEl = document.getElementById(opts.mountId ?? 'lagoon');

  // A DOCK STATE THAT NAMES NOTHING REFUSES, before anything mounts — same rule as every address.
  const dockRefs: DockStateRef[] = [];
  for (const raw of opts.docks ?? []) {
    const ref = parseStateParam(raw);
    const why =
      'error' in ref
        ? ref.error
        : ref.kind !== 'dock'
          ? `"${raw}" is not a dock state`
          : target.kind !== 'archipelago' || ref.region !== target.config.id
            ? `"${raw}" composes region "${ref.region}", and this page shows ${target.kind === 'archipelago' ? `"${target.config.id}"` : 'one island'}`
            : opts.view === 'mountpoints'
              ? `"${raw}" composes the REGION view — the mountpoints view frames each slot apart, so there is no dock to land in`
              : resolveDockState(ref, configsOf(opts));
    if (why) {
      reportState({ ok: false, target: target.kind === 'archipelago' ? `archipelago:${target.config.id}` : `island:${target.tag}`, kind: 'dock', error: why });
      mountEl?.replaceChildren();
      return mountEl ?? document.body;
    }
    dockRefs.push(ref as DockStateRef);
  }

  // AN UNRESOLVABLE STATE MUST NOT RENDER SOMETHING ELSE. Asking for a scenario that does not exist
  // and getting the default state back is the failure worth engineering against: it is silent, it
  // looks exactly like success, and the screenshot it produces is of a state nobody asked for.
  const wanted = opts.state?.scenario ? resolveScenario(opts.state, target, opts) : null;
  if (wanted && !wanted.outcome.ok) {
    reportState(wanted.outcome);
    mountEl?.replaceChildren();
    return mountEl ?? document.body;
  }

  // An explicit `seed` still wins; otherwise take the region's own, so the focused entry and the
  // gallery are fed from one source.
  const regionId = regionIdFor(target, opts);
  // AN ISLAND CHECK MUST NOT BORROW THE REGION'S SEED.
  //
  // A single-island mount was given `overrides.seed[regionId]` so it would "render meaningfully" in
  // the lagoon — reasonable for a human looking at it, and fatal for `default-props`, whose whole
  // claim is that the island renders from DEFAULTS alone. acme's week navigator crashed on an empty
  // week list and the browser reported nothing, because the region seed handed it a populated one;
  // the same island under happy-dom, which seeds nothing, threw immediately. The check was passing on
  // data it invented for the preview.
  //
  // `?seed=off` is set by `motu island verify`. A human opening the lagoon still gets the seeded view.
  const seedOff =
    typeof location !== 'undefined' && new URLSearchParams(location.search).get('seed') === 'off';
  const forRegion = regionOverrides(opts.overrides, regionId);
  const regionSeed = seedOff && target.kind === 'island' ? undefined : forRegion.seed;
  // A NAMED SCENARIO WINS over both the region's seed and `?seed=off`: it is the most specific thing
  // anyone can ask for, and being handed defaults instead is the failure the refusal above exists for,
  // one layer down.
  if (wanted) reportState(wanted.outcome);
  const seed = wanted ? wanted.seed : translateRegionSeed(opts.seed ?? regionSeed, target, regionId, opts);
  // BOTH, not either. An entry-wide channel (the demo's AngularJS host-scope mirror) and a region's
  // own channels (the source its flows drive) answer different questions, and `??` let the first hide
  // the second: any focused entry that passed a channel of its own silently dropped every region's
  // source — so `--runtime` drove regions whose keys nothing produced, and their flows failed on the
  // islands' defaults while the gallery, which passes none, rendered the same flows correctly.
  const merged = [...(opts.channels ?? []), ...(forRegion.channels ?? [])];
  // A NAMED ISLAND SCENARIO IS THE ISLAND'S WHOLE WORLD. The region's channels still run — an island
  // may need keys only a source produces — but they may not overwrite a key the scenario SEEDED.
  // Without this, Peps' `team-settings` « a mission, which has no schedule » seeded `team: MISSION`, and
  // the team region's source published `team: CONSEIL` a moment later: whether the check saw the
  // mission (nothing) or the Conseil (a button) depended on which landed first, so the same scenario
  // failed `data-flow` one way in the full sweep and the other way alone.
  const channels = merged.length ? merged : undefined;

  // The requested FLOW's own seed, resolved here (synchronously, read-only) rather than waited for
  // from `applyFlow` below — a root prop derived from it (see `hostProps`'s function form) has to be
  // right on the FIRST paint, not after the flow's async replay lands. Falls back to the region's own
  // seed, exactly as a flow that seeds nothing would leave it.
  const wantedFlow =
    target.kind === 'archipelago' && opts.state?.flow
      ? pickState(opts.evidence?.flows?.[target.config.id], opts.state.flow)
      : null;
  const hostProps =
    typeof forRegion.hostProps === 'function'
      ? forRegion.hostProps({ ...regionSeed, ...wantedFlow?.seed })
      : forRegion.hostProps;

  // A LONE ISLAND'S PAGE PROPS ARE ITS STARTING STATE, not overrides. The region's per-slot `props`
  // (what the page passes on the element) used to reach a lone island as static props, which
  // `<Island>` applies AFTER its store binds — so a scenario seeding the same input changed the store
  // and nothing on screen. A panel whose page passes `view="identity"` rendered its identity face for
  // a scenario asking for `view: 'social'`, in every check driven through this entry, while the
  // gallery (which passes no props) showed the right face. Seeded underneath instead: what the page
  // passes still renders by default, and a scenario's own value wins.
  const pageProps = target.kind === 'island' ? propsFor(target, regionId, opts)?.lagoon : undefined;
  const mountSeed = loneIslandSeed(seed, pageProps);

  if (opts.mount === 'react') {
    const config = lagoonArchipelagoConfig(target, { elements: opts.elements, seed: mountSeed });
    // A RENDER STATES ITS OWN STATE, so the store it mounts must be its own. The provider reuses a
    // registered store on purpose (StrictMode, Fast Refresh), and every lone island is mounted under
    // the same synthesised id — so a harness RE-AIM from one island to the next kept the previous
    // island's store: Peps' `member-results` rendered over `member-profile-panel`'s keys, without its
    // own seed, and the React key warning that produced was blamed on `member-results`. Only the full
    // sweep re-aims, so every island passed on its own and failed in the run that mattered.
    disposeArchipelago(config.id);
    // A NAMED ISLAND SCENARIO IS THE ISLAND'S WHOLE WORLD: the region's sources still run, but may not
    // overwrite a key the scenario seeded (`pinRegionKeys` — held until the store is built, then applied).
    // Set or CLEARED, never left: pins outlive a store, and a re-aim with no scenario must not inherit them.
    pinRegionKeys(
      config.id,
      target.kind === 'island' && wanted ? [...Object.keys(wanted.seed ?? {}), ...Object.keys(wanted.afterMount ?? {})] : [],
    );
    mountReactLagoon(mountEl, config, {
      elements: opts.elements,
      host,
      seed: mountSeed ?? { criteria: {} },
      channels,
      // Only for a whole-region target: a single-island target is mounted through a synthesised
      // one-slot config, and the app's layout would place slots that mount does not have.
      layout: target.kind === 'archipelago' ? forRegion.layout : undefined,
      // Same gate as `layout`, for the same reason — the application's page places the whole region,
      // so it is meaningless against a synthesised one-slot target.
      page: target.kind === 'archipelago' ? forRegion.page : undefined,
      // NOT gated on the view the way `layout` is: providers are what an island cannot render
      // without, so a single-slot mount needs them exactly as much as the region does.
      providers: forRegion.providers,
      hostProps,
      // Per-slot props the page supplies and the region does not carry. A lone island takes them as
      // its seed instead (above), so a scenario can still move them.
      props: target.kind === 'archipelago' ? propsFor(target, regionId, opts) : undefined,
      fit: target.kind === 'island' ? target.fit : undefined,
      // The harness drives DECLARED wires in 'mountpoints', where every slot the archipelago names is
      // framed on its own. In 'region' the app's arrangement decides what exists — an island behind a
      // closed drawer is simply absent — and a check for "does this declared wire carry something"
      // must not depend on that.
      view: opts.view,
      ...(dockRefs.length ? composeDocks(dockRefs, opts, host) : {}),
    });
    if (dockRefs.length) void reportDocks(dockRefs, opts);
    return mountEl ?? document.body;
  }

  const el = defineLagoon(target, {
    elements: opts.elements,
    css: opts.css,
    defaultTheme: 'motu',
    host,
    seed: seed ?? { criteria: {} },
    channels,
    // The checks that drive a region open `?view=mountpoints`; the React branch above has always
    // honoured it and this one dropped it.
    //
    // `page` is REFUSED here rather than quietly downgraded. This is the custom-element path — a host
    // whose islands are not React — and it has no application page module to render. Falling back to
    // the region view would hand back a page that looks right and answers a different question, which
    // is the failure this whole view exists to make impossible.
    view: opts.view === 'page' ? undefined : opts.view,
  });

  const mount = document.getElementById(opts.mountId ?? 'lagoon');
  // EMPTIED FIRST, because `render` is also the RE-AIM.
  //
  // This appended, and only appended. On boot that is invisible — the mount is empty — and the
  // runtime lane re-aims ONE page across every target, so the second region's `<motu-archipelago>`
  // landed BESIDE the first's rather than replacing it. Both then answered to
  // `[data-motu-slot]`, and `lagoon-render` reported every region after the first as "declared but
  // not placed by this arrangement" while looking at its predecessor's frames.
  //
  // The React branch above has always replaced — `mountReactLagoon` owns the root — so this was the
  // element path's alone, which is to say the ocean host's alone.
  mount?.replaceChildren();
  if (opts.view === 'page') {
    console.error(
      'motu: ?view=page renders the application\'s own page module and is React-only — this lagoon ' +
        'mounts islands as custom elements, so there is no page to render. The region view was shown instead.',
    );
    // AND SAY IT IN THE DOM, not only in the console.
    //
    // The refusal above was invisible to the one reader that acts on it. `page-render` tells "this
    // region declares no page" from "the page mounted and drew nothing" by the `data-motu-page`
    // marker the React path emits — absence has two meanings, and with nothing here it read the
    // second. So every ocean region failed with "reaches NONE of its declared slot(s)" printed two
    // lines under a green `lagoon-render` that had just mounted every one of them, and the runtime
    // tier went red on a host that has no page to check in the first place.
    //
    // It goes in BESIDE the region rather than instead of it, because the fallback above is
    // deliberate: a person who typed the URL still sees the region, and the probe reads the truth.
    const absent = document.createElement('div');
    absent.className = 'motu-empty';
    absent.setAttribute('data-motu-page', 'absent');
    absent.textContent =
      'This lagoon mounts islands as custom elements, so there is no application page module to ' +
      'render here. Showing the region instead.';
    mount?.appendChild(absent);
  }
  mount?.appendChild(el);
  return el;
}


// --- composed dock states ------------------------------------------------------------------------

/** Every archipelago this entry knows, by id. */
function configsOf(opts: LagoonBootstrapOptions): Record<string, ArchipelagoConfig> {
  const out: Record<string, ArchipelagoConfig> = {};
  for (const id of Object.keys(opts.archipelagos ?? {})) {
    const config = opts.resolveArchipelago(id);
    if (config) out[id] = config;
  }
  return out;
}

/** A region loaded in place or mounted as a guest, with ITS OWN lagoon overrides — as its station would. */
function lagoonOptsFor(id: string, opts: LagoonBootstrapOptions, host: HostBridge, regionRefs?: RegionRefOptions): ReactLagoonOptions {
  const ov = regionOverrides(opts.overrides, id);
  const hostProps = typeof ov.hostProps === 'function' ? ov.hostProps({ ...ov.seed }) : ov.hostProps;
  return { elements: opts.elements, host, ...ov, hostProps, view: 'region', ...(regionRefs ? { regionRefs } : {}) };
}

/** The mount options a set of dock states needs: regions loaded on the way, guests to mount. */
function composeDocks(refs: DockStateRef[], opts: LagoonBootstrapOptions, host: HostBridge): Pick<ReactLagoonOptions, 'regionRefs' | 'dockGuests'> {
  const configs = configsOf(opts);
  const load = new Set<string>();
  const guests: DockGuest[] = [];
  for (const ref of refs) {
    const comp = dockComposition(ref, configs);
    if (!comp) continue;
    comp.load.forEach((x) => load.add(x));
    for (const g of comp.guests) guests.push({ config: configs[g.region]!, claim: g.claim, opts: lagoonOptsFor(g.region, opts, host) });
  }
  const regionRefs: RegionRefOptions = {
    resolve: (id) => {
      const config = configs[id];
      return config ? { ok: true, loaded: { config, opts: lagoonOptsFor(id, opts, host, regionRefs) } } : { ok: false, error: `no region "${id}" in this lagoon` };
    },
    autoload: (id) => load.has(id),
  };
  return { regionRefs, ...(guests.length ? { dockGuests: guests } : {}) };
}

/** Report each dock state once its island is INSIDE the dock — or the refusal, when it never lands. */
async function reportDocks(refs: DockStateRef[], opts: LagoonBootstrapOptions): Promise<void> {
  const configs = configsOf(opts);
  const outcomes: StateOutcome[] = [];
  for (const ref of refs) {
    const comp = dockComposition(ref, configs);
    if (comp) outcomes.push(await awaitDockPlacement(ref, comp.slot, comp.claimant));
  }
  (window as unknown as { __motuLagoonDocks?: unknown }).__motuLagoonDocks = outcomes;
  reportState(outcomes.find((o) => !o.ok) ?? outcomes[outcomes.length - 1]!);
}
