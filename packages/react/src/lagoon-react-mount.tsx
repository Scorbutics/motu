// Mounting a lagoon target the way a React host mounts it.
//
// The point of the lagoon is that what passes here is what ships. That guarantee is only worth
// anything if the two run the same way: a project whose pages render islands in their own React tree,
// verified against islands wrapped in custom elements with a root each, is verifying a mount path it
// does not use. Context, error boundaries and prop timing all differ between the two, and those are
// exactly the things that break.
//
// So the React host's lagoon renders through the same `<ArchipelagoProvider>` / `<Island>` its pages
// do. One React root for the whole lagoon — the same as a page has — not one per island.
import { Component, createElement, Fragment, isValidElement, StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { lagoonHarness } from './lagoon-harness';
import { registerLagoonRegion, subscribeRegionRemount } from './lagoon-player';
import {
  applyOutput,
  installChannels,
  getArchipelagoStore,
  getChannels,
  getMountedIslands,
  provideToArchipelago,
  seedArchipelago,
  hostCalls,
  outboundCalls,
  islandOutputs,
  resetIslandOutputs,
  runWithWriteSource,
  ensureMountpointStyle,
  slotNameOf,
  slotShows,
  keepOneAlternative,
  regionRefOf,
  regionRefs,
  type ArchipelagoConfig,
  type Channel,
  type HostBridge,
  type MotuFit,
} from '@motujs/core';
import type { DeclaredChannel } from '@motujs/core';
import { ArchipelagoProvider, Island, setNullIsland, useRegion } from './react-island';
import { renderArchipelagoLayout } from './archipelago-layout';
import { RegionRefSlot, type ResolvedRegionRef } from './region-ref-slot';
import { dockClaimsOf, fillDocks, placeDocked, useDockPlacements } from './docks';
import { dockAddress, isElementRoot, ROOT_SLOT_ATTRIBUTE, type DockClaim, type ElementRoot } from '@motujs/core';
import type { ElementSpec } from './bootstrap';

/** One React root per container, so a re-mount replaces rather than stacks. */
const roots = new Map<HTMLElement, ReturnType<typeof createRoot>>();
/**
 * The teardown for channels installed into a PAGE view's store.
 *
 * Kept beside the roots and undone with them: a channel left running after the view is replaced keeps
 * writing to a store nobody reads, and on a source that polls it keeps fetching too.
 */
const pageChannels = new Map<HTMLElement, () => void>();

export interface ReactLagoonOptions {
  elements: ElementSpec[];
  host?: HostBridge;
  seed?: Record<string, unknown>;
  channels?: DeclaredChannel[];
  fit?: MotuFit;
  /**
   * 'region' renders the archipelago as one area; 'mountpoints' frames each slot separately, standing
   * in for islands placed individually across a host page. Mirrors the custom element's `view`
   * attribute, class names included, so recorded callsite frames (`motu archipelago record-frame`)
   * apply to either mount path.
   */
  view?: 'region' | 'mountpoints' | 'page';
  /** EXPERIMENTAL — the application's own page component, for `view: 'page'`. See `RegionOverrides.page`. */
  page?: (props: never) => ReactNode;
  /**
   * The APPLICATION's own arrangement for this region, called with a renderer for each slot.
   *
   * Preferred over the archipelago's `layout` template: the template is a second copy of an
   * arrangement the host page already expresses, and it drifts. See `LagoonOverrides.layout`.
   */
  layout?: (island: (slot: string) => ReactNode) => ReactNode;
  /** Per slot: the props the page passes on the island element — see `LagoonOverrides.props`. */
  props?: Record<string, Record<string, unknown>>;
  /** Per HOST slot: the props for the component the archipelago names in `hostSlots`. Data only. */
  hostProps?: Record<string, unknown>;
  /**
   * The ENVIRONMENT the islands need, installed in EVERY view.
   *
   * `layout` is the arrangement and only the region view renders it. That distinction did not matter
   * while islands were self-contained, and broke the moment they were the application's own
   * components: Twenty's widgets read a dozen contexts (Jotai, Apollo, i18n, theme, the record
   * contexts), those providers belong to the PAGE rather than to any island, and putting them in
   * `layout` meant the mountpoints view — the one the flow checks drive — rendered islands with no
   * environment at all and reported "the region rendered nothing".
   *
   * Same rule as `channels`: anything an island cannot render without is installed everywhere, or the
   * checks see a different application than the human does.
   */
  providers?: (children: ReactNode, slot: string) => ReactNode;
  /**
   * How a root prop filled by ANOTHER REGION (`slots: { prop: { region: 'x' } }`) is offered.
   *
   * The slot always renders a PLACEHOLDER first — the other region is its own, and loading it by
   * default would tie this region's flows and snapshots to its rendering. With `resolve`, the
   * placeholder can load it in place, mounted from ITS config with ITS own lagoon overrides (seed,
   * channels, providers), and a reference `resolve` refuses renders as a refusal, never as something
   * else. Without this option the placeholder still names the region and links to it, and says it
   * cannot be loaded in this view.
   */
  regionRefs?: RegionRefOptions;
  /**
   * ANOTHER REGION'S ISLANDS that dock into this one, mounted as GUESTS — what a composed dock state
   * viewed from the dock's host (`?region=b&state=b.dock.b.<dock>`) needs. Each guest is mounted from
   * ITS region's config and lagoon options, in that region's own provider, rendering nothing but the
   * docked island — so the island is still its own region's island, only drawn here.
   */
  dockGuests?: DockGuest[];
}

/** One island docked into the region being viewed, from the region that owns it. */
export interface DockGuest {
  config: ArchipelagoConfig;
  opts: ReactLagoonOptions;
  claim: DockClaim;
}

/** See `ReactLagoonOptions.regionRefs`. */
export interface RegionRefOptions {
  /** The referenced region's config and its own lagoon options — or why it cannot be shown. */
  resolve?: (id: string) => ResolvedRegionRef<{ config: ArchipelagoConfig; opts: ReactLagoonOptions }>;
  /** The referenced region's own address. Defaults to `?region=<id>` on the current page. */
  href?: (id: string) => string;
  /** Open it at its own address without a reload, when the entry can. */
  open?: (id: string) => void;
  /** A display name for an id. */
  label?: (id: string) => string;
  /** Regions to load in place at once — the path a composed dock state needs. */
  autoload?: (id: string) => boolean;
}

/** `?region=<id>` on this page, with every state parameter that belonged to the region being left. */
export function regionAddress(id: string): string {
  if (typeof location === 'undefined') return `?region=${encodeURIComponent(id)}`;
  const url = new URL(location.href);
  for (const k of ['target', 'scenario', 'flow', 'step']) url.searchParams.delete(k);
  url.searchParams.set('region', id);
  return `${url.pathname}${url.search}${url.hash}`;
}

declare global {
  interface Window {
    /** The verify harness's handle on this mount path: the `provide` seam and a real re-mount. */
    __motuLagoon?: {
      provide: (key: string, value: unknown) => void;
      /** The keys the current scenario seeded: the region's sources may not overwrite them. */
      pin: (keys: string[]) => void;
      /** Installed channels and the keys each has written (debug builds only). */
      channels: () => { name: string; keys: string[]; fired: number }[];
      /** How many channels (sources) are installed on the region now, in every build: 0 = none can write later. */
      sourcesInstalled?: () => number;
      /** Establish a value (attributed as a seed, not a host write). */
      seed: (key: string, value: unknown) => void;
      /** Rebuild the tree. Absent on a mount path whose teardown the harness drives through the DOM. */
      remount?: () => void;
      /**
       * Forget the named keys (all of them when none are named), then re-apply the region's own seed — the state a scenario that seeds
       * nothing must see. Does NOT rebuild the tree: bound islands read the store through
       * `useSyncExternalStore`, so they re-render on the change by themselves, and a caller that also
       * wants a fresh mount can say so by calling `remount()` after this.
       *
       * For SCENARIO lanes only. A flow's steps build on each other, so resetting between them would
       * erase the journey the flow exists to describe.
       */
      reset: (keys?: readonly string[]) => void;
      /** Null one slot's island for a mutant flow (`defaults` / `nothing`), or clear every one (`null`). */
      nullIsland?: (slot: string | null, mode?: 'defaults' | 'nothing' | null) => void;
      /** Fire one of an island's DECLARED outputs, as if the component had. */
      emit: (slot: string, event: string, detail: unknown) => boolean;
      /** Host modules the islands actually called, for provenance (see `traced`). */
      hostCalls: () => { module: string; fn: string; args: unknown[]; returned?: number; at: number }[];
      /**
       * EVERY outbound ask, whichever door it left by — a traced host module, a contract call, a wire
       * reach. `hostCalls` is one of the three and stays for the lens, which reads a module's calls.
       */
      outbound: () => { via: 'host-module' | 'contract' | 'wire'; name: string; args: string; owner: string; at: number }[];
      /**
       * Every call that has LANDED, with how it was answered — the live feed (`liveCalls` in core).
       * `declared` marks a failure a fixture asked for; a failure without it is one nothing declared,
       * which is what fails a flow step (`flow-calls`).
       */
      /** Every key the region holds right now (`motu diff` compares it per flow step). */
      snapshot: () => Record<string, unknown>;
      calls: () => { seq: number; via: 'contract' | 'wire'; url: string; method: string; label: string; owner: string; status: number; ok: boolean; error?: string; declared?: boolean }[];
      /** Read a region key, for a check that needs to know whether it moved. */
      read: (key: string) => unknown;
      /** Which keys the region HOLDS — a declared source that was seeded rather than installed still
       *  leaves its keys with values, and that is what separates "seeded" from "dead". */
      held: () => string[];
      /** Every declared output that has FIRED, with a count.
       *
       *  `emit` and a flow's own `emit` both go through the emit seam, so a check built on them proves
       *  the region APPLIES a write — never that the component still produces it. This is the other
       *  half. Read from the OUTPUT rather than from store writes on purpose: `set` early-returns on an
       *  unchanged value, so an output whose payload agrees with the seed moves nothing and would read
       *  as never emitted. */
      outputs: () => { slot: string; event: string; n: number }[];
      /** Clear the tally — the caller then remounts and reads what RENDERING alone produced. */
      resetOutputs: () => void;
      archipelago: string;
    };
  }
}

/** Render every slot of `config` into `mountEl`, in one React tree. */

/**
 * A page that throws must FAIL VISIBLY, not blank the lagoon.
 *
 * This view exists to catch a page that crashes on load — the one failure no other check here can
 * see. Without a boundary React unmounts the whole tree on a render error, which is a white screen
 * that looks exactly like a page still loading; the check driving this view would then have to
 * distinguish "crashed" from "slow" by guessing. The marker below is what it reads instead.
 */
class PageErrorBoundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state: { err: Error | null } = { err: null };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div data-motu-page="crashed" style={{ padding: 16, font: '13px/1.5 ui-monospace, monospace' }}>
        <strong>This page threw while rendering.</strong>
        <pre style={{ whiteSpace: 'pre-wrap' }}>{String(this.state.err?.stack ?? this.state.err)}</pre>
      </div>
    );
  }
}

