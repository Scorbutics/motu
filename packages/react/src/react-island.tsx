'use client';
// Mounting islands INSIDE the host's own React tree.
//
// The custom-element path (`defineReactElement` -> `createRoot` per island) exists because the ocean
// is not React: there is no tree to join, so every island must bootstrap one. Carrying that into a
// React host is a mistake with consequences beyond the wasted roots — each root is its own CONTEXT
// boundary, its own error boundary, its own Suspense boundary, and it cannot be server-rendered. A
// component that calls `useClock()` throws inside an island while working fine two lines above it in
// the same page, which is not a limitation anyone can reason about.
//
// So on a React host an island is what it always was — the app's own component, fed by the store,
// emitting through the seam — rendered in place. What the island CONTRACT buys is unchanged: props
// come from declared `bind` keys, output goes to declared handlers, and the seam lens sees all of it.
// The only thing that goes away is the DOM wrapper nobody needed.
//
// Isolation is a separate axis and stays where it was: it decides whether the host's CSS reaches the
// island, not which tree the island renders in. A React host that does NOT own the DOM an island
// mounts into (markup rendered by a CMS, a slot filled imperatively) is the case the custom element
// still serves — that path remains, unchanged.
import {
  Children,
  cloneElement,
  createContext,
  createElement,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  applyOutput,
  outputEvents,
  defineArchipelago,
  disposeArchipelago,
  getArchipelagoStore,
  isSandbox,
  producerOf,
  registerIslandDefinition,
  registerMountedIsland,
  runWithWriteSource,
  type AnyArchipelagoConfig,
  type ArchipelagoConfig,
  type Channel,
  type HostBridge,
  type IslandElementOptions,
  type MotuFit,
  type Store,
  bindEntries,
  hostFedKeys,
  openIslandWindow,
  closeIslandWindow,
  regionIdOfStore,
  resolveHostBridge,
  type IslandSpec
} from '@motujs/core';
import type { ElementSpec, ReactElementSpec } from './bootstrap';
import { markRegionPresent } from './docks';

// `useLayoutEffect` warns under SSR; presence is client-only.
const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

interface ArchipelagoValue {
  config: AnyArchipelagoConfig;
  store: Store;
  /** Always a bridge — `resolveHostBridge` fills the warning no-op when the provider got none. */
  host: HostBridge;
  byTag: Map<string, ReactElementSpec>;
  /**
   * Tags registered by `define` rather than as a React component — an AngularJS island, or anything
   * else a non-React adapter registers.
   *
   * `byTag` filters on `'component' in e`, so those tags were absent from it and `<X.Island>` warned
   * "not in the element registry" for an island that WAS registered. A React page could therefore
   * never place a declared slot held by a non-React island, which makes a mixed region unplaceable
   * and `integrate check` unsatisfiable — the region declares a slot the host is unable to fill.
   */
  customTags: Set<string>;
  /**
   * What the islands want published this commit, flushed by the provider as ONE write.
   *
   * AN ISLAND MUST NOT WRITE THE STORE DIRECTLY, and that is the whole fix. Each island publishes its
   * own slice of the page's props from its own effect, so one value computed in one render reached
   * the store through N writes — and a subscriber told between two of them saw a combination no
   * render produced. acme's corpus holds `isCurrentWeek:true isOtherWeek:true`, where the second is
   * DEFINED as `!isCurrentWeek`.
   *
   * React runs effects child-first and parents last, so the provider's own effect is the one moment
   * after every island has said what it wants and before anything else runs. Nothing is asked of the
   * page: the staggering disappears from the mechanism rather than being avoided by a caller.
   */
  pending: Map<string, { value: unknown; source: string }>;
  /**
   * Flush what the islands enqueued, ONCE, after the commit that enqueued it.
   *
   * The provider's own effect used to be the only flush, on the reasoning that effects run
   * child-first and parents last. That holds for the commit that renders the PROVIDER — the mount —
   * and for nothing after it: when a page below re-renders with new props, React re-renders only that
   * subtree, the provider's effect never runs, and every island's contribution sits in `pending`
   * unread. The store then keeps the props of the FIRST render for the life of the page, and since a
   * bound key that HAS BEEN SET wins over the page's own prop, the island renders the mount-time
   * value forever. acme's annuaire spun on `loading: true` from the first paint with the fetch long
   * since settled.
   *
   * So the flush is scheduled by whoever enqueues, in a microtask: every island of the commit has run
   * its effect by then, so it is still ONE batched write, and it no longer depends on which component
   * happened to re-render.
   */
  schedule: () => void;
  /** Write everything enqueued as ONE batch. Idempotent: an empty queue is a no-op. */
  flush: () => void;
}

