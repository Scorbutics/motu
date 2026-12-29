// The lagoon gallery, framework-side.
//
// This used to be scaffolded into every project as a ~130-line `main.tsx`. That was a mistake with a
// long tail: the gallery is FRAMEWORK behaviour, so every improvement to it (the tide line, the seam
// lens, recorded callsite frames) reached only projects scaffolded after the change, and older ones
// silently kept a worse lagoon with no signal that they were behind. Anything motu owns belongs here,
// where `git pull` delivers it; what stays in the project is only what motu cannot know.
//
// A project therefore declares its lagoon in `lagoon.config.json`, and — when a declaration cannot
// express it — overrides behaviour in `lagoon.ts`. The remaining shim (`main.tsx`) is glue that must
// live in the app because Vite requires it there: the build-time defines, `import.meta.glob`, the
// project's own registry, and the debug overlay (which @motujs/react must not depend on, so the app
// hands it in).
import { configure, HttpTransport, type Transport } from '@motujs/runtime';
import { MockTransport, type Fixture } from '@motujs/runtime/mock';
import { bindEntries, isElementRoot, setDefaultIsolation, applyMotuChrome, markSandbox, liveCalls, subscribeCalls, regionRefGraph, regionRefProblems, disposeArchipelago, defineArchipelago, pinRegionKeys, dockGraph, dockStates } from '@motujs/core';
import { installMotuChrome } from '@motujs/chrome/css';
import { PAGE_SHELL_CSS } from '@motujs/chrome/html';
import { detectPrimarySettled, primaryOfIcon, primaryVars, underWhite } from '@motujs/chrome/primary';
import type { DeclaredChannel } from '@motujs/core';
import type { ReactNode } from 'react';
import type { ArchipelagoConfig, Channel, HostBridge, IslandIsolation, MotuChromeTheme, MotuTheme } from '@motujs/core';
import { defineLagoon, defineMotuApp, lagoonArchipelagoConfig, type ElementSpec, type LagoonTarget } from './bootstrap';
import { lagoonHarness } from './lagoon-harness';
import { activeStates, clearState, supersedePlays, formatStateParam, parseStateParam, playState, registerLagoonRegion, regionsInView, resolveStateRef, statesFor, subscribeRegionRemount, subscribeStates, type StateRef, type DockStateRef, chartRegion, exposeChart, regionChart, resolveDockState, dockComposition, awaitDockPlacement, awaitRegionView } from './lagoon-player';
import { resolveTransportMode, type TransportMode } from './transport-mode';
import { mountFitToggle } from './fit-toggle';
import type { TideFlow, TideLens, TideView } from './tideline';
import { mountReactLagoon, regionAddress, type DockGuest, type ReactLagoonOptions, type RegionRefOptions } from './lagoon-react-mount';
import { mountScreen, unmountScreen } from './lagoon-screen';

/** What the build baked from `src/screens/screens.evidence.ts` (cli lib/screen-evidence.mjs). */
interface ScreenEvidence {
  flows: Record<string, { name: string; world?: string; steps: unknown[] }[]>;
  recipes: LagoonRecipe[];
  /** Each native screen's snapshot (null: a fresh install). */
  snapshots: Record<string, string | null>;
}
declare const __MOTU_SCREEN_EVIDENCE__: ScreenEvidence | null | undefined;
import { runScreenStep, type ScreenStep } from './lagoon-screen-flow';
import type { LagoonRecipe, ScreenStates } from './lagoon-states';
import { matchScreen, type ScreenConfig } from './screens';
import { regionOverrides, type RegionOverrideMaps } from './lagoon-overrides';
import { currentWorld, declaredWorlds, describeWorld, installWorlds, onWorldChange, setWorld, worldExists, DEFAULT_WORLD, type Worlds } from './lagoon-worlds';
import {
  stateNames,
  islandTag,
  pickState,
  publishStates,
  readStateRequest,
  readTarget,
  replayInteractions,
  reportState,
  resolveFlowRegion,
  resolveIslandScenario,
  hasPostMount,
  type LagoonEvidence,
} from './lagoon-states';

/** `lagoon.config.json` — everything about a project's lagoon that a declaration can carry. */
export interface LagoonConfig {
  /** Prose the palette shows under "About this lagoon". */
  about?: string;
  /**
   * Base URL for the HTTP transport, used only by `motu fixtures record --transport http`.
   *
   * There is deliberately no `transport` key beside it. A committed `"transport": "http"` would make
   * every developer's lagoon render live data at addresses that promise declared states — the mode in
   * configuration form. The recorder passes the mode as an env var for the one build that needs it.
   */
  httpBase?: string;
  /** Skin. The lagoon previews the end design, so 'motu' unless a project says otherwise. */
  defaultTheme?: MotuTheme;
  /**
   * Point motu's own chrome at this application's colours, so the tooling looks like it belongs to
   * the page it frames instead of to motu. Reference the host's tokens rather than copying values:
   * `{ "primary": "hsl(var(--primary))", "onPrimary": "hsl(var(--primary-foreground))" }`. Omit it
   * and motu's teal stands.
   */
  chrome?: MotuChromeTheme;
  /**
   * Per-archipelago presentation, keyed by id: a human label and an explicit order. Ids absent from
   * this map still appear (a new archipelago must never need a config edit to become visible) — they
   * sort after the listed ones, by registry order.
   */
  stations?: Record<string, { label?: string; order?: number }>;
  /** Archipelago ids to leave out of the gallery entirely. */
  exclude?: string[];
}

/** `lagoon.ts` — the escape hatch for what a JSON declaration cannot hold: functions and objects. */
export interface LagoonOverrides extends RegionOverrideMaps {
  /** Named worlds: answers that differ from the default lagoon (docs/proposals/worlds.md). */
  worlds?: Worlds;
  /** Outward seam. Defaults to logging intents, which is what you want with no router present. */
  host?: HostBridge;
  /**
   * EXPERIMENTAL — the app's screens (see `screens.ts`). Exported from the project's `lagoon.tsx` as
   * `export const screens = [...]`: the GENERATED gallery entry hands that whole module over as
   * `overrides`, so a project whose entry the CLI writes gets screens by exporting them — no
   * regeneration, no ejected entry. `StartLagoonOptions.screens` wins when both are given.
   */
  screens?: readonly ScreenConfig[];
  /** Run before anything mounts — e.g. standing up a fake host for a foreign-framework island. */
  setup?: () => void;
  /**
   * Build the transport yourself, when `httpBase` cannot say enough — a dispatcher behind XSRF
   * cookie/header names, a custom session hook. Return undefined to fall back to the default for that
   * mode.
   *
   * It is called with `'http'` only under `motu fixtures record --transport http`; every other build
   * is mock. Leave 'mock' alone — the lagoon must work offline, and it is the only mode a human ever
   * looks at.
   */
  transportFor?: (mode: TransportMode) => Transport | undefined;
}

/** The dev-only seam lens, handed in by the app so @motujs/react keeps no dependency on it. */
export interface LagoonLens extends TideLens {
  mount: (opts: { chip: boolean; tab?: boolean }) => void;
}

export interface StartLagoonOptions {
  elements: ElementSpec[];
  /**
   * EXPERIMENTAL — the application's SCREENS (see `screens.ts`): a route, the app's own layout, and
   * which region fills each part of it. Listed in the panel above the regions, addressable as
   * `?screen=<id>` (`&path=` for a route with parameters), and navigation between them follows the
   * declared routes. Regions are still mounted, checked and flowed one at a time; a screen only
   * arranges them.
   */
  screens?: readonly ScreenConfig[];
  /** The project's archipelagos by id (its registry). */
  archipelagos: Record<string, ArchipelagoConfig>;
  fixtures?: Fixture[];
  roles?: string[];
  css?: string;
  config?: LagoonConfig;
  overrides?: LagoonOverrides;
  /** Project-wide isolation, injected from motu.config.json by the lagoon's vite config. */
  isolation?: IslandIsolation;
  /** Build-time transport default (`MOTU_TRANSPORT`), '' when unset. */
  transport?: string;
  /**
   * Whether this host HAS a legacy skin to switch to (injected from `motu.config.json`).
   *
   * Without it the fit chip is a choice with one option — `motu island verify` already reports "no
   * legacy fit on host 'next' — nothing to fit to" while the dock went on offering the switch.
   * Defaults to true so an older entry that does not pass it keeps the chip it has always had.
   */
  legacyFit?: boolean;
  /**
   * Build-time target (`MOTU_TARGET`), e.g. "archipelago:actions". `motu lagoon serve/publish
   * --archipelago X` sets it so the artifact opens on that region instead of whatever the last
   * visitor happened to select.
   */
  target?: string;
  /** False strips the lens and its tab. */
  debug?: boolean;
  /**
   * How islands attach — must match the host application, and the focused lagoon. 'react' renders
   * them in this page's own tree; 'element' uses <motu-archipelago> custom elements.
   */
  mount?: 'element' | 'react';
  lens?: LagoonLens;
  /** Callsite frame stylesheets (the lagoon root's `src/frames/*.css`), as a Vite glob result. */
  frames?: Record<string, string>;
  /**
   * The project's declared states, so `?flow=<name>` and `?target=island:<tag>&scenario=<name>` open
   * this gallery ON one.
   *
   * The gallery is what `lagoon serve` and `lagoon publish` actually build — a region publish uses
   * this entry, not the bare one — so a state address that only worked on `lagoon.html` would not
   * work on the lagoon anybody looks at. That was true of every ISLAND scenario until this entry was
   * given `scenarios` as well as `flows`: the address printed by `motu lagoon states` pointed at the
   * one entry `lagoon serve` never builds, and landed on the first region instead.
   */
  evidence?: LagoonEvidence;
  /** Element the archipelago mounts into. */
  mountId?: string;
}

/** Intents have nowhere real to go here — logging them is the point: you SEE that an island emitted a
 *  navigation instead of performing one, which is the rule the lagoon exists to keep honest. */
const LOGGING_HOST: HostBridge = {
  navigate: (path) => console.log('[host] navigate', path),
  action: (name, detail) => console.log('[host] action', name, detail),
};

const STORAGE_KEY = 'motu:lagoon:archipelago';
const VIEW_KEY = 'motu:lagoon:view';

const DEFAULT_ABOUT =
  'This is the lagoon: the project&apos;s islands rendered against fixtures, with no backend, no ' +
  'session and no host application around them. What renders here is what an island can do on its own.';

/** Stations in display order: configured ones first (by `order`, then registry order), then the rest. */
function resolveStations(
  archipelagos: Record<string, ArchipelagoConfig>,
  config: LagoonConfig,
): { id: string; label: string }[] {
  const exclude = new Set(config.exclude ?? []);
  const stations = config.stations ?? {};
  return Object.keys(archipelagos)
    .filter((id) => !exclude.has(id))
    .map((id, index) => ({
      id,
      label: stations[id]?.label ?? id,
      // Unlisted ids sort after listed ones, keeping registry order among themselves. A new
      // archipelago shows up on its own; configuring it is for renaming and ordering, not visibility.
      order: stations[id]?.order ?? Number.MAX_SAFE_INTEGER - Object.keys(archipelagos).length + index,
    }))
    .sort((a, b) => a.order - b.order)
    .map(({ id, label }) => ({ id, label }));
}

/**
 * Boot the lagoon gallery: every archipelago the project ships, under motu's own chrome.
 *
 * The single-target lagoon (`bootstrapLagoon`) is the one `motu island verify` drives and stays bare
 * on purpose. This is the human surface.
 */
/**
 * GUTTERS. The lagoon mounts regions into `#lagoon-root`, which had no page shell at all — no
 * max-width, no padding, no gap — so every project's islands rendered edge-to-edge and touching each
 * other, while the same components on the host application sat in a centred column. The lagoon is the
 * surface that is supposed to show what the page shows; an arrangement it cannot reproduce is a
 * difference a reviewer reads as the component's own.
 *
 * `PAGE_SHELL_CSS` is the shell alone — deliberately not `PAGE_CSS`, which also carries overrides
 * written for the host's server-rendered row shape and fights the React kit.
 *
 * THE MOUNTPOINTS VIEW ONLY, and that qualifier is the whole correction. This was scoped to
 * `#lagoon-root` unconditionally, with a comment claiming a project that declares its own
 * arrangement still wins because its sheet is injected later. That is true of rules on the SAME
 * element and false of the one that mattered: a `max-width` on the CONTAINER cannot be overridden by
 * the child, whatever the child's stylesheet says. So every region rendered in a centred 940px
 * column — and a page designed to fill the screen, like an auth split with `flex h-svh` and two
 * half-width panels, was squeezed into 940px with the rest of the surface left blank. It looked
 * exactly like the lagoon shrinking somebody's page, because it was.
 *
 * The gutters were added for islands rendered BARE — placed individually with no page around them,
 * which is what `mountpoints` shows and is genuinely missing a shell. A REGION renders the
 * archipelago's own `root`: the application's real arrangement, which already decides its own width.
 * Supplying a column there is not a fallback, it is an override.
 */