/**
 * The region as the APPLICATION composes it: its `root`, with an island in every prop the archipelago
 * maps and the declared component in every host-filled one.
 *
 * The lagoon writes no JSX of its own here — that is the whole point. `props` supplies DATA for a host
 * slot (its component's props), never a node, so nothing the lagoon shows can be arrangement nobody
 * ships.
 */
function RegionRoot({
  config,
  islandNode,
  hostProps,
  regionRefs,
}: {
  config: ArchipelagoConfig;
  islandNode: (slot: string) => ReactNode;
  hostProps: Record<string, unknown> | undefined;
  regionRefs?: RegionRefOptions;
}): ReactNode {
  // THE LIVE REGION, not the seed it started with. `when`/`unless` was read once at mount against the
  // initial seed, so a slot the seed hid stayed hidden for the rest of the session — and a FLOW is
  // exactly the thing that changes that state afterwards. Every login flow that signs in failed with
  // "no island mounted under slot login-form", because the region had moved and the arrangement had
  // not. A component, so it re-renders with the store like everything else here does.
  const region = useRegion<Record<string, unknown>>();
  // Where each island this region docks elsewhere renders — the same decision `<X.Root>` makes.
  const placements = useDockPlacements(dockClaimsOf(config));
  const refNode = (prop: string, id: string) => regionRefNode(config.id, prop, id, regionRefs);
  return renderRegionRoot(config, islandNode, hostProps, region as Record<string, unknown>, refNode, placements) ?? null;
}