const ArchipelagoContext = createContext<ArchipelagoValue | null>(null);

/** An island's declared inputs, as `{ name, default }` — from the grouped contract or flat props. */
function declaredInputs(spec: ReactElementSpec): { name: string; default?: unknown }[] {
  const options = spec.options as { contract?: { input?: unknown[] }; props?: unknown[] } | undefined;
  const entries = options?.contract?.input ?? options?.props ?? [];
  return entries
    .map((p) => (typeof p === 'string' ? { name: p } : (p as { name: string; default?: unknown })))
    .filter((p) => p && typeof p.name === 'string');
}

/** Callback prop -> event name, from the grouped contract or the flat `events` map. */
function declaredOutputs(spec: ReactElementSpec): Record<string, string> {
  const options = spec.options as { contract?: { output?: Record<string, string> }; events?: Record<string, string> } | undefined;
  return options?.contract?.output ?? options?.events ?? {};
}

/** One line per (slot, key), so a page that re-renders 60 times a second says it once. */
const unpublishedWarned = new Set<string>();

function warnUnpublished(slot: string, key: string, owner: string): void {
  const mark = `${slot}:${key}`;
  if (unpublishedWarned.has(mark)) return;
  unpublishedWarned.add(mark);
  console.warn(
    `motu: <Island slot="${slot}"> was passed a prop bound to "${key}", which island "${owner}" ` +
      `produces — not published. The prop still renders this island; the store keeps the producer's ` +
      `value. Feed it from "${owner}"'s output, or stop passing it.`,
  );
}

export interface ArchipelagoProviderProps {
  config: AnyArchipelagoConfig;
  /** The project's element registry — the same one the lagoon and the custom-element path use. */
  elements: ElementSpec[];
  /** Outward seam for navigate/action intents. */
  host?: HostBridge;
  /** Initial store contents. */
  seed?: Record<string, unknown>;
  /** Inbound channels: host signals mirrored into the store. */
  channels?: Channel[];
  /**
   * Let go of the region's store when the last provider of it unmounts — what a PAGE wants: coming
   * back starts from the seed, as the page's own `useState` always did. Set by `createRegion`'s
   * `<X.Region>`; off for the lagoon, whose harness seeds a store and then remounts the tree and needs
   * the store to survive that. Ignored inside the lagoon (`isSandbox()`) even when set, because the
   * page view renders the application's own `<X.Region>` and is remounted the same way.
   */
  releaseOnUnmount?: boolean;
  children?: ReactNode;
}

/**
 * Declares an archipelago and puts its store in React context, so `<Island slot="…">` below can find
 * it. The store, the slot registry and the host bridge are the SAME ones the custom-element path
 * registers, so the debug overlay, `provide()` and channels behave identically either way.
 */
/**
 * A REGION LIVES AS LONG AS ITS PAGE.
 *
 * The provider reuses a registered store on purpose — StrictMode and Fast Refresh unmount and remount
 * it, and a new store would swap the region out from under islands already bound to the old one — but
 * nothing ever let go of it. So the store outlived the page: on shlink, leaving "Manage servers" and
 * coming back showed the list still filtered by the last term under an empty search box, and the page
 * had to re-seed `searchTerm` by hand (bench/evidence's blind mistake B3 is an agent deleting that line
 * as redundant). The page's own `useState` had never had that problem; adopting motu introduced it.
 *
 * Opt-in (`releaseOnUnmount`, which `<X.Region>` sets) and never inside the lagoon. Counted per region
 * id. When the LAST provider of a region unmounts, its store is disposed on the next
 * task — late enough that a remount in the same commit (StrictMode, Fast Refresh) cancels it, early
 * enough that coming back to the page starts from the seed. Only a store the PROVIDER created is ever
 * disposed: the lagoon and a host that call `defineArchipelago` themselves own theirs, and a store
 * pulled out from under the lagoon between its define and its render would leave the harness reading a
 * region that no longer exists.
 */