function installLagoonShell(): void {
  if (typeof document === 'undefined' || document.getElementById('motu-lagoon-shell')) return;
  const style = document.createElement('style');
  style.id = 'motu-lagoon-shell';
  style.textContent = `#lagoon-root:has(> motu-archipelago[view="mountpoints"]){${PAGE_SHELL_CSS.replace(/^\s*main\s*\{|\}\s*$/g, '').trim()}}`;
  // After the chrome sheet, before the project's: `installMotuChrome` prepends, and the project's own
  // stylesheet is added later by the entry, so this lands between them.
  document.head.prepend(style);
}

/**
 * THE ARTIFACT FINDS ITS OWN COLOUR, so a lagoon opened directly is not motu-teal.
 *
 * The host's shell already detects the colour of a lagoon it frames and pushes it in. That covers the
 * shell and nothing else: a published artifact opened at its own URL -- the link you hand somebody --
 * had no one to do it for it, so the page and the dock stayed motu's colour over somebody else's
 * application. Doing it here covers every way the page can be reached, and the shell can then just
 * read the answer instead of computing it again.
 *
 * THREE THINGS IT REFUSES TO DO.
 *
 * It never overrules a DECLARED colour: a project that set `chrome.primary` decided, and inference is
 * for the projects that did not.
 *
 * It never runs when the CHECKS are driving. `motu island snapshot` pictures islands through this
 * exact boot, so a colour derived from whatever had painted by the time the raster ran would put a
 * timing-dependent value into a visual baseline -- the definition of a flaky snapshot, on the system
 * whose whole job is to tell a real change from noise. `lagoonUrl()` sets `autoPrimary=off` on every
 * page the harness opens, so checks stay deterministic and only humans get the inferred colour.
 *
 * And it never blocks the boot: detection is asynchronous and the page renders motu's colour until an
 * answer arrives, which is a moment of default chrome rather than a delay in seeing the region.
 */
declare const __MOTU_NATIVE_IDENTITY__: { name?: string; icon?: string; color?: string } | undefined;
type Found = Awaited<ReturnType<typeof detectPrimarySettled>>;

/**
 * A PHONE APP'S OWN COLOUR: its icon's, else its theme's, else motu's. Undefined for a lagoon that shows no
 * such app. Never read from the page: the app is a picture on a canvas the raster cannot see, so what it would
 * find is motu's own shell around it.
 *
 * From the image's load event, not `decode()`: the page's own load waits for that one, and a shell framing
 * this page asks for the colour then.
 */
function appPrimary(): Promise<Found> | undefined {
  const app = typeof __MOTU_NATIVE_IDENTITY__ === 'object' ? __MOTU_NATIVE_IDENTITY__ : undefined;
  if (!app?.name && !app?.icon && !app?.color) return undefined;
  const themed = app.color ? underWhite(app.color) : null;
  const other: Found = themed && { ...themed, raw: app.color!, chromaticFraction: 0 };
  if (!app.icon?.startsWith('data:image/')) return Promise.resolve(other);
  return new Promise((ok) => {
    const img = new Image();
    img.onerror = () => ok(other);
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0, 64, 64);
      ok(primaryOfIcon(g.getImageData(0, 0, 64, 64).data) ?? other);
    };
    img.src = app.icon!;
  });
}

function wearOwnColour(config: LagoonConfig): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  // A declared colour is a decision; this is only for its absence.
  if (config.chrome?.primary) return;
  try {
    if (new URLSearchParams(window.location.search).get('autoPrimary') === 'off') return;
  } catch {
    // A page with no parsable search string is a page nobody is driving.
  }
  void (appPrimary() ?? detectPrimarySettled(document)).then((found) => {
    if (!found) {
      // Said too: a shell must not go looking in the pixels of a page that has no colour to find.
      (window as unknown as { __motuPrimary?: unknown }).__motuPrimary = { primary: null };
      return;
    }
    const vars = primaryVars(found.primary, found.onPrimary);
    for (const [name, value] of Object.entries(vars)) {
      document.documentElement.style.setProperty(name, value);
    }
    // WHAT THE SHELL READS. The artifact is the better place to have decided this -- it excludes its
    // own dock from the raster and it knows whether a colour was declared -- so publishing the answer
    // here lets a host that frames this page use it instead of rasterising the same pixels again.
    (window as unknown as { __motuPrimary?: unknown }).__motuPrimary = found;
  });
}