/**
 * An empty dock, as the lagoon shows it: the region is previewed alone, so nobody's island is there.
 * Lagoon chrome — never a slot, never counted — naming the address that composes it.
 */
function emptyDock(region: string, prop: string, dock: string): ReactNode {
  const href = (() => {
    if (typeof location === 'undefined') return undefined;
    const url = new URL(location.href);
    url.searchParams.delete('state');
    url.searchParams.set('region', region);
    url.searchParams.append('state', `${region}.dock.${region}.${dock}`);
    return `${url.pathname}${url.search}`;
  })();
  return (
    <div
      data-motu-chrome=""
      data-motu-region-dock-placeholder={dockAddress(region, dock)}
      style={{
        border: '1px dashed color-mix(in srgb, currentColor 30%, transparent)',
        borderRadius: 10,
        padding: '10px 12px',
        font: '12px/1.5 system-ui, sans-serif',
        color: 'color-mix(in srgb, currentColor 70%, transparent)',
      }}
    >
      <span style={{ font: '500 11px/1.5 ui-monospace, monospace', textTransform: 'uppercase', letterSpacing: '.04em' }}>
        {prop} → dock {dock}
      </span>{' '}
      — another region's island docks here.{' '}
      {href ? <a href={href}>Open it composed</a> : null}
    </div>
  );
}