const providerMounts = new Map<string, number>();
const pendingDisposal = new Map<string, ReturnType<typeof setTimeout>>();
const providerCreated = new WeakSet<Store>();

export function ArchipelagoProvider({ config, elements, host, seed, channels, releaseOnUnmount = false, children }: ArchipelagoProviderProps): ReactElement {
  const value = useMemo<ArchipelagoValue>(() => {
    // The islands' DECLARED shape, for the seam lens. On the custom-element path `defineIsland` does
    // this; the React path defines no elements, so without this call the overlay knew every island's
    // store binds but none of its props, and reported both "No declared props" and — since coupling is
    // derived from those props' store keys — "No shared store keys". Debug-only and idempotent.
    // Self-registering entries (`define`) are left alone: they run defineIsland themselves.
    for (const entry of elements) {
      // Same widening `defineReactElement` does when it hands these options to `defineIsland`: the
      // registry types attributes per-prop, the element machinery by name.
      if ('component' in entry) {
        registerIslandDefinition(entry.tag, (entry.options ?? {}) as unknown as IslandElementOptions);
      } else if (typeof customElements !== 'undefined' && !customElements.get(entry.tag)) {
        // A SELF-REGISTERING island (an adapter's: AngularJS, a native renderer) is placed below by
        // `CustomElementIsland` as its TAG — which renders nothing until the tag is defined. The
        // element path defines the registry in `defineMotuApp`; this path never did, so such an island
        // mounted as an empty, unknown element and every flow on it found nothing to read or click.
        entry.define({});
      }
    }

    // defineArchipelago builds a NEW Store and re-registers every slot. React StrictMode and Fast
    // Refresh both re-run this, and a second call would silently swap the store out from under any
    // island already bound to the first one. Reuse the registered store when the id is already known.
    const existing = getArchipelagoStore(config.id);
    const store = existing ?? defineArchipelago(config, { host, seed, channels });
    if (!existing) providerCreated.add(store);
    const ctx: ArchipelagoValue = {
      config,
      store,
      host: resolveHostBridge(host),
      byTag: new Map(
        elements.filter((e): e is ReactElementSpec => 'component' in e).map((e) => [e.tag, e]),
      ),
      customTags: new Set(elements.filter((e) => !('component' in e)).map((e) => e.tag)),
      pending: new Map<string, { value: unknown; source: string }>(),
      schedule: () => {},
      flush: () => {},
    };
    let scheduled = false;
    ctx.flush = () => {
      scheduled = false;
      if (!ctx.pending.size) return;
      const entries = [...ctx.pending];
      ctx.pending.clear();
      ctx.store.batch(() => {
        // Attribution stays per key: the host feeding a declared host-fed key is a different fact
        // from an island publishing its own, and the lens reports them differently.
        for (const [key, { value: v, source }] of entries) {
          runWithWriteSource(source, () => ctx.store.set(key, v));
        }
      });
    };
    ctx.schedule = () => {
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => ctx.flush());
    };
    return ctx;
    // Keyed by archipelago id: the registration is global and one-shot, and re-running it on every
    // prop identity change would rebuild the store on each render of the host page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.id]);

  // WRITTEN AS ONE CHANGE, BEFORE PAINT.
  //
  // `useLayoutEffect`, not `useEffect`: a passive effect runs after the browser may already have
  // painted, so the store would lag the DOM by a frame on every update. The region is what siblings
  // read to decide what to show; it should be true by the time anything is shown.
  //
  // `setAll` inside a batch, so subscribers are told once. The point is not fewer notifications — it
  // is that no subscriber can observe the region between two of its own keys.
  //
  // ONLY THE HOST-FED KEYS. A key an island produces is not the page's to write, and passing one here
  // would be the laundering the ownership rules exist to stop; `hostFedKeys` is the same derivation
  // the island path uses, so the two cannot disagree about who owns what.
  // AFTER EVERY ISLAND, BY CONSTRUCTION. Effects run child-first, parent last, so by the time this
  // runs each island has enqueued whatever its props changed — and it lands as one notification.
  // The mount commit still flushes HERE, synchronously with the rest of the effects, so the region is
  // whole before anything reads it. Later commits are flushed by `schedule()` — see its note: they do
  // not reach this effect at all, which is the bug it used to hide.
  useEffect(() => {
    value.flush();
  });

  // THIS REGION IS ON SCREEN — what a dock claimed by another region reads to decide between "wait
  // for the dock" and "render at the fallback" (see `docks.tsx`). A LAYOUT effect, so a region placed
  // inside another one has registered before the outer root decides, in the same commit.
  useClientLayoutEffect(() => markRegionPresent(config.id), [config.id]);

  // The region's lifetime — see `providerMounts`. A passive effect, so content Suspense merely HIDES
  // keeps its region; only a real unmount counts.
  useEffect(() => {
    if (!releaseOnUnmount || isSandbox()) return undefined;
    const id = config.id;
    clearTimeout(pendingDisposal.get(id));
    pendingDisposal.delete(id);
    providerMounts.set(id, (providerMounts.get(id) ?? 0) + 1);
    return () => {
      const left = (providerMounts.get(id) ?? 1) - 1;
      if (left > 0) {
        providerMounts.set(id, left);
        return;
      }
      providerMounts.delete(id);
      const store = value.store;
      if (!providerCreated.has(store)) return;
      pendingDisposal.set(
        id,
        setTimeout(() => {
          pendingDisposal.delete(id);
          // Remounted meanwhile, or the registry already holds another store: not ours to drop.
          if (providerMounts.get(id) || getArchipelagoStore(id) !== store) return;
          disposeArchipelago(id);
        }, 0),
      );
    };
  }, [config.id, value, releaseOnUnmount]);

  // `createElement`, with the return type ANNOTATED — not JSX.
  //
  // Two constraints meet here. Left uninferred, `createElement(Context.Provider, …)` infers
  // `FunctionComponentElement<ProviderProps<…>>`, which React 19's types reject in a child position
  // (its `ReactPortal` requires `children`), so a host app on React 19 compiling motu's sources fails
  // with "ArchipelagoProvider cannot be used as a JSX component". Writing it as JSX fixes the type and
  // breaks the RUNTIME: this file is transformed by whatever the consumer uses, and a loader that does
  // not pick up the workspace's `jsx: react-jsx` emits a classic transform needing `React` in scope —
  // `ReferenceError: React is not defined`, at render, in a package that has no JSX anywhere else.
  // Annotating the return keeps the call plain and satisfies both type versions.
  return createElement(ArchipelagoContext.Provider, { value }, children);
}

/** The archipelago's store, for host code that needs to read or drive it (not for islands). */
export function useMotuStore(): Store {
  const ctx = useContext(ArchipelagoContext);
  if (!ctx) throw new Error('motu: useMotuStore must be used inside <ArchipelagoProvider>');
  return ctx.store;
}

/**
 * Read one region key from the host's own tree — the direction that only becomes legal once removal is
 * an EJECT rather than an unwrap (docs/plan-key-ownership.md, D1).
 *
 * A page that has handed a value's ownership to an island still has chrome of its own to render with
 * it (acme's week navigator shows the same progress the banner does). Before ownership, the page kept
 * deriving it a second time, which is two sources of truth for one number; this is the one source,
 * read. Eject materialises the call into `useState` + the producer's callback.
 *
 * Prefer `useRegion<Region>()` for typed reads — see below. This per-key form cannot derive the value
 * type from the key when the region is supplied explicitly: TypeScript stops inferring the remaining
 * type parameters as soon as one is given, so `K` falls back to its default and the result widens to
 * every value type in the region.
 */
export function useRegionValue<
  R = Record<string, unknown>,
  K extends keyof R & string = keyof R & string,
>(key: K): R[K] | undefined {
  const store = useMotuStore();
  const read = useCallback(() => store.get(key) as R[K] | undefined, [store, key]);
  return useSyncExternalStore(useStoreSubscribe(store), read, read);
}

/**
 * Read the region as a typed object — the form to reach for.
 *
 * ```ts
 * const { overallProgress = 0, completedCount = 0 } = useRegion<ActionsRegion>()
 * ```
 *
 * One type argument, and everything else follows: each property's type comes from the region, an
 * unknown key is a build error at the destructuring site, and defaults sit where they are read. It
 * also avoids the partial-inference trap of the per-key form.
 *
 * The object is rebuilt on every store change — destructure it, do not put it in a dependency list.
 */
export function useRegion<R = Record<string, unknown>>(): Partial<R> {
  const store = useMotuStore();
  const read = useCallback(() => store.snapshot() as Partial<R>, [store]);
  return useSyncExternalStore(useStoreSubscribe(store), read, read);
}

/**
 * The store's `subscribe` as a stable callback — React's own subscription primitive rather than a
 * hand-rolled `useEffect` + forced re-render.
 *
 * `useSyncExternalStore` is what this always wanted to be: it re-reads after every commit (so a store
 * written during render cannot tear), and it takes a server snapshot, which the `useReducer` version
 * had no answer for at all — a client component still renders on the server under Next.
 */
function useStoreSubscribe(store: Store): (onChange: () => void) => () => void {
  return useCallback((onChange: () => void) => store.subscribe(onChange), [store]);
}

export interface IslandProps {
  /** The slot this island fills, as declared in the archipelago config. */
  slot: string;
  /** Footprint. Structural islands branch on it; CSS-only strategies ignore it. */
  fit?: MotuFit;
  /** Escape hatch for a prop the archipelago does not declare (a page-local callback, say). */
  props?: Record<string, unknown>;
  className?: string;
  /**
   * The host page's OWN element for this slot — `<Island slot="x"><Panel a={a} /></Island>`.
   *
   * This is the "page seeds, store augments" shape. The page keeps writing its own JSX with its own
   * props; motu publishes those props into the region store and overrides them only where a sibling
   * has driven the key. Deleting the `<Archipelago>`/`<Island>` wrappers then leaves the page's own
   * markup rendering exactly as before — which is what makes removing motu a no-op rather than a
   * breakage. Without children, the island is rendered from the registry (the original path).
   */
  children?: ReactNode;
}

/**
 * Render the island registered for `slot`, in place, in the host's own React tree.
 *
 * Props are assembled exactly as `mountIsland` assembles them for the custom element — declared
 * defaults, then the archipelago's static `props`, then reactive `bind` values — so an island cannot
 * behave differently depending on which path mounted it.
 */
/** Stripped in production, like every other diagnostic here. */
declare const __MOTU_DEBUG__: boolean;
const DEBUG = typeof __MOTU_DEBUG__ !== 'undefined' && __MOTU_DEBUG__;

/**
 * NULL ISLANDS — the mutant `flow-mutation`'s null-island pass swaps in (constraint-loop item 2b).
 *
 * `defaults`: the slot renders its component from declared defaults and static props alone, deaf to
 * the region and to whatever the page handed it. `nothing`: the slot keeps its mount (so a flow's
 * `emit` to it still lands) and renders no component. If every flow still holds with a slot nulled,
 * the evidence does not constrain that island — an implementation ignoring every input satisfies it.
 *
 * Set only by the lagoon harness, between flows; a page never has an entry here.
 */
const nullIslands = new Map<string, 'defaults' | 'nothing'>();
export function setNullIsland(slot: string | null, mode?: 'defaults' | 'nothing' | null): void {
  if (slot === null) nullIslands.clear();
  else if (mode) nullIslands.set(slot, mode);
  else nullIslands.delete(slot);
}

export function Island({ slot, fit, props: extra, className, children }: IslandProps) {
  const ctx = useContext(ArchipelagoContext);
  if (!ctx) throw new Error(`motu: <Island slot="${slot}"> must be used inside <ArchipelagoProvider>`);

  const spec = ctx.config.islands.find((i) => i.slot === slot);
  const elementSpec = spec ? ctx.byTag.get(spec.element) : undefined;

  // Re-render on any store write. The store is a coarse notifier by design (one listener list, no
  // per-key subscriptions), so this mirrors what the custom element does: re-apply all binds on any
  // change. Islands are few and their renders cheap; a finer scheme would be optimising the wrong end.
  // Re-render on any store write. The store is a coarse notifier by design (one listener list, no
  // per-key subscriptions), so the revision is exactly the right snapshot: it changes when anything
  // changed, and is stable between writes.
  useSyncExternalStore(
    useStoreSubscribe(ctx.store),
    () => ctx.store.getRevision(),
    () => ctx.store.getRevision(),
  );

  // Output callbacks, built ONCE per island rather than per render.
  //
  // A fresh function identity every render is not merely wasteful: a component that lists its
  // callback in an effect's dependencies (a normal, correct thing to do) then re-runs that effect on
  // every render, and if the effect writes to the store the write re-renders the island and the loop
  // never settles. The handler only ever needs the archipelago's config, the store and the host, all
  // of which are stable for the life of the island.
  const handlers = useMemo(() => {
    const out: Record<string, (detail: unknown) => void> = {};
    if (!spec || !elementSpec) return out;
    for (const [callbackProp, eventName] of Object.entries(declaredOutputs(elementSpec))) {
      out[callbackProp] = (detail: unknown) => {
        // Tag the island as the writer, so the lens attributes store writes the same way it does for
        // an event dispatched by the custom element. `applyOutput` is shared with the element path:
        // declared `writes` first, then any `on` handler, so an island behaves the same either way.
        runWithWriteSource(slot, () => applyOutput(spec, eventName, detail, { store: ctx.store, host: ctx.host }));
      };
    }
    return out;
  }, [spec, elementSpec, slot, ctx.store, ctx.host]);

  // The page's own element for this slot, if it supplied one.
  const hosted = children != null && isValidElement(children) ? (Children.only(children) as ReactElement) : null;
  const hostedProps = (hosted?.props ?? {}) as Record<string, unknown>;

  // THE PAGE SEEDS. Publish the props the page passed into the region store, under the archipelago's
  // declared bind keys, so a sibling can read what this island was given without the page having to
  // hand its state to motu.
  //
  // Published on CHANGE, not on every render, and that is the whole subtlety: re-publishing an
  // unchanged prop on every render would clobber a sibling's write to the same key the moment
  // anything re-rendered. While the page keeps passing a value, the page owns it (the store is a
  // read-mirror); a key becomes store-owned only when the page stops passing it.
  const provided = useMemo(
    // DERIVED: every key an island binds that no island writes is fed by the host. The explicit
    // `provides` list is still honoured for a key nothing binds.
    () => hostFedKeys(ctx.config as AnyArchipelagoConfig),
    [ctx.config],
  );
  const publishedRef = useRef<Record<string, unknown>>({});
  useEffect(() => {
    if (!hosted || !spec?.bind) return;
    for (const [prop, key] of bindEntries(spec)) {
      if (!key || !(prop in hostedProps)) continue;
      // OWNED KEYS ARE NOT THE PAGE'S TO PUBLISH (docs/plan-key-ownership.md, D5).
      //
      // This is where a host-mediated coupling used to become invisible: the page computes a value
      // from what ANOTHER island did, passes it as a prop, and this loop publishes it under the
      // RECEIVING island's name. The store then looks fed and the real producer is nowhere. When the
      // key has a declared producer, the prop stays a prop — it renders this island and nothing else —
      // and the store keeps whatever the producer put there.
      const owner = producerOf(ctx.store, key);
      if (owner) {
        warnUnpublished(slot, key, owner);
        continue;
      }
      const value = hostedProps[prop];
      if (Object.is(publishedRef.current[key], value)) continue;
      publishedRef.current[key] = value;
      // Attributed to the HOST when the region declares the key as host-fed, and to the island
      // otherwise. The page passing a prop IS the host feeding the region, and calling it a write by
      // the island that received it made every fed key read as an island feeding itself — the same
      // mis-attribution that hid the page's coupling in the first place.
      const source = provided.has(key) ? 'host' : slot;
      // ENQUEUED, not written. The flush writes every island's contribution together — see
      // `pending`. Writing here is what let a subscriber see the region mid-update.
      ctx.pending.set(key, { value, source });
      // ...and ASK for that flush. The provider only re-renders when its own parent does, so an
      // island that re-rendered on its own would otherwise enqueue into a queue nobody reads.
      ctx.schedule();
    }
  });

  const wrapperRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!spec || !wrapperRef.current) return;
    // Make the island visible to the seam lens, which the custom-element path gets for free.
    return registerMountedIsland({ slot, element: spec.element, el: wrapperRef.current, spec, store: ctx.store });
  }, [slot, spec, ctx.store]);

  if (!spec) {
    console.warn(`motu: no island registered for slot "${slot}"`);
    return null;
  }
  if (!elementSpec) {
    // A NON-REACT ISLAND IS STILL AN ISLAND. Everything below assumes a React component taking props
    // and callbacks; an adapter-registered element takes PROPERTIES and emits DOM EVENTS. It is the
    // same island either way, so the slot renders — through the custom element it registered.
    if (ctx.customTags.has(spec.element)) {
      // Null islands apply here too: without this, a nulled self-registering island kept rendering,
      // and `null-island` reported the evidence as constraining nothing when it was the mutant that
      // never took effect.
      return createElement(CustomElementIsland, { slot, spec, ctx, fit, className, extra, nulled: nullIslands.get(slot) });
    }
    console.warn(`motu: slot "${slot}" wants <${spec.element}>, which is not in the element registry`);
    return null;
  }

  const Component = elementSpec.component;
  const resolved: Record<string, unknown> = {};

  // 1. Declared defaults, so an island renders from defaults alone here too — the rule the lagoon
  //    depends on, and the reason the app's own component never has to grow defaults it does not want.
  for (const input of declaredInputs(elementSpec)) {
    if (input.default !== undefined) resolved[input.name] = input.default;
  }
  // 2. Static props from the archipelago.
  Object.assign(resolved, spec.props ?? {});
  // A NULL ISLAND stops here: defaults and static props only (see `nullIslands`).
  const nulled = nullIslands.get(slot);
  // 3. Reactive binds.
  //
  //    Registry path (no children): an undefined store value must not clobber a declared default.
  //
  //    Hosted path (the page supplied the element): ONE precedence rule — the store wins when the key
  //    is bound and HAS BEEN SET, otherwise the page's own prop stands. `has()` rather than a value
  //    test, so a sibling that deliberately sets a key to `undefined` is honoured instead of silently
  //    falling back to the page.
  for (const [prop, key] of nulled ? [] : bindEntries(spec)) {
    if (!key) continue;
    if (hosted) {
      if (ctx.store.has(key)) resolved[prop] = ctx.store.get(key);
    } else {
      const value = ctx.store.get(key);
      if (value !== undefined) resolved[prop] = value;
    }
  }
  // 3b. Child islands: props this island's entry says are filled by another island. Only when the
  //     host did not pass them itself — the page composing its own JSX stays authoritative, exactly as
  //     it is for values (see the precedence note above).
  for (const [prop, childSlot] of Object.entries(spec.slots ?? {})) {
    if (hosted && prop in hostedProps) continue;
    resolved[prop] = createElement(Island, { slot: childSlot, key: childSlot });
  }

  // 4. Output: each declared callback routes to the archipelago's handler for that event name.
  //    Hosted path: the page's own handler still fires. motu OBSERVES the output; it does not take it
  //    over, or deleting the wrapper would silently drop wiring the page already had.
  if (hosted) {
    for (const [callbackProp, handler] of Object.entries(handlers)) {
      const pageHandler = hostedProps[callbackProp];
      resolved[callbackProp] = (detail: unknown) => {
        if (typeof pageHandler === 'function') (pageHandler as (d: unknown) => void)(detail);
        handler(detail);
      };
    }
  } else {
    Object.assign(resolved, handlers);
  }
  if (fit) resolved.fit = fit;
  Object.assign(resolved, extra ?? {});

  // display:contents — a real element for the lens to outline and for `data-motu-*` markers, with no
  // box of its own, so placing an island changes nothing about the page's layout.
  return createElement(
    'div',
    {
      ref: wrapperRef,
      className,
      'data-motu-island': spec.element,
      'data-motu-slot': slot,
      // Which REGION this island is drawn for — a screen holds several, and the state player and the
      // lens both need to tell them apart from the page.
      'data-motu-region': regionIdOfStore(ctx.store) ?? undefined,
      style: className ? undefined : { display: 'contents' },
    },
    // The island's own effects run BETWEEN these two, because React runs passive effects in tree
    // order. That is what ties a self-fetch to the island that fired it — see `openIslandWindow`.
    // Debug builds only: two fibers and two effects per island per commit is a real cost, and what
    // they buy is a row in the lens.
    DEBUG ? createElement(IslandWindow, { key: 'motu-window-open', tag: spec.element }) : null,
    nulled === 'nothing'
      ? null
      : hosted && !nulled
        ? cloneElement(hosted, resolved)
        : createElement(Component as never, resolved),
    DEBUG ? createElement(IslandWindow, { key: 'motu-window-close' }) : null,
  );
}