export function startLagoon(opts: StartLagoonOptions): void {
  const config = opts.config ?? {};
  const overrides = opts.overrides ?? {};

// THE LAGOON IS NOT PRODUCTION, and coverage must know it before any region mounts. A lagoon that
// beacons posts the states its own FLOWS produce into the corpus, and the next comparison reports
// them as covered in production — the tool validating itself, with a report that looks better rather
// than broken. The fold still runs; only egress is refused. See markSandbox.
markSandbox();
  if (opts.isolation) setDefaultIsolation(opts.isolation);
  // THE KIT'S CLASS RULES, AND THEN THE HOST'S PALETTE OVER THEM. Two different things, and only the
  // second one used to happen.
  //
  // `applyMotuChrome` sets --motu-* custom properties on documentElement; it injects no rules. So
  // anything the lagoon draws itself — the tide line, the lens — looked right, while an island built
  // from `@motujs/chrome/react` rendered as unstyled text: `Panel`, `PanelHead` and `Row` emit
  // `.motu-sheet-panel`, `.motu-cap`, `.motu-row`, whose rules live in `motuChromeCss()` and were
  // nowhere in a built lagoon. Verified on a published one: zero `.motu-sheet-panel` rules in any
  // stylesheet.
  //
  // That made the lagoon disagree with the host application about how one component looks — and the
  // lagoon is the surface that is supposed to be the TRUTH about that. It is not a project's job to
  // remember to install the kit its islands are painted with, so the lagoon runs motu chrome by
  // default. `installMotuChrome` is idempotent (it checks its own <style id>) and prepends, so a
  // project's own sheet still wins on anything it chooses to override.
  installMotuChrome();
  installLagoonShell();
  // Before anything paints, so the chrome never flashes motu's default over the host's palette.
  applyMotuChrome(config.chrome ?? {});
  wearOwnColour(config);
  overrides.setup?.();

  // BUILD-TIME ONLY — see `transport-mode.ts`. `http` is reachable from `motu fixtures record` and
  // from nowhere a human clicks, because a lagoon address has to resolve to a DECLARED state.
  const mode = resolveTransportMode(typeof opts.transport === 'string' ? opts.transport : '');
  // Mock by default and mock whenever there is nothing to talk to: the lagoon has to work with no
  // backend, no session and no login, or it is not a place a loop can close in.
  const custom = overrides.transportFor?.(mode);
  if (custom) {
    configure(custom);
  } else if (mode === 'http' && config.httpBase) {
    configure(new HttpTransport(config.httpBase));
  } else {
    configure(new MockTransport(opts.fixtures ?? [], opts.roles ?? []));
  }

  const host = overrides.host ?? LOGGING_HOST;
  const stations = resolveStations(opts.archipelagos, config);

  const react = opts.mount === 'react';
  // THE ISLAND STYLESHEET, on the React path too.
  //
  // Only the element path passed `css` to `defineMotuApp`, so a project mounting with React bundled
  // its `shared/styles.css` and never inserted it — the sheet `motu init` scaffolds, and that
  // `css-tokens` checks, was dead on arrival. The Next hosts never noticed: their styling arrives
  // through the app's own globals.css, not through this. A greenfield vite project styled nothing at
  // all until it was published and looked at.
  //
  // Light DOM, so one <style> in the head; the element path adopts the same text per shadow root.
  if (react && opts.css && typeof document !== 'undefined') {
    const ID = 'motu-island-styles';
    if (!document.getElementById(ID)) {
      const style = document.createElement('style');
      style.id = ID;
      style.textContent = opts.css;
      document.head.appendChild(style);
    }
  }
  // The element path has to define the custom elements up front. The React path must NOT: defining
  // them would register the islands' archipelagos a second time and hand the elements a different
  // store than the one <ArchipelagoProvider> resolves.
  if (!react) {
    defineMotuApp({
      elements: opts.elements,
      css: opts.css,
      defaultTheme: config.defaultTheme ?? 'motu',
      // `stations` is derived from `opts.archipelagos`, so every id resolves — but
      // `noUncheckedIndexedAccess` cannot see that, and adopting projects type-check this source.
      // Filtered rather than asserted: an id that somehow had no config would render an empty
      // station, and dropping it is the honest answer.
      archipelagos: stations.flatMap(({ id }) => {
        const config = opts.archipelagos[id];
        return config
          ? [{ config, options: { host, seed: regionOverrides(overrides, id).seed, channels: regionOverrides(overrides, id).channels } }]
          : [];
      }),
    });
  }

  // Recorded callsite frames: stand-in geometry for each slot's real placement in the host. Lagoon
  // only — in the host, the real callsite supplies the container.
  const frames = Object.values(opts.frames ?? {});
  if (frames.length) {
    const style = document.createElement('style');
    style.textContent = frames.join('\n');
    document.head.appendChild(style);
  }

  const root = document.getElementById(opts.mountId ?? 'lagoon-root');
  if (!root) throw new Error(`lagoon: no #${opts.mountId ?? 'lagoon-root'} element to mount into`);

  const ids = stations.map((s) => s.id);
  // A build-time target wins over the remembered selection: it is what the artifact was published
  // FOR, and a stale localStorage entry from a different region should not override it.
  const targeted = (opts.target ?? '').startsWith('archipelago:') ? (opts.target ?? '').slice('archipelago:'.length) : '';
  let current = targeted || localStorage.getItem(STORAGE_KEY) || '';
  if (!ids.includes(current)) current = ids[0] ?? '';

  // A REQUESTED FLOW CHOOSES THE STATION. `?flow=<name>` is an address for a state, and a state
  // belongs to exactly one region — making the visitor also know (and type) which region declares it
  // would be asking for the one thing the catalogue already knows.
  publishStates(
    opts.evidence,
    stations.map((s) => ({ id: s.id, label: s.label })),
    dockStates(dockGraph(opts.archipelagos as never)).map((d) => ({
      region: d.view,
      state: `${d.view}.dock.${d.host}.${d.dock}`,
      slot: d.slot,
      claimant: d.claimant,
    })),
  );
  exposeChart(opts.evidence);
  const request = readStateRequest();
  let flowRegion: string | undefined;
  // Mutable so `onFlow` (switching flows FROM the dock, no reload) can move these forward — unlike
  // `request`, which is only ever what the URL said at load. `activeFlowName` and
  // `applyRequestedFlow` read these, never `request.flow`/`request.step` directly, so both the
  // address that opened this page and a later click in the dock resolve through one path.
  let currentFlowName: string | null = request.flow;
  let currentFlowStep: number | null = request.step;
  // A SCREEN's flow (`?screen=<id>&flow=<name>`) is the screen's, played once it is open (below).
  const screenAddressed = new URLSearchParams(location.search).has('screen');
  if (request.flow && !screenAddressed) {
    const resolved = resolveFlowRegion(opts.evidence, request);
    if ('region' in resolved && ids.includes(resolved.region)) flowRegion = resolved.region;
    else {
      reportState({
        ok: false,
        target: 'this lagoon',
        kind: 'flow',
        ...('region' in resolved
          ? { error: `region "${resolved.region}" is not in this lagoon`, available: ids }
          : { error: resolved.error, available: resolved.available }),
      });
    }
  }
  if (flowRegion) current = flowRegion;
  // `?region=<id>` on its own opens that station — the same address, minus the state.
  else if (request.region && ids.includes(request.region)) current = request.region;

  // AN ISLAND, ADDRESSED — `?target=island:<tag>`, optionally `&scenario=<name>`.
  //
  // Not a station, and deliberately not "the region that declares it, seeded". An island can be
  // standalone — in no region at all, which is a permanent and legitimate state — and for one that
  // IS in a region, a scenario is authored against the island's own prop names while the region
  // binds different ones. Seeding a region with them puts keys in the store nothing reads and shows
  // the region's ordinary state under the scenario's name. So this mounts the island alone, through
  // the same synthesised one-slot config `motu island verify` drives, inside the gallery's chrome:
  // what a human looks at is what was verified.
  //
  // `?screen=` asks for something else, and a target the build carries does not outrank the address: a
  // check's pooled server is booted for the first island, and every screen opened as that island.
  const wantedIsland = islandTag(readTarget() ?? (screenAddressed ? '' : opts.target));
  let island: { tag: string; seed?: Record<string, unknown> } | undefined;
  // A REFUSAL MOUNTS NOTHING. The banner alone is not the refusal: leaving the first region on screen
  // under it is the substitution being refused, and a screenshot of it looks like a working lagoon.
  let refused = false;
  // STATES BY ADDRESS — `?state=<region>.flow.<name>[@step]` / `<region>.scenario.<island>.<name>`, one per
  // region (lagoon-player). Resolved BEFORE anything mounts: a state that names nothing refuses the
  // whole view, as every other lagoon address does, rather than showing the view without it.
  let requestedStates: StateRef[] = [];
  // COMPOSED DOCK STATES — `<region>.dock.<host>.<dock>`. Not store states: they decide what the view
  // MOUNTS (the dock's region loaded in place, or the claimant's island as a guest), so they are kept
  // apart from `requestedStates`, applied by `mount`, and stay in the address while their region does.
  let composedDocks: DockStateRef[] = [];
  {
    const raw = new URLSearchParams(location.search).getAll('state');
    const all = raw.map(parseStateParam);
    composedDocks = all.filter((r): r is DockStateRef => !('error' in r) && r.kind === 'dock');
    // A FLOW DECLARED IN A DOCK STATE (`dock: 'quay.quay-aside'`) opens in it: its steps assert where
    // the docked island is, and replaying them over the uncomposed region shows a state nobody declared.
    const flowDock = currentFlowName && flowRegion
      ? (pickState(opts.evidence?.flows?.[flowRegion], currentFlowName) as { dock?: string } | null)?.dock
      : undefined;
    if (flowDock && flowRegion && flowDock.includes('.')) {
      const [host, dock] = [flowDock.slice(0, flowDock.indexOf('.')), flowDock.slice(flowDock.indexOf('.') + 1)];
      if (!composedDocks.some((d) => d.region === flowRegion && d.host === host && d.dock === dock)) {
        composedDocks.push({ region: flowRegion, kind: 'dock', host, dock, name: flowDock });
      }
    }
    const parsed = all.filter((r) => 'error' in r || r.kind !== 'dock');
    const bad = [
      ...parsed.map((r, i) => ('error' in r ? r.error : resolveStateRef(r, opts.evidence) ? `"${raw[i]}": ${resolveStateRef(r, opts.evidence)}` : null)),
      ...composedDocks.map((r) => {
        const why = resolveDockState(r, opts.archipelagos);
        return why ? `"${formatStateParam(r)}": ${why}` : null;
      }),
    ].filter((e): e is string => !!e);
    const regions = parsed.filter((r): r is StateRef => !('error' in r)).map((r) => r.region);
    const twice = regions.filter((r, i) => regions.indexOf(r) !== i);
    if (twice.length) bad.push(`one state per region — ${[...new Set(twice)].join(', ')} named more than once`);
    if (bad.length) {
      reportState({ ok: false, target: 'this lagoon', kind: 'none', error: bad.join(' · ') });
      refused = true;
    } else requestedStates = parsed as StateRef[];
  }
  // WORLDS — `?world=<id>`, and a flow's own `world`. Resolved BEFORE anything mounts, so the first
  // render is already that world's (its channels are built with the world's args). A world that names
  // nothing refuses the view, as every other lagoon address does. An addressed flow brings its own
  // world: the flow was written against it, and showing it in another one is a state nobody declared.
  installWorlds((overrides as { worlds?: Worlds }).worlds);
  {
    const q = new URLSearchParams(location.search);
    const asked = q.get('world');
    const flowWorld = currentFlowName && flowRegion
      ? (pickState(opts.evidence?.flows?.[flowRegion], currentFlowName) as { world?: string } | null)?.world
      : undefined;
    const wanted = flowWorld ?? asked;
    if (asked && flowWorld && asked !== flowWorld) {
      reportState({ ok: false, target: 'this lagoon', kind: 'none', error: `world "${asked}" asked, but the flow "${currentFlowName}" runs in world "${flowWorld}"` });
      refused = true;
    } else if (wanted && !worldExists(wanted)) {
      reportState({ ok: false, target: 'this lagoon', kind: 'none', error: `no world "${wanted}"`, available: [DEFAULT_WORLD, ...declaredWorlds()] });
      refused = true;
    } else if (wanted) {
      setWorld(wanted);
      // The element path defined every region's store above, with the DEFAULT world's channels.
      rebuildRegionsForWorld();
    }
  }

  /**
   * Give every region a fresh store built with the active world's answers. A region's channels are
   * installed when its store is CREATED, and both paths keep a registered store (the provider reuses
   * it; the element path defines them all at boot) — so without this a world change re-rendered the
   * same store, fed by the same default port. Measured on the demo: the slow world's port was never
   * created at all.
   */
  function rebuildRegionsForWorld(): void {
    for (const { id } of stations) {
      const config = opts.archipelagos[id];
      if (!config) continue;
      disposeArchipelago(id);
      if (!react) {
        const ov = regionOverrides(overrides, id);
        defineArchipelago(config, { host, seed: ov.seed, channels: ov.channels });
      }
    }
  }
  /** The island scenario currently showing. Not read off `request`: that is only ever what the URL
   *  said at LOAD, and switching in place has to move it. */
  let currentScenario: string | null = null;
  if (wantedIsland && !opts.elements.some((e) => e.tag === wantedIsland)) {
    reportState({
      ok: false,
      target: `island:${wantedIsland}`,
      kind: request.scenario ? 'scenario' : 'none',
      error: `no island "${wantedIsland}" in this lagoon`,
      available: opts.elements.map((e) => e.tag),
    });
    refused = true;
  } else if (wantedIsland && request.scenario) {
    const wanted = resolveIslandScenario(opts.evidence?.scenarios, wantedIsland, request.scenario);
    reportState(wanted.outcome);
    // AN UNRESOLVABLE STATE MUST NOT RENDER SOMETHING ELSE. The focused entry refuses to mount on a
    // scenario it could not resolve; this entry has to refuse identically, or the same address means
    // "refused" on one and "here is some other state" on the other.
    if (wanted.outcome.ok) {
      island = { tag: wantedIsland, seed: wanted.seed };
      // What the URL asked for IS what is showing, at this one moment. From here `openScenario` owns it.
      currentScenario = wanted.outcome.name ?? request.scenario;
    } else refused = true;
  } else if (wantedIsland) {
    reportState({ ok: true, target: `island:${wantedIsland}`, kind: 'none' });
    island = { tag: wantedIsland };
  } else if (request.scenario) {
    reportState({
      ok: false,
      target: 'this lagoon',
      kind: 'scenario',
      error: `?scenario= addresses an ISLAND's state — name the island (target=island:x-…), or address a region with ?flow=`,
      available: Object.keys(opts.evidence?.scenarios ?? {}),
    });
    refused = true;
  }

  // THE URL WINS OVER THE REMEMBERED VIEW. Every other declared state here is an address, and a view
  // that could only be reached by clicking would be the one thing in the lagoon a person cannot hand
  // to someone else — including to the check that drives it.
  const requestedView = new URLSearchParams(location.search).get('view');
  let view: TideView =
    requestedView === 'page' || requestedView === 'mountpoints' || requestedView === 'region'
      ? (requestedView as TideView)
      : localStorage.getItem(VIEW_KEY) === 'mountpoints'
        ? 'mountpoints'
        : 'region';

  // A ROOT PROP FILLED BY ANOTHER REGION. The parent shows a placeholder; loading it in place mounts
  // the referenced region from ITS config with ITS overrides (seed, channels, providers), exactly as
  // its own station would — and a reference that cannot be honoured refuses rather than rendering
  // something else. The problems are the same `regionRefProblems` `motu archipelago verify` reports.
  const refProblems = regionRefProblems(regionRefGraph(opts.archipelagos));
  /** `load`: regions to load in place at once — the path a composed dock state needs. */
  const regionRefOptions = (load: ReadonlySet<string> = new Set()): RegionRefOptions => ({
    autoload: load.size ? (refId) => load.has(refId) : undefined,
    resolve: (refId) => {
      const config = opts.archipelagos[refId];
      if (!config) {
        return { ok: false, error: `no region "${refId}" in this lagoon (known: ${Object.keys(opts.archipelagos).join(', ')})` };
      }
      const cycle = refProblems.find((p) => p.kind === 'cycle' && p.path?.includes(refId));
      if (cycle) return { ok: false, error: cycle.message };
      const ov = regionOverrides(overrides, refId);
      const hostProps = typeof ov.hostProps === 'function' ? ov.hostProps({ ...ov.seed }) : ov.hostProps;
      const childOpts: ReactLagoonOptions = {
        elements: opts.elements,
        host,
        ...ov,
        hostProps,
        // The region view: it is loaded INTO an arrangement, and a grid of frames inside a page is not
        // what the page would show.
        view: 'region',
        regionRefs: regionRefOptions(load),
      };
      return { ok: true, loaded: { config, opts: childOpts } };
    },
    href: regionAddress,
    // In place, through the station switch, when the region is a station here; a full navigation to
    // its address otherwise (an excluded region still has one).
    open: (refId) => {
      if (ids.includes(refId)) onStation(refId);
      else location.assign(regionAddress(refId));
    },
    label: (refId) => stations.find((x) => x.id === refId)?.label ?? refId,
  });

  // ---------------------------------------------------------------- screens (experimental) ----
  const screens = opts.screens ?? overrides.screens ?? [];
  const SCREEN = 'screen:';
  const screenStations = screens.map((sc) => ({ id: SCREEN + sc.id, label: `\u25A3 ${sc.label ?? sc.id}` }));
  // THE SCREENS' FLOWS AND RECIPES, baked by the build (lib/screen-evidence.mjs): each screen's flows,
  // and around a native app's snapshot the recipe that makes it and those that start from it.
  const screenEv: ScreenEvidence | null = typeof __MOTU_SCREEN_EVIDENCE__ !== 'undefined' ? __MOTU_SCREEN_EVIDENCE__ : null;
  const screenStatesOf = (id: string): ScreenStates => {
    const snapshot = screenEv?.snapshots?.[id];
    const native = !!screenEv && snapshot !== undefined;
    return {
      flows: (screenEv?.flows?.[id] ?? []).map((f) => ({ name: f.name, steps: f.steps.length })),
      ...(native ? { snapshot: snapshot ?? null } : {}),
      reachedBy: native && snapshot ? screenEv!.recipes.find((r) => r.name === snapshot) ?? null : null,
      leadsTo: native ? screenEv!.recipes.filter((r) => (r.from ?? null) === (snapshot ?? null)) : [],
    };
  };
  if (typeof window !== 'undefined' && window.__motuLagoonStates) {
    window.__motuLagoonStates.screens = Object.fromEntries(screens.map((sc) => [SCREEN + sc.id, screenStatesOf(sc.id)]));
  }
  /** The screen flow playing or played on the screen on view, and the recipe last played there. */
  type ScreenRun = { flow: string; step: number; of: number; ok: boolean | null; error: string | null };
  type RecipeRun = { name: string; ok: boolean | null; error: string | null; screens: string[] };
  let screenRun: ScreenRun | null = null;
  let recipeRun: RecipeRun | null = null;

  /**
   * PLAY A SCREEN FLOW, from the screen as it opens: the screen is opened again first (an app screen
   * gets a phone of its own, started from its snapshot), then each step runs as `motu screen verify`
   * runs it. Null: the screen as it opens, nothing played.
   */
  async function playScreenFlow(name: string | null): Promise<void> {
    const id = current.slice(SCREEN.length);
    const sc = screens.find((x) => x.id === id);
    const url = new URL(location.href);
    if (name) url.searchParams.set('flow', name);
    else url.searchParams.delete('flow');
    history.replaceState(null, '', url);
    const flow = name ? screenEv?.flows?.[id]?.find((f) => f.name === name) : null;
    if (name && !flow) {
      reportState({ ok: false, target: current, kind: 'flow', name, error: `screen "${id}" declares no flow "${name}"`, available: (screenEv?.flows?.[id] ?? []).map((f) => f.name) });
      return;
    }
    const run: ScreenRun | null = (screenRun = flow ? { flow: flow.name, step: 0, of: flow.steps.length, ok: null, error: null } : null);
    recipeRun = null;
    shownFlow = name;
    if (sc) {
      unmountScreen(root!);
      openScreen(lastScreenPath ?? sc.example ?? sc.path);
      // openScreen forgets the flow on view, and writes the screen's own address: this flow is on view.
      shownFlow = name;
      if (name) {
        const again = new URL(location.href);
        again.searchParams.set('flow', name);
        history.replaceState(null, '', again);
      }
    }
    controlChanged();
    if (!flow || !run) return;
    for (const [i, st] of flow.steps.entries()) {
      if (screenRun !== run) return; // another flow, or the screen as it opens, was asked for meanwhile
      run.step = i + 1;
      controlChanged();
      const r = await runScreenStep(st as ScreenStep, (path) => openScreen(path));
      if (screenRun !== run) return;
      const bad = r.error ?? (r.mismatches?.length ? r.mismatches.map((m) => `${m.key}: expected ${String(m.expected)}, saw ${String(m.actual).slice(0, 160)}`).join('; ') : null);
      if (bad) {
        run.ok = false;
        run.error = `step ${i + 1}: ${bad}`;
        reportState({ ok: false, target: current, kind: 'flow', name: flow.name, applied: i, of: run.of, error: run.error ?? undefined });
        controlChanged();
        return;
      }
    }
    run.ok = true;
    reportState({ ok: true, target: current, kind: 'flow', name: flow.name, applied: run.of, of: run.of });
    controlChanged();
  }

  /** The app screen on view (native-islands' element), wherever it is drawn. */
  const nativeScreen = (): { playRecipe?: (name: string) => Promise<{ ok: boolean; error?: string }> } | null => {
    const roots: (Document | ShadowRoot)[] = [document];
    for (let i = 0; i < roots.length; i++) {
      const hit = roots[i]!.querySelector('[data-motu-native-screen][app]');
      if (hit) return hit as never;
      for (const el of roots[i]!.querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot);
    }
    return null;
  };

  /**
   * PLAY A RECIPE on the app on view: the renderer hub runs it, params and all, on this page's own phone
   * (`/__hub/play`), through the app's lab — so the screen shows the app walking to the recipe's state.
   */
  async function playRecipe(name: string): Promise<void> {
    const recipe = screenEv?.recipes.find((r) => r.name === name);
    const screensOf = recipe?.screens ?? [];
    const el = nativeScreen();
    if (!recipe || !el?.playRecipe) {
      recipeRun = { name, ok: false, error: !recipe ? `no recipe "${name}"` : 'no app screen is on view to play it on', screens: screensOf };
      controlChanged();
      return;
    }
    const run: RecipeRun = (recipeRun = { name, ok: null, error: null, screens: screensOf });
    // The app leaves the state its address names: no flow is on view any more, and the state says so.
    screenRun = null;
    shownFlow = null;
    const url = new URL(location.href);
    url.searchParams.delete('flow');
    history.replaceState(null, '', url);
    controlChanged();
    const r = await el.playRecipe(name).catch((e: Error) => ({ ok: false, error: e.message }));
    if (recipeRun !== run) return;
    run.ok = r.ok;
    run.error = r.ok ? null : (r.error ?? 'the recipe did not hold');
    reportState({ ok: r.ok, target: current, kind: 'recipe', name, ...(run.error ? { error: run.error } : {}) });
    controlChanged();
  }

  /** The path the screen on view was opened at, so a world change can reopen the same one. */
  let lastScreenPath: string | null = null;
  // A WORLD CHANGE REBUILDS WHAT IS ON SCREEN: the regions' channels are reinstalled with the new
  // world's args (and its seed and wire applied), which only a fresh mount does. The address follows,
  // so the state can be shared.
  onWorldChange((w) => {
    const url = new URL(location.href);
    if (w === DEFAULT_WORLD) url.searchParams.delete('world');
    else url.searchParams.set('world', w);
    history.replaceState(null, '', url);
    rebuildRegionsForWorld();
    // A HARD REMOUNT of the screen. `rebuildRegionsForWorld` has just disposed every region's store,
    // and reopening the same layout reconciles IN PLACE (a screen's soft navigation) — so the islands
    // stayed bound to the stores just thrown away, nothing was registered as mounted, and the next
    // flow played on the screen refused with "no island mounted under slot". Taking the screen down
    // first is what makes its regions start again from the new world.
    if (current.startsWith(SCREEN) && lastScreenPath) {
      unmountScreen(root!);
      openScreen(lastScreenPath);
    }
    else if (current) mount(current);
    controlChanged();
  });

  /** Open the screen that serves `path`, and make the address say so. */
  function openScreen(path: string): void {
    lastScreenPath = path;
    const opened = mountScreen(root!, path, {
      elements: opts.elements,
      css: opts.css,
      overrides,
      screens,
      host,
      // A region on a screen that REFERENCES another region resolves it the way its station does.
      regionRefs: regionRefOptions(),
      onNavigated: (sc, to) => {
        // THE SCREEN ON VIEW IS THE ONE NAVIGATED TO. A world change reopens `lastScreenPath`; left at
        // the path the lagoon OPENED on, a flow with its own world, played on a screen reached by
        // clicking through the app, threw the view back to the first screen and refused as "not mounted".
        lastScreenPath = to;
        current = SCREEN + sc.id;
        writeScreenAddress(sc, to);
        controlChanged();
      },
    });
    const hit = matchScreen(screens, path);
    current = hit ? SCREEN + hit.screen.id : current;
    if (hit) writeScreenAddress(hit.screen, path);
    island = undefined;
    shownFlow = null;
    reportState(
      opened
        ? { ok: true, target: `screen:${hit!.screen.id}`, kind: 'none' }
        : hit
          ? { ok: false, target: `screen:${hit.screen.id}`, kind: 'none', error: `screen "${hit.screen.id}" refuses ${path}: ${String(hit.screen.accepts?.(hit.params))}`, available: [hit.screen.example ?? hit.screen.path] }
          : { ok: false, target: 'this lagoon', kind: 'none', error: `no declared screen serves ${path}`, available: screens.map((x) => x.path) },
    );
    controlChanged();
    if (opened && requestedStates.length) void applyRequestedStates();
  }

  function writeScreenAddress(sc: ScreenConfig, path: string): void {
    const url = new URL(location.href);
    for (const k of ['region', 'flow', 'step', 'target', 'scenario', 'view']) url.searchParams.delete(k);
    url.searchParams.set('screen', sc.id);
    if (path !== sc.path) url.searchParams.set('path', path);
    else url.searchParams.delete('path');
    history.replaceState(null, '', url);
    // A region that STAYED across the navigation (the sidebar) keeps its state, and the address says so.
    writeStateAddress();
  }

  /** The element path's remount subscription for the region on screen — replaced with each mount. */
  let elementRemount: (() => void) | undefined;

  function mount(id: string): void {
    // Leaving island mode: a region's own errors are not the last lone island's.
    stopWatchingIsland?.();
    stopWatchingIsland = undefined;
    if (!id) return;
    if (id.startsWith(SCREEN)) {
      const sc = screens.find((x) => SCREEN + x.id === id);
      if (sc) openScreen(sc.example ?? sc.path);
      return;
    }
    // A screen may be showing in this container — take it down before a region takes its place.
    unmountScreen(root!);
    current = id;
    localStorage.setItem(STORAGE_KEY, id);
    // Changing region leaves whatever flow was showing behind with the region that had it.
    shownFlow = activeFlowName(id);
    // A host rendering this lagoon's chrome from outside follows the same changes the in-page panel
    // does, and finds out the same way: by being told, not by polling the DOM for what changed.
    controlChanged();

    if (react) {
      const ov = regionOverrides(overrides, id);
      // The requested flow's own seed — resolved here, synchronously, so a root prop DERIVED from it
      // (`hostProps`'s function form) lands on THIS mount rather than waiting for `applyRequestedFlow`
      // below, which only ever writes to the store. See that field's doc comment for why some root
      // props (an ownership flag, a role) cannot be demoed by a store write alone.
      const activeFlow = currentFlowName && flowRegion === id ? pickState(opts.evidence?.flows?.[id], currentFlowName) : null;
      const hostProps = typeof ov.hostProps === 'function' ? ov.hostProps({ ...ov.seed, ...activeFlow?.seed }) : ov.hostProps;
      // A COMPOSED DOCK STATE for this region: load the dock's region on the way (claimant's view), or
      // mount the claimant's island as a guest (host's view). Other regions' compositions are left.
      composedDocks = composedDocks.filter((d) => d.region === id);
      const load = new Set<string>();
      const guests: DockGuest[] = [];
      const waits: { ref: DockStateRef; slot: string; claimant: string }[] = [];
      for (const ref of composedDocks) {
        const comp = dockComposition(ref, opts.archipelagos);
        if (!comp) continue;
        comp.load.forEach((x) => load.add(x));
        for (const g of comp.guests) {
          const gov = regionOverrides(overrides, g.region);
          const gHostProps = typeof gov.hostProps === 'function' ? gov.hostProps({ ...gov.seed }) : gov.hostProps;
          guests.push({ config: opts.archipelagos[g.region]!, claim: g.claim, opts: { elements: opts.elements, host, ...gov, hostProps: gHostProps, view: 'region' } });
        }
        waits.push({ ref, slot: comp.slot, claimant: comp.claimant });
      }
      // Same path the host application and `motu island verify` use, so the surface a human judges
      // here is the one that ships and the one that was verified.
      mountReactLagoon(root, opts.archipelagos[id]!, {
        elements: opts.elements,
        host,
        ...ov,
        hostProps,
        view,
        regionRefs: regionRefOptions(load),
        ...(guests.length ? { dockGuests: guests } : {}),
      });
      // SAID ONLY ONCE THE ISLAND IS IN THE DOCK — placement, not "the view mounted".
      if (waits.length) void reportDocks(waits);
      // A region offers `page` only when it declares one. Computed per region, on every mount, because
      // the answer changes with the station and a stale control is worse than no control.
      tide.setViews(ov.page ? ['region', 'mountpoints', 'page'] : ['region', 'mountpoints']);
      // AND FALL BACK RATHER THAN SHOW AN EMPTY FRAME. Switching to a region with no page while the
      // page view is active would render the "no page declared" placeholder and look like a failure.
      if (view === 'page' && !ov.page) view = 'region';
      tide.setActive(current, view);
      tide.setFlows(flowsOf(id), activeFlowName(id));
      applyRequestedFlow(id);
      if (requestedStates.length) void applyRequestedStates();
      return;
    }

    // The custom-element path has no application page module to render — see `lagoon-bootstrap`.
    tide.setViews(['region', 'mountpoints']);
    if (view === 'page') view = 'region';
    root!.replaceChildren();
    const el = document.createElement('motu-archipelago');
    el.setAttribute('name', id);
    // 'mountpoints' frames each slot separately (islands placed individually across the host);
    // 'region' renders the archipelago's own layout.
    if (view === 'mountpoints') el.setAttribute('view', 'mountpoints');
    root!.appendChild(el);

    // THE SAME HARNESS `defineLagoon` INSTALLS, for the same reason — and this is the entry that
    // needed it most.
    //
    // `defineLagoon` (the focused entry `motu island verify` drives) has installed this since region
    // flows stopped being React-only. The GALLERY's element branch never did: it built
    // <motu-archipelago> by hand, so `window.__motuLagoon` stayed absent and `replayFlow` — which
    // asks for it by name — refused every flow with "this lagoon mounts islands as elements;
    // replaying a flow needs the React mount path". On an ocean host that made region flows
    // unreachable from the one entry a person actually opens, and from every check driven through it:
    // `region-flow` reported each step's assertion against a region nothing had stimulated, so a
    // REGION THAT COULD NOT BE DRIVEN LOOKED LIKE A REGION WHOSE COUPLINGS WERE BROKEN. That is the
    // worst shape a failure can take — it names the application when the harness is what is missing.
    //
    // Per mount rather than once: the gallery switches stations, `lagoonHarness` closes over one
    // config, and a stale handle would drive the region the viewer just left. Installed AFTER the
    // element is in the DOM so `emit`'s mounted-island check sees this region's islands, and before
    // `applyRequestedFlow` so a `?flow=` in the URL replays against a seam that exists.
    //
    // `emit` is the capability that cannot live on the element: <motu-archipelago> exposes `provide`
    // and `reset`, and firing a declared output needs the config, the store and the mounted-island
    // registry together. Nothing about that is React's — which is exactly why the harness is the
    // right home for it and the mount path is not.
    //
    // NO `remount`, deliberately, as on the other element path: teardown here is re-inserting the
    // <motu-island> markers, which `provideScenario` does by hand precisely while `remount` is
    // absent. `provideScenario` also prefers the element's own seam when it has one, so scenarios
    // keep the behaviour they have today and only flows gain a seam.
    if (typeof window !== 'undefined') {
      const mountedConfig = opts.archipelagos[id];
      if (mountedConfig) {
        window.__motuLagoon = lagoonHarness(mountedConfig, {
          seed: regionOverrides(overrides, id).seed,
          host,
        });
        // AND THE STATE PLAYER, which the React path tells from `regionTree`. Its remount is this path's
        // teardown — re-inserting the markers — so a scenario's seed is what the islands MOUNT with here too.
        registerLagoonRegion(mountedConfig, { seed: regionOverrides(overrides, id).seed, host });
        elementRemount?.();
        elementRemount = subscribeRegionRemount(id, () => {
          for (const m of root!.querySelectorAll('motu-island')) {
            const parent = m.parentNode;
            const next = m.nextSibling;
            parent?.removeChild(m);
            parent?.insertBefore(m, next);
          }
        });
      }
    }

    tide.setActive(current, view);
    tide.setFlows(flowsOf(id), activeFlowName(id));
    applyRequestedFlow(id);
    if (requestedStates.length) void applyRequestedStates();
  }

  /**
   * A lone island that THROWS while rendering leaves a blank frame — and the state report still said
   * `ok: true`, because the address resolved. Being handed a blank page while told it is the state you
   * named is the failure the refusal banner exists for, so a render error refuses the state the same
   * way an unknown name does. React reports an uncaught render error to `window`; listen while this
   * island is the one mounted.
   */
  let stopWatchingIsland: (() => void) | undefined;
  function watchIslandRender(tag: string): void {
    stopWatchingIsland?.();
    const onError = (e: ErrorEvent) => {
      const why = e.error instanceof Error ? e.error.message : String(e.message ?? e.error);
      reportState({
        ok: false,
        target: `island:${tag}`,
        kind: 'none',
        error: `<${tag}> threw while rendering, so this frame is not the state it names — ${why}`,
      });
    };
    window.addEventListener('error', onError);
    stopWatchingIsland = () => window.removeEventListener('error', onError);
  }

  /**
   * Mount the addressed island ALONE, in this page's chrome.
   *
   * The station list stays visible and nothing in it is lit: what is mounted is not a region, and
   * lighting the one that happens to declare this island would say otherwise. Picking a station from
   * the tide line leaves island mode, and drops the address with it.
   */
  function mountIsland(open: { tag: string; seed?: Record<string, unknown> }): void {
    const target: LagoonTarget = { kind: 'island', tag: open.tag };
    const synthesised = lagoonArchipelagoConfig(target, { elements: opts.elements, seed: open.seed });
    // Every lone island mounts under one synthesised id, and the provider reuses a registered store —
    // so switching island or scenario in place showed the new island over the LAST one's state. The
    // same fault the focused entry had (lagoon-bootstrap `render`); the same fix.
    disposeArchipelago(synthesised.id);
    // THE REGION'S OVERRIDES, read for a lone island too. An island that needs the application's own
    // store, router or container cannot render without the region's `providers`, and one that asks the
    // backend needs the region's `wire` — which `regionOverrides` installs as it resolves. The focused
    // entry (`island verify`) always read them; this mount read none, so on shlink every island opened
    // alone rendered blank while every check that drives the focused entry stayed green. The third time
    // the two entries disagreed about a field — see `regionOverrides`'s own comment.
    const owners = Object.entries(opts.archipelagos ?? {}).filter(([, cfg]) => cfg.islands?.some((i) => i.element === open.tag));
    const ov = owners.length === 1 ? regionOverrides(overrides, owners[0]![0]) : {};
    // A NAMED SCENARIO IS THE ISLAND'S WHOLE WORLD: the region's channels still run, but may not
    // overwrite a key the scenario seeded — the focused entry's rule (`pinRegionKeys`), set or cleared.
    pinRegionKeys(synthesised.id, open.seed ? Object.keys(open.seed) : []);
    if (react) {
      watchIslandRender(open.tag);
      mountReactLagoon(root, synthesised, {
        elements: opts.elements,
        host,
        seed: open.seed ?? {},
        channels: ov.channels,
        providers: ov.providers,
        view,
      });
    } else {
      root!.replaceChildren();
      root!.appendChild(
        defineLagoon(target, {
          elements: opts.elements,
          css: opts.css,
          defaultTheme: config.defaultTheme ?? 'motu',
          host,
          seed: open.seed,
        }),
      );
    }
    // Nothing in the station list is lit — this is not a region — so the bar carries the address
    // instead, and the bay stays there to leave by.
    const state = window.__motuLagoonState;
    tide.setActive('', view, state?.name ? `${open.tag} · ${state.name}` : open.tag);
    tide.setFlows([], null);
  }

  /**
   * Drive the mounted region to the requested flow's state — on EVERY mount of the region that
   * declares it, because switching view (or station and back) re-mounts and the state a flow reached
   * does not survive that. Mounting any OTHER region records that no state is applied rather than
   * leaving the previous verdict standing, which would outlive the region it described.
   */
  /** Play a requested island scenario's interactions, and say how far they got. */
  async function applyRequestedInteractions(tag: string, name?: string | null, step?: number | null): Promise<void> {
    // Named explicitly when switching in place; falling back to the URL only for the boot path, which
    // is the one moment `request` IS the truth.
    const wanted = name === undefined ? request.scenario : name;
    if (!wanted) return;
    const found = pickState(opts.evidence?.scenarios?.[tag], wanted);
    // No interactions means the seed already IS the state — `resolveIslandScenario` reported it, and
    // overwriting a correct outcome with a second one would only lose the name it resolved.
    if (!hasPostMount(found)) return;
    tide.setFlowOutcome('running…');
    const outcome = await replayInteractions(found!, step === undefined ? request.step : step);
    reportState({ ...outcome, target: `island:${tag}` });
    tide.setFlowOutcome(
      outcome.ok ? `played ${outcome.applied}/${outcome.of} interaction(s)` : (outcome.error ?? 'could not run'),
      outcome.ok,
    );
  }

  /**
   * The PLAIN region view, reported — `{ kind: 'region', name, view, slots, docks }` — when nothing
   * else on this mount will report a state (no flow of this region, no `state=` waiting, no composed
   * dock). Reported only if nothing else reported in the meantime: a state played while the islands
   * were mounting is the newer truth and is not overwritten.
   */
  function reportPlainRegion(id: string): void {
    // A verdict about ANOTHER target must not outlive it while this one mounts: cleared at once, as it
    // always was ("no state is applied"), and replaced by the region's own outcome below.
    const prior = window.__motuLagoonState;
    if (prior && prior.target !== `archipelago:${id}`) reportState({ ok: true, target: `archipelago:${id}`, kind: 'none' });
    if (requestedStates.length || composedDocks.some((d) => d.region === id)) return;
    const config = opts.archipelagos[id];
    if (!config) return;
    const before = window.__motuLagoonState;
    const mountedView = view;
    void awaitRegionView(config, mountedView).then((outcome) => {
      if (current !== id || window.__motuLagoonState !== before) return;
      reportState(outcome);
    });
  }

  function applyRequestedFlow(id: string): void {
    if (!currentFlowName || !flowRegion || id !== flowRegion) {
      reportPlainRegion(id);
      return;
    }
    const flow = pickState(opts.evidence?.flows?.[id], currentFlowName);
    if (!flow) return; // reported at boot, with the whole catalogue
    tide.setFlowOutcome('running…');
    // Through the state player, so the region's state is RECORDED (the dock lights it) — `fresh`,
    // because `mount` has just built the region from its seed and a reset would only restart sources.
    void playState({ region: id, kind: 'flow', name: flow.name ?? currentFlowName, step: currentFlowStep }, opts.evidence, { fresh: true }).then((outcome) => {
      if (outcome.superseded) return; // another state was asked for: it reports
      reportState({ ...outcome, target: `archipelago:${id}` });
      tide.setFlowOutcome(
        outcome.ok ? `applied ${outcome.applied}/${outcome.of} step(s)` : (outcome.error ?? 'could not run'),
        outcome.ok,
      );
    });
  }

  // The lens mounts BEFORE the chrome — it restores its own open state, so it remembers being on
  // across a reload. No chip in the toolbar: the lens draws its own tab on the edge of its panel, so
  // opening and closing happen in one place instead of from inside a popup that closes behind it.
  const lens = opts.debug === false ? undefined : opts.lens;
  // NO CHIP AND NO TAB, and now no rig pill either — so nothing opens the lens on purpose any more.
  //
  // That is the intent rather than an oversight. The layer is a MEANS: the crosshair opens it to aim
  // with and closes it once it has picked, and Coupling opens it to draw on. A switch for something
  // that turns itself on and off is a pressed-looking control that says nothing about the region.
  // If a manual way back in is ever wanted, it is `tab: true` here — the overlay's own edge tab —
  // rather than a third trigger somewhere else.
  //
  // The LAYER it toggles stays. Outlines, wires and hit-testing measure the host's live DOM and only
  // mean anything drawn over the running page — the one part of the lens a sidebar cannot be.
  lens?.mount({ chip: false, tab: false });

  /**
   * Which row the panel should light, given what the URL asked for.
   *
   * RESOLVED, not compared: an address carries the slug (`a-good-password-…`) and the rows carry the
   * declared name, so comparing the two strings lit nothing when a flow was opened from its own URL —
   * the state was applied and the panel said no state was.
   */
  const activeFlowName = (id: string): string | null => {
    if (!currentFlowName || id !== flowRegion) return null;
    const flow = pickState(opts.evidence?.flows?.[id], currentFlowName);
    return flow?.name ?? null;
  };

  /** The flows the mounted region declares, for the panel to list. */
  const flowsOf = (id: string): TideFlow[] =>
    (opts.evidence?.flows?.[id] ?? []).map((f, i) => ({
      name: f.name ?? `#${i + 1}`,
      steps: (f.steps ?? []).length,
    }));

  /**
   * THE CONTROL SURFACE, so the chrome does not have to live in here.
   *
   * The catalogue (`__motuLagoonStates`) already says what this build can be opened in; this says how
   * to open it. Together they are everything a host needs to render the lagoon's chrome OUTSIDE the
   * artifact — which is the point: the dock is bundled into every published page today, so changing
   * it means republishing every lagoon, and it overlays an application it is only supposed to be
   * looking at.
   *
   * DRIVEN, NOT NAVIGATED. The alternative is for a host to reload the frame with `?region=…&flow=…`,
   * which works and is what the addresses are for — but it is a full reload of an artifact that can
   * be 19 MB, per click. These are the same handlers the in-page dock calls, so a host driving them
   * gets exactly what pressing the dock gets, including the URL rewrite that keeps the address
   * pasteable.
   *
   * Installed on `window` rather than passed anywhere, because the consumer is in another document.
   */
  /** What the page last pointed at, for the dock: a region (its chip), or an island on a screen. */
  let focus: { region: string; island: string | null; n: number } | null = null;
  let focusN = 0;
  function focusOn(region: string, islandTag: string | null): void {
    focus = { region, island: islandTag, n: ++focusN };
    controlChanged();
  }

  /**
   * POINT AT A REGION ON A SCREEN and it says what it can be put in.
   *
   * A screen shows several regions at once and nothing on it said where one ends — or that its islands
   * have scenarios at all. Hovering draws the region's outline and a chip with its count of states;
   * pressing the chip opens the dock on them. Screens only: on a region's own station the whole page is
   * that region, and an outline around everything says nothing.
   */
  function installRegionHover(): void {
    if (typeof document === 'undefined') return;
    const box = document.createElement('div');
    box.setAttribute('data-motu-chrome', '');
    Object.assign(box.style, {
      position: 'fixed', pointerEvents: 'none', zIndex: '2147482000', display: 'none',
      border: '2px dashed var(--motu-primary, #2f5d8a)', borderRadius: '6px', boxSizing: 'border-box',
    });
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.setAttribute('data-motu-chrome', '');
    chip.setAttribute('data-motu-region-chip', '');
    Object.assign(chip.style, {
      position: 'fixed', zIndex: '2147482001', display: 'none', cursor: 'pointer',
      padding: '5px 10px', borderRadius: '999px', border: '0',
      background: 'var(--motu-primary, #2f5d8a)', color: 'var(--motu-on-primary, #fff)',
      font: '600 12px/1.2 system-ui, sans-serif', boxShadow: '0 4px 14px rgba(0,0,0,.25)',
    });
    document.body.append(box, chip);
    let shown: string | null = null;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      shown = null;
      box.style.display = 'none';
      chip.style.display = 'none';
    };
    const rectOf = (id: string): DOMRect | null => {
      let top = Infinity, left = Infinity, right = -Infinity, bottom = -Infinity;
      for (const w of document.querySelectorAll<HTMLElement>(`[data-motu-region="${CSS.escape(id)}"]`)) {
        // display:contents wrappers have no box of their own — their children do.
        for (const c of [w, ...Array.from(w.children)]) {
          const r = c.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          top = Math.min(top, r.top); left = Math.min(left, r.left);
          right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
        }
      }
      return top === Infinity ? null : new DOMRect(left, top, right - left, bottom - top);
    };
    const show = (id: string) => {
      clearTimeout(hideTimer);
      const r = rectOf(id);
      if (!r) return hide();
      Object.assign(box.style, { display: 'block', top: `${r.top - 4}px`, left: `${r.left - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
      if (shown !== id) {
        const s = statesFor([id], opts.evidence)[0];
        const scen = s ? s.islands.reduce((n, i) => n + i.scenarios.length, 0) : 0;
        const label = stations.find((x) => x.id === id)?.label ?? id;
        chip.textContent = `${label} · ${s?.flows.length ?? 0} flow${s?.flows.length === 1 ? '' : 's'} · ${scen} scenario${scen === 1 ? '' : 's'}`;
        chip.onclick = () => {
          focusOn(id, null);
          hide();
        };
      }
      shown = id;
      chip.style.display = 'block';
      chip.style.top = `${Math.max(8, r.top + 6)}px`;
      chip.style.left = `${Math.max(8, Math.min(r.left + 6, window.innerWidth - chip.offsetWidth - 8))}px`;
    };
    document.addEventListener(
      'pointermove',
      (e) => {
        if (!current.startsWith(SCREEN) || e.pointerType === 'touch') return hide();
        const t = e.target as Element | null;
        if (!t || chip.contains(t)) return;
        const id = (t.closest?.('[data-motu-region]') as HTMLElement | null)?.dataset.motuRegion;
        if (!id || id === 'lagoon') {
          clearTimeout(hideTimer);
          hideTimer = setTimeout(hide, 250);
          return;
        }
        show(id);
      },
      { passive: true },
    );
    window.addEventListener('scroll', hide, { passive: true, capture: true });
  }
  installRegionHover();

  /** Every composed dock state on view, placed or refused — `window.__motuLagoonDocks`. */
  async function reportDocks(waits: { ref: DockStateRef; slot: string; claimant: string }[]): Promise<void> {
    const outcomes = [];
    for (const w of waits) outcomes.push(await awaitDockPlacement(w.ref, w.slot, w.claimant));
    (window as unknown as { __motuLagoonDocks?: unknown }).__motuLagoonDocks = outcomes;
    const failed = outcomes.find((o) => !o.ok);
    // Reported as THE state when it is the only one asked for, or when it failed — a composition that
    // did not happen must not hide under a flow that did.
    const others = requestedStates.length || (currentFlowName && flowRegion === current);
    if (failed) reportState(failed);
    else if (!others) reportState(outcomes[outcomes.length - 1]!);
    writeStateAddress();
  }

  /**
   * THE REGION THE APP IS SHOWING, on a screen whose layout is the running app (`nativeApp`). The app
   * moves itself — its own Activities, its own navigation — and says, after each request, which declared
   * composables it has on screen and with what arguments (`motu-app-composed`). A region is in view
   * when its ROOT is composed; its keys are the arguments its islands were called with, through each
   * island's `bind`. Nothing here decides where the app goes: it only names what the app already drew.
   */
  let follows: { region: string; keys: Record<string, unknown>; owners: Record<string, string> } | null = null;

  /** The regions in view: those mounted here, and on an app screen the one the app is showing. */
  function inView(): string[] {
    const mounted = regionsInView();
    return follows && current.startsWith(SCREEN) && !mounted.includes(follows.region) ? [...mounted, follows.region] : mounted;
  }

  function followApp(detail: { composed?: { target: string; tag: string | null; args: Record<string, unknown> }[] }): void {
    if (!current.startsWith(SCREEN)) return;
    const composed = detail.composed ?? [];
    const roots = new Set(composed.filter((c) => c.tag === null).map((c) => c.target));
    const region = Object.entries(opts.archipelagos).find(([, cfg]) => {
      const root = (cfg as { root?: unknown }).root;
      return isElementRoot(root) && !!root.attributes?.target && roots.has(root.attributes.target);
    })?.[0];
    let next: typeof follows = null;
    if (region) {
      const keys: Record<string, unknown> = {};
      // Who OWNS each key is the region's declaration, not where the value was read: a key an island
      // `writes` is that island's even though the app hands it back as an argument; the rest are host-fed.
      const owners: Record<string, string> = {};
      const islands = ((opts.archipelagos[region] as { islands?: readonly { slot?: string; element?: string; bind?: never; writes?: Record<string, string> }[] }).islands ?? []);
      for (const isl of islands) for (const key of Object.values(isl.writes ?? {})) owners[key] = isl.slot ?? isl.element ?? 'an island';
      for (const isl of islands) {
        const hit = composed.find((c) => c.tag !== null && c.tag === isl.element);
        if (!hit) continue;
        for (const [prop, key] of bindEntries(isl)) if (prop in hit.args) {
          keys[key] = hit.args[prop];
          owners[key] ??= 'host';
        }
      }
      for (const k of Object.keys(owners)) if (!(k in keys)) delete owners[k];
      next = { region, keys, owners };
    }
    if (JSON.stringify(next) === JSON.stringify(follows)) return;
    follows = next;
    const url = new URL(location.href);
    if (follows) url.searchParams.set('follow', follows.region);
    else url.searchParams.delete('follow');
    history.replaceState(null, '', url);
    controlChanged();
  }
  if (typeof document !== 'undefined') {
    // `follow` DESCRIBES what the running app shows; it does not address it. An app starts where it
    // starts (its launcher), so a `follow` carried in from a copied link is dropped until the app says.
    const opened = new URL(location.href);
    if (opened.searchParams.has('follow')) {
      opened.searchParams.delete('follow');
      history.replaceState(null, '', opened);
    }
    document.addEventListener('motu-app-composed', (e) => followApp((e as CustomEvent).detail ?? {}));
    document.addEventListener('motu-native-output', (e) => answeredByTheApp((e as CustomEvent).detail ?? {}));
  }

  /**
   * AN OUTPUT THE REGION DOES NOT ANSWER, on a region view of a native app. A region view mounts the
   * islands without the Activity around them, and where an output LEADS (Add expense starts the next
   * Activity) is that Activity's: motu declares none of it, so the tap goes nowhere here — as a web link
   * is inert outside a screen. Say so where the person looks, and offer the app, where the same tap
   * really navigates. Nothing here says where it leads; the app does, once it runs.
   */
  function answeredByTheApp(d: { tag?: string; event?: string; note?: (n: { text: string; action?: { label: string; run: () => void } }) => void }): void {
    if (!d.note || !d.tag || !d.event || current.startsWith(SCREEN)) return;
    const app = screens.find((sc) => isElementRoot(sc.layout) && 'app' in (sc.layout.attributes ?? {}));
    if (!app) return;
    const islands = (opts.archipelagos[current] as { islands?: readonly { element?: string; writes?: Record<string, string> }[] } | undefined)?.islands ?? [];
    const isl = islands.find((i) => i.element === d.tag);
    if (!isl || (isl.writes && d.event in isl.writes)) return;
    d.note({
      text: `“${d.event}” (${d.tag}): the app answers it, not the ${current} region — this view shows the region without the Activity around it.`,
      action: { label: 'Follow it in the app', run: () => { onStation(SCREEN + app.id); controlChanged(); } },
    });
  }

  /** The active states, as the address — after every change, and after a navigation keeps some. */
  function writeStateAddress(): void {
    const url = new URL(location.href);
    url.searchParams.delete('state');
    for (const d of composedDocks) if (d.region === current) url.searchParams.append('state', formatStateParam(d));
    const shown = inView();
    for (const a of activeStates()) {
      if (!shown.includes(a.ref.region)) continue;
      // The region view's own flow is already `flow=`; writing it twice would let the two disagree.
      if (!current.startsWith(SCREEN) && a.ref.kind === 'flow' && a.ref.region === current) continue;
      url.searchParams.append('state', formatStateParam(a.ref));
    }
    history.replaceState(null, '', url);
  }

  async function playRequested(input: StateRef | string): Promise<unknown> {
    const ref = typeof input === 'string' ? parseStateParam(input) : input;
    if ('error' in ref) {
      reportState({ ok: false, target: 'this lagoon', kind: 'none', error: ref.error });
      return ref;
    }
    // A state of the region the APP is showing: the app's own state is the app's, and a flow cannot be
    // seeded into it — so the region opens at its own station, where its keys are declared, and plays there.
    if (follows?.region === ref.region && !regionsInView().includes(ref.region)) {
      onStation(ref.region);
      // A whole flow is the station's own: `?region=<id>&flow=<name>`, as the dock plays it there.
      if (ref.kind === 'flow' && ref.step == null) return onFlow(ref.name);
      const until = Date.now() + 8000;
      while (!regionsInView().includes(ref.region) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    }
    const outcome = await playState(ref, opts.evidence);
    reportState(outcome);
    writeStateAddress();
    return outcome;
  }

  /** The states the ADDRESS asked for, once their regions are on screen. Once, at boot. */
  async function applyRequestedStates(): Promise<void> {
    const wanted = requestedStates;
    requestedStates = [];
    for (const ref of wanted) {
      const until = Date.now() + 8000;
      while (!regionsInView().includes(ref.region) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
      if (!regionsInView().includes(ref.region)) {
        reportState({ ok: false, target: `archipelago:${ref.region}`, kind: ref.kind, name: ref.name, error: `region "${ref.region}" is not on this view, so its state cannot be shown here` });
        return;
      }
      const outcome = await playState(ref, opts.evidence);
      reportState(outcome);
      if (!outcome.ok) return;
    }
    writeStateAddress();
  }
  subscribeStates(() => controlChanged());

  const publishControl = (): void => {
    (window as unknown as { __motuLagoonControl?: unknown }).__motuLagoonControl = {
      regions: () => [...screenStations, ...stations.map((x) => ({ id: x.id, label: x.label }))],
      // A screen flow's `navigate` step: open the screen that serves this path, as the app's own
      // router would. Refused out loud (`__motuLagoonState.ok: false`) when no screen serves it.
      openPath: (path: string) => openScreen(path),
      // WORLDS: which one is on, which exist, and switching (refused when the name resolves to nothing).
      world: () => currentWorld(),
      worlds: () => [DEFAULT_WORLD, ...declaredWorlds()].map((id) => ({ id, description: describeWorld(id) ?? null })),
      setWorld: (id: string) => setWorld(id),
      // `scenario` alongside `flow` for the same reason the dock needs both: an island target's
      // showing-state is its scenario, and without it the list could not light the current row.
      current: () => ({
        region: current,
        world: currentWorld(),
        view,
        island: island ?? null,
        flow: shownFlow,
        scenario: currentScenario,
        // What the page last pointed at — the dock opens on its states (`n` tells one pointing from the next).
        focus,
        // On an app screen: the region the running app is showing, and its keys as the app holds them.
        // `mounted` false: motu drew none of it — the app did, and nothing here seeded or fed it.
        follows: current.startsWith(SCREEN) && follows ? { ...follows, mounted: regionsInView().includes(follows.region) } : null,
      }),
      show: (id: string) => onStation(id),
      /** Open the dock on a region's states (and one island's scenarios, unfolded). */
      focusRegion: (region: string, islandTag?: string | null) => focusOn(region, islandTag ?? null),
      /**
       * EVERY STATE THE VIEW CAN BE PUT IN, by region — each region on screen, its flows, and the
       * scenarios of each island it places — plus which one each region is in now (one per region).
       * The same list on a screen, a region and a region referenced from another one.
       */
      states: () => ({
        regions: statesFor(inView(), opts.evidence),
        active: activeStates()
          .filter((a) => inView().includes(a.ref.region))
          .map((a) => ({ ...a.ref, claim: a.outcome.claim, forged: a.outcome.forged ?? [], applied: a.outcome.applied, of: a.outcome.of })),
      }),
      /** Put one region into one state — a `StateRef`, or its address form (`events.flow.full@2`). */
      playState: (ref: StateRef | string) => playRequested(ref),
      /**
       * CHART a region on screen: replay its flows, and say which what-ifs each one reaches. The
       * region is put back in the state it was in. The last chart is kept, per region, for this page.
       */
      chart: (region: string) => chartRegion(region, opts.evidence),
      chartOf: (region: string) => regionChart(region),
      /** Back to the region as this view seeds it. */
      clearState: (region: string) => {
        clearState(region);
        writeStateAddress();
        reportState({ ok: true, target: `archipelago:${region}`, kind: 'none' });
      },
      /**
       * WHICH VIEWS THIS REGION CAN OFFER — the dock draws one pill per entry.
       *
       * `page` exists only where the region declares one, so the list is per-region and recomputed on
       * read rather than captured: the dock asks after every change, and a pill for a view the current
       * station cannot render would open the "no page declared" placeholder and read as a failure.
       */
      views: () =>
        current.startsWith(SCREEN)
          ? ['region']
          : regionOverrides(overrides, current).page
            ? ['region', 'mountpoints', 'page']
            : ['region', 'mountpoints'],
      setView: (next: TideView) => onView(next),
      runFlow: (name: string | null) => (current.startsWith(SCREEN) ? void playScreenFlow(name) : onFlow(name)),
      /** On a screen: the flow playing or played, and the recipe last played on its app. */
      screenRun: () => (current.startsWith(SCREEN) ? { flow: screenRun, recipe: recipeRun } : null),
      /** Play a recipe on the app screen on view (the hub runs it on this page's phone). */
      playRecipe: (name: string) => playRecipe(name),
      /** One screen flow step, played in this page — what `motu screen verify` drives. */
      screenStep: (st: ScreenStep) => runScreenStep(st, (path) => openScreen(path)),
      /**
       * The mounted ISLAND's declared scenarios, and how to open one. Empty for a region target,
       * which has no scenarios — the dock hides the list rather than showing an empty one.
       */
      scenarios: () =>
        island
          ? (opts.evidence?.scenarios?.[island.tag] ?? []).map((sc, i) => ({
              name: sc.name ?? `#${i + 1}`,
              steps: (sc.interactions ?? []).length,
            }))
          : [],
      /**
       * NAVIGATES, where `runFlow` drives in place — and the difference is not laziness.
       *
       * A flow accumulates steps on a live region, so running one has to happen where it already is.
       * A scenario is a whole mount: its seed, a remount so a fetch-on-mount island re-reads it, and
       * now its interactions replayed. Re-entering through the ADDRESS runs exactly the boot path
       * that URL runs, so the dock cannot reach a state the address could not — and it leaves the
       * address in the bar, which is the point of making these reachable at all.
       */
      /**
       * Open a MOUNTED island on its own, which is how its scenarios become reachable at all.
       *
       * The islands pane could inspect what a region had mounted (props, writes, emits) and could not
       * OPEN one, so the only way onto an island target was to type `?target=island:<tag>` — and the
       * scenarios column only exists on an island target. The state list and the island list were
       * each half of a feature neither could finish. Clicking a region afterwards clears it
       * (`onStation`), so this is not a one-way door.
       */
      /**
       * The islands the CURRENT REGION declares — the picker's list, and deliberately not
       * `islands()`, which reports what is mounted right now.
       *
       * Scoping to one island unmounts the rest, so a picker built from the mounted set emptied the
       * moment it was used and took the way back out with it: nothing left to press again. Declared
       * membership does not move when the view narrows, so the list stays put and the scoped row
       * stays pressable.
       */
      regionIslands: () =>
        (opts.archipelagos?.[current]?.islands ?? []).map((i) => ({ slot: i.slot ?? i.element, tag: i.element })),
      openIsland: (tag: string) => {
        // A TOGGLE. Pressing the island you are already scoped to takes the scope off, because that
        // is what pressing a lit control means everywhere else in this panel — and without it the
        // only way back to the region was to pick one from the list, which is a different intent
        // (choose a region) wearing the same gesture (leave this island).
        if (island && island.tag === tag) {
          island = undefined;
          currentScenario = null;
          shownFlow = null;
          const back = new URL(location.href);
          back.searchParams.delete('target');
          back.searchParams.delete('scenario');
          back.searchParams.delete('step');
          history.replaceState(null, '', back.toString());
          reportState({ ok: true, target: `archipelago:${current}`, kind: 'none' });
          mount(current);
          controlChanged();
          return;
        }
        island = { tag };
        currentScenario = null;
        reportState({ ok: true, target: `island:${tag}`, kind: 'none' });
        mountIsland(island);
        const url = new URL(location.href);
        url.searchParams.set('target', `island:${tag}`);
        // Whatever was addressed belonged to the region being left behind.
        url.searchParams.delete('scenario');
        url.searchParams.delete('flow');
        url.searchParams.delete('step');
        history.replaceState(null, '', url.toString());
        controlChanged();
      },
      openScenario: (name: string | null) => {
        if (!island) return;
        const tag = island.tag;
        // IN PLACE, not a reload — and it is safe for a reason worth writing down. `mountIsland`
        // builds a SYNTHESISED archipelago and `defineArchipelago` does `new Store(seed)` per mount,
        // replacing the `lagoon` entry, so every switch gets a store seeded with exactly this
        // scenario and nothing left over from the last one. That is what `provideScenario` has to
        // achieve by resetting owned keys first; here the fresh mount gives it for free.
        //
        // Navigating was the first version and it worked, but a full reload to move between four
        // states of one island is a lot of waiting to compare two renders — which is the thing the
        // list exists for.
        const found = name ? pickState(opts.evidence?.scenarios?.[tag], name) : null;
        if (name && !found) {
          reportState({
            ok: false, target: `island:${tag}`, kind: 'scenario',
            error: `no scenario "${name}" in ${tag}'s evidence`,
            available: stateNames(opts.evidence?.scenarios?.[tag]),
          });
          return;
        }
        currentScenario = found ? (found.name ?? name) : null;
        island = { tag, seed: found?.seed };
        reportState(
          found
            ? { ok: true, target: `island:${tag}`, kind: 'scenario', name: currentScenario ?? undefined }
            : { ok: true, target: `island:${tag}`, kind: 'none' },
        );
        // SEED THE LIVE MOUNT AND REMOUNT IT — the seam `provideScenario` drives, which is what
        // `data-flow` has always used to move between scenarios in one page.
        //
        // Re-running `mountIsland` looked equivalent and is not: the second call installed a new
        // `window.__motuLagoon` but `getArchipelagoStore` went on answering from the FIRST store, so
        // every switch after the first re-rendered with the boot scenario's seed still in place —
        // the dock lit the row it was told to and the screen did not move.
        //
        // Reset first, over every key ANY of this island's scenarios sets: a scenario is a state, so
        // what it does not mention it must not inherit from the one before it.
        // BOTH MOUNT PATHS, resolved the way `provideScenario` resolves them. `window.__motuLagoon` is
        // installed by the REACT mount; on the element path the same seam lives on
        // <motu-archipelago>. Reaching only for the window one worked on a react host and silently
        // did nothing on an element host — optional chaining turned "no seam here" into "no-op", so
        // the state was reported, the URL moved, and the screen kept the boot scenario.
        const archEl = document.querySelector('motu-archipelago') as unknown as {
          provide?: (k: string, v: unknown) => void;
          seed?: (k: string, v: unknown) => void;
          reset?: (keys?: readonly string[]) => void;
          remount?: () => void;
        } | null;
        const seam = archEl && typeof archEl.provide === 'function' ? archEl : window.__motuLagoon;
        const owned = new Set<string>();
        for (const sc of opts.evidence?.scenarios?.[tag] ?? []) {
          for (const k of Object.keys(sc.seed ?? {})) owned.add(k);
        }
        seam?.reset?.([...owned]);
        // `seed` ESTABLISHES where `provide` updates — the distinction the react seam draws for the
        // ownership guard. Not every seam has both, so fall back rather than skip the value.
        for (const [k, v] of Object.entries(found?.seed ?? {})) {
          if (seam?.seed) seam.seed(k, v);
          else seam?.provide?.(k, v);
        }
        // A fetch-on-mount island has already run its effect; without this the new seed is a value
        // nothing re-reads (the reason `provideScenario` calls it "not optional"). The element path
        // has no `remount`, so re-insert the markers — disconnect disposes, connect mounts afresh.
        if (seam && typeof (seam as { remount?: () => void }).remount === 'function') {
          (seam as { remount: () => void }).remount();
        } else {
          for (const el of Array.from(document.querySelectorAll('motu-island'))) {
            const parent = el.parentNode;
            const next = el.nextSibling;
            parent?.removeChild(el);
            parent?.insertBefore(el, next);
          }
        }
        // THE ADDRESS STILL FOLLOWS THE SCREEN. `replaceState` rather than a navigation: the URL is
        // what a person copies and what a check opens, so it must say what is showing — it just does
        // not have to be the thing that CAUSES it.
        const url = new URL(location.href);
        url.searchParams.set('target', `island:${tag}`);
        if (currentScenario) url.searchParams.set('scenario', currentScenario);
        else url.searchParams.delete('scenario');
        // A step belongs to the scenario that was showing; carrying it onto another one addresses a
        // point inside a replay that is not running.
        url.searchParams.delete('step');
        history.replaceState(null, '', url.toString());
        controlChanged();
        if (hasPostMount(found)) void applyRequestedInteractions(tag, currentScenario, null);
      },
      /**
       * The transport and fit chips, for a panel drawn outside this page.
       *
       * READ, NOT REGISTERED — the same trick the command palette already uses on them. They are
       * mounted by whichever package owns them (`@motujs/core`'s toolbar, and anything that appends to
       * it later), into an element with a known id, so a control added by a future package appears
       * out here with nothing to keep in sync.
       */
      chips: () => {
        const bar = document.getElementById('motu-toolbar');
        if (!bar) return [];
        return [...bar.querySelectorAll('button')].map((b, i) => ({
          index: i,
          label: (b.textContent ?? '').trim(),
          title: b.title ?? '',
          pressed: b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-current') === 'true',
        }));
      },
      /**
       * THE CALLS THAT HAVE LANDED, and being TOLD when the next one does.
       *
       * Not part of the lens, and it must not be: everything else on this surface is something the
       * dock reads when a person opens a tab, and this is what the dock shows when nobody has opened
       * anything. It comes straight out of @motujs/core's feed — both doors that have an address record
       * into it — so a host mounting chrome outside the artifact can say a call landed without
       * polling a document it does not own.
       */
      calls: () => liveCalls().map((c) => ({ ...c })),
      onCall: (fn: (c: unknown) => void) => subscribeCalls(fn),
      /** What the lens has noticed about the region on screen, or null when there is no lens. */
      findings: () => (lens && lens.findings ? lens.findings() : null),
      /** The region sheet: the declaration, proved by the region that is running. */
      sheet: () => (lens && lens.sheet ? lens.sheet() : null),
      /** What feeds the region, what it asked for, and what it pushed back. */
      seams: () => (lens && lens.seams ? lens.seams() : null),
      /** What each mounted island was actually given. */
      islands: () => (lens && lens.islands ? lens.islands() : null),
      /** Per shared key: who touches it, and whether that is coupling worth being deliberate about. */
      coupling: () => (lens && lens.coupling ? lens.coupling() : null),
      /** How this state compares with what production has been recorded doing. */
      coverage: () => (lens && lens.coverage ? lens.coverage() : null),
      /** Start or stop fixture capture; stopping writes the file out. */
      toggleRecording: () => (lens && lens.toggleRecording ? lens.toggleRecording() : null),
      recordingState: () => (lens && lens.recordingState ? lens.recordingState() : null),
      /**
       * The seam lens' PAGE layer — outlines, wires, hit-testing over the running region.
       *
       * Its panel is the sidebar now, so this is the half that could not move: it measures the host's
       * live DOM and only means anything drawn over the page itself.
       */
      /**
       * Crosshair mode, as a toggle rather than a setter, so the panel does not have to mirror a flag
       * that lives in the lens.
       *
       * TURNING IT ON TURNS THE LAYER ON. Picking with the outlines hidden is pointing at nothing:
       * the highlight that says what you are about to select is drawn by the layer.
       */
      togglePicking: () => {
        picking = !picking;
        if (picking && lens && !lens.isOpen()) lens.toggle();
        lens?.setPicking?.(picking);
        controlChanged();
        return picking;
      },
      pickingOn: () => picking,
      /**
       * The coupling graph, the last of the old header's page-layer switches.
       *
       * Same rule as picking — wires drawn under a hidden layer are wires nobody sees — so turning it
       * on opens the lens layer too. Unlike picking it is PERSISTED by the lens, so the state is read
       * back from there rather than mirrored here; a stale local copy would light the switch on a
       * graph the page is not drawing.
       */
      toggleCoupling: () => {
        const on = !(lens?.couplingOn?.() ?? false);
        if (on && lens && !lens.isOpen()) lens.toggle();
        lens?.setCoupling?.(on);
        controlChanged();
        return on;
      },
      couplingOn: () => Boolean(lens?.couplingOn?.()),
      toggleLens: () => lens?.toggle(),
      lensOpen: () => Boolean(lens?.isOpen()),
      /** Subscribe to everything the lens reports, so a panel elsewhere does not go stale. */
      watch: (fn: () => void) => (lens && lens.watch ? lens.watch(fn) : () => {}),
      pressChip: (index: number) => {
        const bar = document.getElementById('motu-toolbar');
        (bar?.querySelectorAll('button')[index] as HTMLButtonElement | undefined)?.click();
      },
      /** Told whenever the mounted region, view or flow changes, so a host's chrome can follow. */
      subscribe: (fn: () => void) => {
        controlWatchers.add(fn);
        return () => controlWatchers.delete(fn);
      },
    };
  };
  /** The flow the region is currently showing, or null for the state the page seeds. */
  let shownFlow: string | null = null;
  /** Crosshair mode, mirrored here because the lens does not report it back. */
  let picking = false;
  const controlWatchers = new Set<() => void>();
  const controlChanged = () => {
    for (const fn of controlWatchers) fn();
  };

  // HOISTED OUT OF THE PANEL'S OPTIONS so there is exactly one definition of each. The in-page dock
  // and a host driving this page from outside it must do the SAME thing — a second copy of "pick a
  // region" is the kind of duplicate that stays correct until one of them is fixed.
    // Picking a station LEAVES an island address, and takes it out of the URL: leaving it there
    // would hand someone a link that reopens the island they navigated away from.
  const onStation = (id: string) => {
      // THE ADDRESS FOLLOWS THE SCREEN, all of it.
      //
      // This cleared `target`/`scenario` and left `region`/`flow` alone, so switching region after
      // running a flow left the URL claiming the region you had LEFT and a flow that was no longer
      // showing. Nothing looked wrong — until the page was reloaded or the link was handed to
      // somebody, and then it opened a different screen from the one it was copied off. `step` goes
      // for the same reason it goes in `onFlow`: it addresses a point inside a flow that is over.
      const url = new URL(location.href);
      url.searchParams.delete('target');
      url.searchParams.delete('scenario');
      // And a screen's address, or reloading would reopen the screen the station was picked over.
      url.searchParams.delete('screen');
      url.searchParams.delete('path');
      url.searchParams.delete('follow');
      follows = null;
      url.searchParams.set('region', id);
      url.searchParams.delete('flow');
      url.searchParams.delete('step');
      url.searchParams.delete('state');
      history.replaceState(null, '', url);
      if (island) {
        island = undefined;
        reportState({ ok: true, target: `archipelago:${id}`, kind: 'none' });
      }
      shownFlow = null;
      mount(id);
  };

  const onView = (next: TideView) => {
      view = next;
      localStorage.setItem(VIEW_KEY, next);
      // THE ADDRESS FOLLOWS THE SCREEN, as it does for a flow and a scenario. Without this the page
      // view was reachable by URL and not QUOTABLE from the dock: pressing Page changed what you were
      // looking at and left the address naming the region view, so pasting it sent someone else
      // somewhere else. `replaceState`, not a navigation — the mount already happened.
      const url = new URL(location.href);
      if (next === 'region') url.searchParams.delete('view');
      else url.searchParams.set('view', next);
      history.replaceState(null, '', url.toString());
      if (island) mountIsland(island);
      else mount(current);
  };

    // RUNNING A FLOW FROM THE PANEL, and leaving an address behind.
    //
    // The URL is rewritten to the one that reaches this state, so what a person is looking at can be
    // pasted to someone else — the same address `motu lagoon states` prints. Picking "As seeded" is a
    // remount: a flow leaves the region where its last step put it, and going back to what the page
    // establishes is a state too.
  const onFlow = (name: string | null) => {
      // A FLOW IS THE REGION'S, so asking for one leaves the page view rather than replaying against
      // it. The page renders what the PAGE renders — with peps' login seeded to an expired link that
      // is the error banner and not the form — so a flow driving `login-form` there fails on its
      // first step with "no island mounted under slot", which is true and is not a finding about the
      // flow. Same rule the station list already keeps: picking a station leaves island mode.
      if (view === 'page') onView('region');
      // WHICH STATE IS SHOWING, remembered rather than inferred. A host drawing this panel from
      // outside cannot read it from anywhere else: the in-page dock kept it in its own DOM, so a
      // second reader had nothing to go on and lit "As seeded" forever, whatever you pressed.
      shownFlow = name;
      controlChanged();
      const url = new URL(location.href);
      url.searchParams.set('region', current);
      if (name) url.searchParams.set('flow', name);
      else url.searchParams.delete('flow');
      url.searchParams.delete('step');
      history.replaceState(null, '', url);

      // START AGAIN, IN PLACE. Forgetting the region's keys is not the same as starting again: a source
      // is installed once, with the store, and re-mounting reuses both — so a region whose source
      // FETCHES came back holding nothing and sat at its pre-answer state ("Vérification du lien…")
      // for good. This used to be a page reload; it is now what a world change does, which rebuilds
      // exactly that: every region's store disposed and made again (its sources installed afresh),
      // then a mount from the seed. A reload also threw away everything the PAGE holds that no
      // region declares — a native island's renderer, a JVM booted in this browser in a minute.
      if (!name) {
        supersedePlays(current);
        currentFlowName = null;
        currentFlowStep = null;
        rebuildRegionsForWorld();
        mount(current);
        controlChanged();
        return;
      }
      const flow = pickState(opts.evidence?.flows?.[current], name);
      if (!flow) {
        // REFUSE THROUGH THE SAME CHANNEL AN UNREACHABLE ADDRESS DOES — banner, console error, and
        // `__motuLagoonState.ok: false` — not through the tideline.
        //
        // This used to report only via `setFlowOutcome`, which the in-page dock drew. The dock moved
        // into the host and that call became a no-op shim, so a flow name that resolves to nothing
        // went completely silent: nothing on screen, nothing for a driver to read, and the URL and
        // the highlighted row both still claiming the name. Being handed some other state while
        // believing it is the one you named is the exact failure this project engineers against, so
        // the refusal belongs on the channel that cannot be shimmed away.
        reportState({
          ok: false,
          target: `archipelago:${current}`,
          kind: 'flow',
          error: `no flow "${name}" in ${current}`,
          available: stateNames(opts.evidence?.flows?.[current]),
        });
        return;
      }
      // A REMOUNT, not a store write on top of the live mount. `replayFlow` alone used to be enough —
      // it fires an island's declared `emit`, which is how a flow moves the STORE — but a root prop
      // derived from the flow's own seed (`hostProps`'s function form: an ownership flag, a role) is
      // handed to the root once, at mount, and `RegionRoot` never re-derives it from a later write.
      // Two flows differing only in such a prop rendered identically before this: `replayFlow` ran,
      // the store moved, and the one prop that was supposed to look different never did. Remounting
      // (`mount`, always FROM the seed) both re-runs it correctly and picks up the derived prop —
      // `applyRequestedFlow`, called from inside it, is what now runs the flow and reports outcome.
      //
      // `reset()` FIRST, still. The remount re-renders the React tree with the SAME region id, and
      // the store behind it is a module-scoped singleton keyed by that id — a fresh component tree
      // does not imply a fresh store. Without this a second flow's steps land on the first one's
      // leftovers and get reported under the second one's name, same as before this remount existed.
      window.__motuLagoon?.reset?.();
      currentFlowName = name;
      currentFlowStep = null;
      flowRegion = current;
      mount(current);
  };

  // THE CROSSHAIR SCOPES, like every other way of choosing an island. It used to only select inside
  // the lens, so pointing at an island told the lens what you meant and left the view showing the
  // whole region — the one gesture that is literally "this one" was the one that did not focus it.
  lens?.onPicked?.((tag) => {
    // THE CROSSHAIR IS SPENT ONCE IT HAS PICKED. The overlay already stops its own picking on the
    // pointerdown, but this mirror did not follow — so the ⌖ chip stayed lit over a mode that was
    // over, and the next press turned "picking" OFF, meaning every second aim did nothing. Put the
    // layer away too: it was opened to aim with, and leaving it over the island you just scoped to is
    // the thing you have to dismiss before you can look at what you asked for.
    picking = false;
    if (lens?.isOpen?.()) lens.toggle();
    controlChanged();
    // ON A SCREEN, POINTING OPENS ITS STATES IN PLACE. Scoping would unmount the rest of the screen —
    // the very context a screen exists to keep — so the island's scenarios open in the dock instead,
    // to be played on its region where it stands.
    if (current.startsWith(SCREEN)) {
      const region = document.querySelector<HTMLElement>(`[data-motu-island="${CSS.escape(tag)}"][data-motu-region]`)?.dataset.motuRegion;
      if (region && region !== 'lagoon') {
        focusOn(region, tag);
        return;
      }
    }
    if (island?.tag === tag) return; // already there; a pick is not a toggle
    (window as unknown as { __motuLagoonControl?: { openIsland?: (t: string) => void } }).__motuLagoonControl?.openIsland?.(tag);
  });

  publishControl();

  /**
   * NO PANEL IN HERE ANY MORE.
   *
   * The dock was bundled into every artifact, which meant changing it republished every lagoon that
   * existed, and it had to overlay the application because it lived in the same document. It is drawn
   * by whoever HOSTS the lagoon now — the host app around a framed artifact, or `motu lagoon serve`
   * for the dev loop and the checks — from `@motujs/chrome/dock`, reading the catalogue this page
   * publishes and driving the control surface below.
   *
   * What stays here is what only this page can know: the catalogue, the handlers, and which state is
   * showing. `mountTideLine` is still exported for the older entry (`bootstrapLagoon`) that mounts it
   * directly; nothing on this path imports it, so it shakes out of the bundle.
   */
  const tide = {
    setActive: (..._a: unknown[]) => controlChanged(),
    setViews: (..._a: unknown[]) => {},
    setFlows: (..._a: unknown[]) => controlChanged(),
    /** The outcome of a flow already lands in `__motuLagoonState`, which is what a driver reads. */
    setFlowOutcome: (..._a: unknown[]) => {},
  };


  if (island) {
    mountIsland(island);
    // AND THEN PLAY ITS INTERACTIONS. The seed alone is not the state the scenario names: a scenario
    // carrying `interactions` promises what the island reaches AFTER them, and mounting the seed
    // under that name — reporting `ok: true` — is the silent substitution the whole top of
    // `lagoon-states.ts` exists to refuse. Both entries have to do this, for the reason the island
    // refusal above is duplicated: the same address must mean the same thing on the gallery a human
    // opens and on the focused entry the checks drive.
    void applyRequestedInteractions(island.tag);
  } else if (refused) {
    // Said above, in the banner and in `window.__motuLagoonState`. Nothing renders under it.
    root.replaceChildren();
  } else if (screens.length && new URLSearchParams(location.search).has('screen')) {
    // `?screen=<id>` (and `&path=` for a route with parameters) — a screen, by address.
    const q = new URLSearchParams(location.search);
    const sc = screens.find((x) => x.id === q.get('screen'));
    if (!sc) {
      // AN UNKNOWN SCREEN REFUSES. Falling back to a path made "?screen=nope" open the directory —
      // a lagoon address that names nothing must not render something else.
      reportState({ ok: false, target: 'this lagoon', kind: 'none', error: `no screen "${q.get('screen')}"`, available: screens.map((x) => x.id) });
      root.replaceChildren();
    } else {
      openScreen(q.get('path') ?? sc.example ?? sc.path);
      // `&flow=<name>`: one of the screen's flows, played from the screen as it opens.
      if (q.get('flow')) void playScreenFlow(q.get('flow'));
    }
  } else if (screens.length && !targeted && !flowRegion && !(request.region && ids.includes(request.region)) && !new URLSearchParams(location.search).has('state')) {
    // THE BARE ADDRESS OPENS A SCREEN, when the lagoon declares any. It used to open whichever
    // REGION came first (or the one this browser last looked at), so the lagoon's own URL landed on
    // a fragment — the sidebar alone, on the demo — and handed to someone else it opened something
    // different again. A screen is the application as a person meets it; a region on its own is a
    // place you go on purpose, and every explicit address above still goes there.
    const first = screens[0];
    openScreen(first.example ?? first.path);
  } else if (ids.length) {
    mount(current);
  } else {
    root.innerHTML =
      '<p style="color:#6b7280;padding:40px 20px">No archipelagos yet — run <code>motu archipelago ' +
      'create &lt;id&gt;</code>, then <code>motu island create &lt;name&gt;</code>.</p>';
  }

  // Chips adopted into the tide bar — each only where it is a real choice.
  //
  // THERE IS NO MOCK/HTTP CHIP. It was not removed for being broken on a published artifact (it was,
  // having no proxy behind it) but for what it claimed: two positions on one switch says the two are
  // peers, and they are not. Only one of them renders the state the address names.
  //
  // The fit needs a legacy skin to fit TO.
  if (opts.legacyFit !== false) mountFitToggle();
}