/** The placeholder for a root prop another region fills — see `RegionRefSlot`. */
function regionRefNode(parent: string, prop: string, id: string, regionRefs: RegionRefOptions | undefined): ReactNode {
  return createElement(RegionRefSlot<{ config: ArchipelagoConfig; opts: ReactLagoonOptions }>, {
    key: `region:${prop}:${id}`,
    parent,
    prop,
    refId: id,
    label: regionRefs?.label?.(id),
    resolve: regionRefs?.resolve,
    render: (loaded) => regionTree(loaded.config, loaded.opts),
    href: (regionRefs?.href ?? regionAddress)(id),
    open: regionRefs?.open,
    autoLoad: regionRefs?.autoload?.(id),
  });
}

function renderRegionRoot(
  config: ArchipelagoConfig,
  islandNode: (slot: string) => ReactNode,
  hostProps: Record<string, unknown> | undefined,
  state: Record<string, unknown> | undefined,
  refNode: (prop: string, id: string) => ReactNode,
  placements: ReturnType<typeof useDockPlacements> = {},
): ReactNode | undefined {
  const declared = config as {
    root?: unknown;
    slots?: Record<string, string | { slot: string; when?: string; unless?: string } | { region: string }>;
    hostSlots?: Record<string, unknown>;
    exclusive?: readonly (readonly string[])[];
  };
  if (!declared.root) return undefined;
  const composed: Record<string, unknown> = {};
  // A DECLARED SLOT IS NOT ALWAYS SHOWN. Two islands can be alternatives in one position, and the page
  // says so by passing null for the one that does not apply. Mounting both here previewed a login
  // screen carrying an expired-link banner AND a sign-in form at once — a state the application cannot
  // produce, which is exactly the kind of thing a preview exists to not invent.
  for (const [prop, entry] of Object.entries(declared.slots ?? {})) {
    // ANOTHER REGION fills this prop: a placeholder, loaded on request — never this region's island.
    const ref = regionRefOf(entry);
    if (ref !== undefined) {
      composed[prop] = refNode(prop, ref);
      continue;
    }
    // A DOCK this region opens: filled below with the dock element, never with an island of ours.
    if (entry && typeof entry === 'object' && 'dock' in entry) continue;
    const island = entry as string | { slot: string; when?: string; unless?: string };
    composed[prop] = slotShows(island, state ?? {}) ? islandNode(slotNameOf(island)) : null;
  }
  for (const [prop, Component] of Object.entries(declared.hostSlots ?? {})) {
    composed[prop] = createElement(Component as never, ((hostProps ?? {})[prop] ?? {}) as never);
  }
  // Anything else the lagoon was given is a PLAIN prop of the root — the page passes one too (a
  // greeting, a required-referrals count). Without this the region rendered those holes empty and
  // looked like a page with a missing word in its header.
  for (const [prop, value] of Object.entries(hostProps ?? {})) {
    if (prop in composed) continue;
    composed[prop] = value;
  }
  // ONE ALTERNATIVE PER EXCLUSIVE GROUP. The page passes one member and null for the rest; the lagoon
  // has no page, so it filled every member it could and drew the accept bar beside the "sign in to
  // accept" link — a screen the archipelago declares impossible. The first member that is still
  // standing (after `when`/`unless`) is the one shown, in the order the group is written.
  // DOCKS: our open places get their dock element (with the lagoon's placeholder while empty), and an
  // island of ours docked elsewhere is portalled there when that region is on screen — exactly what
  // `<X.Root>` does on the page, so the preview cannot place it differently.
  fillDocks(config, composed, (prop, dock) => emptyDock(config.id, prop, dock));
  const props = keepOneAlternative(declared, composed);
  const claims = dockClaimsOf(config);
  const portals = placeDocked(props, claims, placements, config.id);
  const rootEl = isElementRoot(declared.root)
    ? elementRootNode(declared.root, props)
    : createElement(declared.root as never, props as never);
  return claims.length ? createElement(Fragment, null, rootEl, ...portals) : rootEl;
}