/**
 * A slot held by an island registered through an ADAPTER rather than as a React component.
 *
 * It is wired from the ARCHIPELAGO ALONE — `bind` in, `on` out — and reads nothing off the element.
 * That is deliberate rather than a shortcut: a `define`-only spec keeps its contract inside the
 * closure it hands the adapter, so there is no `declaredInputs` to consult here, and the declaration
 * is the only thing both sides already agree on.
 *
 * Props are set as PROPERTIES, not attributes: a bound value is an object (`criteria`, a field
 * schema), and an attribute would stringify it to "[object Object]".
 */
function CustomElementIsland({
  slot,
  spec,
  ctx,
  fit,
  className,
  extra,
  nulled,
}: {
  slot: string;
  spec: IslandSpec;
  ctx: ArchipelagoValue;
  fit?: string;
  className?: string;
  extra?: Record<string, unknown>;
  /** A null island (see `nullIslands`): `defaults` = static props only, `nothing` = no element at all. */
  nulled?: 'defaults' | 'nothing';
}) {
  const ref = useRef<HTMLElement | null>(null);
  const wrapper = useRef<HTMLDivElement | null>(null);
  // MOUNTED, for the harness's `emit` and the seam lens. `Island` registers through a wrapper ref only
  // the React branch attaches, so a self-registering island was never registered: the wiring probe
  // reported "this region mounts no island under that slot" over an island on screen.
  useEffect(() => {
    if (!wrapper.current) return;
    return registerMountedIsland({ slot, element: spec.element, el: wrapper.current, spec, store: ctx.store });
  }, [slot, spec, ctx.store]);
  useSyncExternalStore(
    (cb) => ctx.store.subscribe(cb),
    () => ctx.store.getRevision(),
    () => ctx.store.getRevision(),
  );

  // Outputs, attached once. Each declared event name routes through `applyOutput`, the same path the
  // custom-element host uses — so an island's declared `writes` behave identically in both.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // `writes` AND `on`, as `mountIsland` listens — a writes-only island (the usual shape: an event that
    // sets a key) dispatched its event into nothing here, and the key it owns never moved.
    const listeners = outputEvents(spec).map((eventName) => {
      const fn = (e: Event) => {
        const detail = (e as CustomEvent).detail;
        runWithWriteSource(slot, () => applyOutput(spec, eventName, detail, { store: ctx.store, host: ctx.host }));
      };
      el.addEventListener(eventName, fn);
      return [eventName, fn] as const;
    });
    return () => listeners.forEach(([name, fn]) => el.removeEventListener(name, fn));
  }, [slot, spec, ctx.store, ctx.host]);

  // Inputs, re-applied on every store revision — the same coarse re-apply the React path does.
  useEffect(() => {
    const el = ref.current as (HTMLElement & Record<string, unknown>) | null;
    if (!el) return;
    const props: Record<string, unknown> = { ...(spec.props ?? {}) };
    for (const [prop, key] of nulled ? [] : bindEntries(spec)) {
      if (!key) continue;
      const value = ctx.store.get(key);
      if (value !== undefined) props[prop] = value;
    }
    if (fit) props.fit = fit;
    if (!nulled) Object.assign(props, extra ?? {});
    for (const [k, v] of Object.entries(props)) el[k] = v;
  });

  return createElement(
    'div',
    {
      ref: wrapper,
      className,
      'data-motu-island': spec.element,
      'data-motu-slot': slot,
      // Which REGION this island is drawn for — a screen holds several, and the state player and the
      // lens both need to tell them apart from the page.
      'data-motu-region': regionIdOfStore(ctx.store) ?? undefined,
      style: className ? undefined : { display: 'contents' },
    },
    nulled === 'nothing' ? null : createElement(spec.element, { ref }),
  );
}

/**
 * Opens (with a tag) or closes (without) the island attribution window, from the commit phase.
 *
 * Renders nothing, and deliberately declares no dependency array: it must run on EVERY commit, since
 * the commit where an island re-fetches is exactly the one where its own effect re-runs. Cleanups are
 * not used — React runs every cleanup before every effect in a commit, so a cleanup-based close would
 * fire before the island it was meant to close around.
 */
function IslandWindow({ tag }: { tag?: string }) {
  useEffect(() => {
    if (tag) openIslandWindow(tag);
    else closeIslandWindow();
  });
  return null;
}