/**
 * An ELEMENT ROOT (core's `elementRoot`): the arrangement is composed by a custom element, out of the
 * browser's reach (a native screen). It gets each filled prop as a marked child holding the island,
 * and nothing else: a plain prop has no way into an arrangement React does not render.
 */
export function elementRootNode(root: ElementRoot, props: Record<string, unknown>): ReactNode {
  const children = Object.entries(props)
    .filter(([, node]) => node !== null && node !== undefined && isValidElement(node))
    .map(([prop, node]) => createElement('div', { key: prop, [ROOT_SLOT_ATTRIBUTE]: prop }, node as ReactNode));
  return createElement(root.motuElementRoot, { ...(root.attributes ?? {}) }, ...children);
}

/**
 * Tear down what `mountReactLagoon` put in a container: its React root and any channels it installed.
 *
 * A SCREEN mounts several regions into containers its own layout owns, and those containers go away
 * when the screen does — so the regions in them have to be unmounted by whoever made them, or their
 * stores keep their subscriptions and a polling source keeps fetching for a screen nobody is on.
 */
export function unmountReactLagoon(mountEl: HTMLElement): void {
  roots.get(mountEl)?.unmount();
  roots.delete(mountEl);
  pageChannels.get(mountEl)?.();
  pageChannels.delete(mountEl);
}

/**
 * The region view or the mountpoints view of `config`, as one React tree — the whole of what
 * `mountReactLagoon` renders outside the page view, and what a region REFERENCED from another one
 * renders when it is loaded in place (`RegionRefSlot`), with its own provider, seed and channels.
 */
export function regionTree(config: ArchipelagoConfig, opts: ReactLagoonOptions): ReactNode {
  // PER ISLAND, not once around the set: some of what an island needs is per-island (Twenty's widgets
  // read a `WidgetComponentInstanceContext` keyed by widget id), and a wrapper around the whole
  // region cannot supply that. Page-wide providers repeated per island are idempotent — they are
  // context providers over module-level state — so the per-island form covers both cases.
  const islandNode = (slot: string) => {
    const el = <Island key={slot} slot={slot} fit={opts.fit} props={opts.props?.[slot]} />;
    return opts.providers ? opts.providers(el, slot) : el;
  };

  // The cell chrome for this view lives in @motujs/core, and nothing else on this path would install
  // it: the element route folds it into the region's own sheet, which a React mount never builds. Get
  // it wrong and the markup below still renders — a slot name as body text, no frame, no padding —
  // which is what a host mounting through React used to see.
  if (opts.view === 'mountpoints') ensureMountpointStyle();

  const islands = config.islands.map((island) =>
    opts.view === 'mountpoints' ? (
      <section
        key={island.slot}
        className="motu-frame"
        data-motu-arch={config.id}
        data-motu-slot={island.slot}
      >
        <header className="motu-frame__label">
          <span>{island.slot}</span>
        </header>
        <div className="motu-frame__stage">{islandNode(island.slot)}</div>
      </section>
    ) : (
      // KEYED, like the branch above. This one returned the node bare, so the region view rendered an
      // ARRAY of elements without keys and React logged "missing key prop" against
      // `ArchipelagoProvider` — motu's own component, on motu's own render path, in every region view.
      // Seen by two independent cold-start agents on two applications; one chased it and could not
      // reproduce it by navigating to the same state by hand, because the warning fires once per
      // mount and the console had been cleared by then.
      <Fragment key={island.slot}>{islandNode(island.slot)}</Fragment>
    ),
  );
  // A slot ANOTHER REGION fills gets a frame too, so the mountpoints view does not hide that the
  // region has it — but no `data-motu-slot`: it is not one of this region's islands, and every check
  // that counts mounted slots reads that attribute.
  if (opts.view === 'mountpoints') {
    for (const [prop, id] of Object.entries(regionRefs(config))) {
      islands.push(
        <section key={`region:${prop}`} className="motu-frame" data-motu-arch={config.id} data-motu-region-slot={prop}>
          <header className="motu-frame__label">
            <span>{prop} → region {id}</span>
          </header>
          <div className="motu-frame__stage">{regionRefNode(config.id, prop, id, opts.regionRefs)}</div>
        </section>,
      );
    }
  }

  // EVERY VIEW MOUNTS ITS REGIONS HERE, so this is where the state player learns what is on screen.
  registerLagoonRegion(config, { seed: opts.seed, host: opts.host });
  for (const guest of opts.dockGuests ?? []) registerLagoonRegion(guest.config, { seed: guest.opts.seed, host: guest.opts.host });
  const tree = (
    <ArchipelagoProvider
      config={config}
      elements={opts.elements}
      host={opts.host}
      seed={opts.seed}
      channels={opts.channels}
    >
      <RegionRemount id={config.id}>
      {opts.view === 'mountpoints' ? (
        <div className="motu-gallery">{islands}</div>
      ) : (
        // Preference order, most faithful first: the archipelago's ROOT — the application's own
        // component, the same one the page renders, composed from the same `slots` — then its
        // `layout` template (an ocean, whose legacy page cannot hand React anything), then declared
        // order. There is deliberately no hand-written frame in between any more: one existed, it was
        // a second copy of the page, and every copy drifted.
        ((config as { root?: unknown }).root ? (
          <RegionRoot config={config} islandNode={islandNode} hostProps={opts.hostProps} regionRefs={opts.regionRefs} />
        ) : (
          renderArchipelagoLayout(config.layout, islandNode) ?? islands
        ))
      )}
      </RegionRemount>
    </ArchipelagoProvider>
  );
  if (!opts.dockGuests?.length) return tree;
  // AFTER the host region, so its dock has registered by the time each guest decides (layout effects
  // run in tree order) — the guest lands in the dock on the first paint.
  return (
    <>
      {tree}
      {opts.dockGuests.map((guest) => (
        <ArchipelagoProvider
          key={`guest:${guest.config.id}:${guest.claim.prop}`}
          config={guest.config}
          elements={guest.opts.elements}
          host={guest.opts.host}
          seed={guest.opts.seed}
          channels={guest.opts.channels}
        >
          <DockedGuest guest={guest} />
        </ArchipelagoProvider>
      ))}
    </>
  );
}

/** One guest island, portalled into the dock it claims — and nowhere else (`fallback: 'none'`). */
function DockedGuest({ guest }: { guest: DockGuest }): ReactNode {
  const claim = { ...guest.claim, fallback: 'none' as const };
  const placements = useDockPlacements([claim]);
  const { slot } = claim;
  const el = <Island key={slot} slot={slot} fit={guest.opts.fit} props={guest.opts.props?.[slot]} />;
  const composed: Record<string, unknown> = { [claim.prop]: guest.opts.providers ? guest.opts.providers(el, slot) : el };
  return <>{placeDocked(composed, [claim], placements, guest.config.id)}</>;
}

/**
 * The region's islands, re-mountable on their own. INSIDE the provider, so the store survives: the
 * state player seeds the store and then remounts the islands, which is what makes a scenario's `seed`
 * mean "what the island MOUNTS with" on a screen too — not a value arriving at an island already up.
 */
function RegionRemount({ id, children }: { id: string; children?: ReactNode }): ReactNode {
  const [n, setN] = useState(0);
  useEffect(() => subscribeRegionRemount(id, () => setN((x) => x + 1)), [id]);
  return <Fragment key={n}>{children}</Fragment>;
}

export function mountReactLagoon(
  mountEl: HTMLElement | null,
  config: ArchipelagoConfig,
  opts: ReactLagoonOptions,
): void {
  if (!mountEl) {
    console.warn('motu: lagoon has no mount element');
    return;
  }
  // Switching station or view re-mounts: drop the previous root first, or React warns about two roots
  // on one container and the old tree keeps its store subscription alive.
  roots.get(mountEl)?.unmount();
  // And the channels that view installed, for the same reason one layer down: a channel left running
  // writes to a store nobody reads, and one built on a polling source keeps fetching as well.
  pageChannels.get(mountEl)?.();
  pageChannels.delete(mountEl);

  // THE PAGE VIEW RENDERS THE APPLICATION, not the region. Deliberately outside the provider below:
  // the page composes its OWN region (`createRegion` … `<X.Region>`), so wrapping it in a second
  // ArchipelagoProvider would seed a store the page never reads and hide the very thing this view
  // exists to show. `providers` and the `wire` are installed for every view, so what renders here is
  // the page with its environment and its HTTP answered, and nothing else supplied.
  //
  // CHANNELS DO FIRE HERE NOW, installed after the page's own region has mounted — see below.
  if (opts.view === 'page') {
    const root = createRoot(mountEl);
    roots.set(mountEl, root);
    root.render(
      opts.page ? (
        // STRICT MODE, and only in this view.
        //
        // It double-invokes render and runs every effect mount → cleanup → mount, which is what React
        // does in an application's own dev server and what no other lagoon view can reproduce: the
        // region view mounts ISLANDS, so nothing there owns a page's lifecycle.
        //
        // The bug that earned it: a page created a source in `useMemo`, let it start loading, and
        // disposed it in the effect's cleanup. StrictMode's simulated unmount therefore killed the
        // instance the page then went on using — the first load's answers were dropped by its own
        // generation guard, nothing restarted it, and the screen kept its spinner for ever. Every
        // motu check was green, because the lagoon installs a source through a channel and no React
        // component owns it. This view is the only place that can see it, so it may as well look.
        <StrictMode>
          {/* THE PROPS COME FROM THE ARCHIPELAGO, which is where the region declared it is a page.
              The lagoon supplies the component and nothing else: two places would be two answers to
              "what state is this page in", and the region already owns that question for its
              islands. */}
          <PageErrorBoundary>
            {(() => {
              // AS AN ELEMENT, never called directly. This was `page(props)` — invoking the component
              // as a plain function, outside any render — so every hook in it threw "Invalid hook
              // call". Which is every real page: the first one to declare `page` would have found
              // this view unusable, and none had, so nothing did.
              const props = (config as { page?: { props?: unknown } }).page?.props ?? {};
              const node = createElement(opts.page as never, props as never);
              return opts.providers ? opts.providers(node, '') : node;
            })()}
          </PageErrorBoundary>
        </StrictMode>
      ) : (
        <div className="motu-empty" data-motu-page="absent">
          This region declares no <code>page</code>, so there is nothing to render here. Add{' '}
          <code>page: () =&gt; &lt;YourPage /&gt;</code> to its lagoon overrides.
        </div>
      ),
    );

    // CHANNELS, ONCE THE PAGE'S OWN REGION HAS MOUNTED.
    //
    // This view mounts no `ArchipelagoProvider` — the page brings its own — and a channel is normally
    // installed by that provider, so a region fed by one used to render here with those keys unset
    // and `page-render` could report a slot as unreached when the truth was that nothing fed it.
    //
    // The store is module state keyed by archipelago id, so the channels can be installed against it
    // as soon as the page's `createRegion` has registered it. That is a render away, hence the
    // microtask: at this point React has been asked to render but has not run yet.
    //
    // It was left undone on the honest grounds that the one project it was built against declared no
    // channels, and a fix nobody can fail is not a fix. There is one now.
    if (opts.channels?.length) {
      queueMicrotask(() => {
        const store = getArchipelagoStore(config.id);
        if (!store) {
          // Said, not swallowed: the alternative is a page that renders empty for a reason nothing
          // reports, which is the failure this view exists to end.
          console.warn(
            `motu: ?view=page could not install ${opts.channels?.length} channel(s) for '${config.id}' — ` +
              'the page has not composed the region (no store registered for that id), so the keys a ' +
              'channel feeds will be unset.',
          );
          return;
        }
        pageChannels.set(mountEl, installChannels(store, opts.channels as Channel[]));
      });
    }
    return;
  }

  const tree = regionTree(config, opts);

  let root = createRoot(mountEl);
  roots.set(mountEl, root);
  root.render(tree);

  window.__motuLagoon = {
    nullIsland: (slot, mode) => setNullIsland(slot, mode),
    // EVERY CAPABILITY THAT IS NOT ABOUT TEARDOWN lives in `lagoonHarness`, shared with the custom-
    // element mount. It sat here for years, which quietly made region FLOWS a React-only feature — see
    // that module for what it cost.
    ...lagoonHarness(config, { seed: opts.seed, host: opts.host }),
    //  - remount: tear the tree down and build a fresh one. Cloning the DOM node — what the element
    //    path does — only detaches React's tree here and would compare a live render against an empty
    //    div. Modules are not reloaded, which is the point: state that survives a remount is the leak
    //    the check is looking for.
    remount: () => {
      root.unmount();
      root = createRoot(mountEl);
      roots.set(mountEl, root);
      root.render(tree);
    },
  };
}
