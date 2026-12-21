// The "archipelago": one per legacy page. It declares islands (by named slot), gives them a shared
// Store, and a HostBridge for outward intents (navigation/actions). The page only drops thin
// <motu-island slot="…"> markers; all composition lives here, shipped in the composition root.

import type { DockInto, DockSlot } from './docks';
import { Store, declareProducers, declareReaders, noteIslandOutput } from './store';
import { installChannels, noteChannelReads, rawStore, type Channel } from './channel';
import { offerRegionToCoverage } from './sandbox';
import { runWithWriteSource, currentWriteSource } from './store';
import { runWithSource } from './provenance';
import type { EffectEntry } from '@motujs/types';

// Stripped in production (see the debug overlay). The mount registry below only tracks when this
// build-time constant is true; the typeof guard keeps it safe under bare Node/tsc.
declare const __MOTU_DEBUG__: boolean;
const DEBUG = typeof __MOTU_DEBUG__ !== 'undefined' && __MOTU_DEBUG__;

/**
 * The mode-specific outward channel. Islands stay host-agnostic and emit intents; the composition
 * root supplies a bridge that knows how to talk to the host (AngularJS $location, a hash router, …).
 */
export interface HostBridge {
  navigate(path: string): void;
  action(name: string, detail: unknown): void;
}

const warnHost: HostBridge = {
  navigate: (path) => console.warn(`motu: no host bridge configured; navigate intent -> ${path}`),
  action: (name) => console.warn(`motu: no host bridge configured; action intent -> ${name}`),
};

/**
 * The bridge an island's handlers receive: the host's own, or the warning no-op when none was given.
 *
 * ONE resolution for every mount path. The custom-element path always fell back to `warnHost`, but the
 * React path kept the raw option and handed `ctx.host!` to `applyOutput` — so a region created without
 * `useHost` gave its `on:` handlers `host === undefined`, and the first `host.action(...)` threw on the
 * click ("can't access property 'action', host is undefined") instead of warning. Optional at the
 * composition root means optional: a region whose islands never navigate must not need a bridge.
 */
export function resolveHostBridge(host: HostBridge | undefined): HostBridge {
  return host ?? warnHost;
}

export interface IslandContext {
  store: Store;
  host: HostBridge;
}

export interface IslandSpec<TRegion = Record<string, unknown>, TTag extends string = string> {
  /** Marker name the page references: <motu-island slot="member-results">. */
  slot: string;
  /**
   * Custom element tag to instantiate.
   *
   * `TTag` defaults to `string`, which is what an ocean needs. Narrow it to `keyof ElementTypes` (the
   * map `motu sync` generates) and two things follow: an unknown tag is a compile error rather
   * than a runtime warning, and the tag stays a LITERAL — without which nothing downstream can look
   * the island up to check the events this entry wires (`RegionWiringOk`).
   */
  element: TTag;
  /**
   * For a CATALOGUE region only: the discriminator this island renders, as it appears in the data.
   *
   * `slot` is motu's name for the island; this is the APP'S name for the row that summons it —
   * Twenty's `WidgetType.FIELDS`, a `ViewType.TABLE`. Keeping them separate matters because the check
   * that becomes possible (`checkCatalogue`) compares against captured rows and a codegen'd enum, and
   * neither of those has ever heard of a motu slot. Defaults to `slot` when the two coincide.
   */
  member?: string;
  /**
   * Keys this island CONSUMES without taking them as props — because the host's own store hands them
   * over directly.
   *
   * `bind` is the prop path and it is the only reader motu can see by itself. That is enough while
   * motu owns the store, and it is not enough for an application that already has one: Twenty's side
   * panel subscribes to `pageLayoutEditingWidgetId` from a Jotai atom, renders the settings for
   * whichever widget it names, and takes no prop for it at all. Declared reads make that reader
   * visible — without them the key is written by an island, read by nobody motu knows about, and the
   * `coupling` check reports a real coupling as one that escapes the archipelago.
   *
   * This is a CLAIM, not a wire: motu cannot enforce a store it does not own (see `foreign-store.ts`).
   * What it buys is that the claim can be contradicted — by the lens, and by a flow that moves the key
   * and asserts on what this island then renders.
   */
  reads?: readonly string[];
  /**
   * DECLARED, NOT YET BUILT — the survey's output before anyone implements it.
   *
   * Declaring a whole region up front is what makes parallel work safe: an agent branches from an
   * archipelago that already carries everyone else's ownership, so a second claim on a key fails in
   * their own branch instead of at merge. The cost, measured on a two-agent run, is that the region
   * is RED in every branch until the last island lands — `islands-registered` cannot find a tag whose
   * island nobody has written yet, and an agent can verify their island but not their region.
   *
   * `planned: true` separates the two questions. Ownership still counts this entry (that is the whole
   * point — conflicts must fail early), while the checks that ask "does it exist and mount?" skip it.
   *
   * It removes itself: once the island IS registered, the flag becomes an ERROR rather than a
   * courtesy, so the survey cannot quietly become a list of things nobody built.
   */
  planned?: boolean;
  /** Static properties set once on mount. */
  props?: Record<string, unknown>;
  /**
   * Props this island fills with ANOTHER island: prop name -> slot.
   *
   * Nesting was expressible in the page (`<Island slot="week-nav"><WeekNavigator ambassador={<Island
   * slot="ambassador-inline"/>} /></Island>`) and nowhere else, so the lagoon rendered the outer island
   * with holes and the region's own composition lived only in host JSX. Two islands are two islands
   * whether or not one sits inside the other's DOM — a navigator that owns which week is on screen is
   * not "environment" because it happens to contain a progress strip.
   *
   * Declared here for the same reason `bind` is: it is a fact about how THIS region composes, and the
   * same island may be nested in one region and standalone in another. The host's own JSX still wins
   * where it passes the prop itself — page seeds, region fills the rest.
   */
  slots?: Record<string, string>;
  /**
   * Reactively bind an element property to a store key (elementProp -> storeKey).
   *
   * The store key is `keyof TRegion`, so a region that declares its shape gets the binding checked by
   * the compiler: rename the key in the app and this fails to build. That matters because the page and
   * the archipelago otherwise name the same value twice and nothing links them — in acme the page
   * already called it `loadingReceived` while the store key was `receivedLoading`.
   *
   * `| undefined` is not an invitation to write one: it is what lets a region be declared with
   * `satisfies` (which `ProducedKeys` needs — see below), because an array literal of differently
   * shaped island entries infers each absent key as `?: undefined`. Readers skip falsy keys.
   */
  bind?: BindDeclaration<TRegion>;
  /**
   * Handle a CustomEvent the island emits; typically writes the store or fires a host intent.
   *
   * `| undefined` for the same reason as `bind`: it keeps a `satisfies`-declared region assignable.
   */
  on?: Record<string, ((detail: unknown, ctx: IslandContext) => void) | undefined>;
  /**
   * What this island's output ASKS THE HOST FOR: event name -> intent name.
   *
   * The declarative form of what `on` did with a function. An output that is not a store write is an
   * intent — "accept these baselines", "load more" — and the island cannot perform it: the result is
   * whatever the host then says the state is. Writing that as `on: { 'accept-requested': (d, ctx) =>
   * ctx.host.action('review-accept', d) }` works and is an expression position, which is the thing
   * `channelFrom` removed from the lagoon and `writes` removed from the page. Same reasoning here.
   *
   * A DECLARED SOURCE answers it (`intents` on the source instance), so the coupling is: island
   * declares what it asks for, source declares what it answers, and nothing in between is written by
   * hand. Unanswered intents fall through to the host bridge, which is what a navigate is.
   */
  intents?: Record<string, string | undefined>;
  /**
   * What this island's output WRITES: event name -> the store key it owns, or a map from fields of the
   * event's detail to keys. Declaring it does three things a handler function cannot:
   *
   *  1. it declares OWNERSHIP — nobody else may update those keys (see `producerOf`), which is what
   *     stops a page wiring two islands together through its own state (docs/plan-key-ownership.md);
   *  2. it makes the region's graph readable WITHOUT running it — event, key and reader are all
   *     declared, so the lens can draw the wiring before anything fires;
   *  3. it is EJECTABLE. Removing motu has to leave the coupling working, and a `useState` + callback
   *     prop can be generated from this mapping. It cannot be generated reliably from an arbitrary
   *     function body, which is why writing goes here and `on` keeps only what has no store effect
   *     (host intents).
   *
   * Declared on the region's wiring rather than on the island: the same island can own a key in one
   * region and be a pure consumer of it in another (D2).
   *
   * Ownership is about UPDATES, not first paint — a key is normally host-seeded and island-produced
   * afterwards (D4), so `seed` and this coexist.
   *
   *   writes: { 'new-count': 'newReceivedCount' }                       // detail IS the value
   *   writes: { 'week-progress': { overallProgress: 'overallProgress' } } // detail.field -> key
   */
  writes?: Record<string, (keyof TRegion & string) | Record<string, keyof TRegion & string> | undefined>;
}

/**
 * A region's declared shape.
 *
 * `TRegion` is the CONTRACT TYPE, and it is extracted from the host application — it contains no motu
 * import and it erases at runtime, so removing motu leaves it (and the page that uses it) untouched.
 * It defaults to an open record for the ocean, where there IS no app-side type to extract: region
 * state lives in `$scope` and motu declares it. Under a modern host, `motu archipelago verify`
 * requires the parameter, because there the page owns the state and motu must reference it rather
 * than restate it.
 */
/**
 * What an island reads: a list of region keys, and a map only where the names differ.
 *
 *   bind: ['profilsWaiting', 'isCurrentWeek', { stats: 'networkStats' }]
 *
 * A RENAME is a decision — the component's word for the value is not the region's, and someone chose
 * that. Everything else was transcription: `{ compactMode: 'compactMode', weekLoading: 'weekLoading' }`
 * said the same word twice per key, and a page's worth of that buries the two or three lines a
 * reviewer actually needs to look at. The plain record stays legal (nothing has to be rewritten).
 */
export type BindDeclaration<TRegion> =
  | readonly ((keyof TRegion & string) | Record<string, (keyof TRegion & string) | undefined>)[]
  | Record<string, (keyof TRegion & string) | undefined>;

/** A `bind` declaration in its long form: [prop, key] pairs, whichever form was written. */
export function bindEntries(spec: { bind?: BindDeclaration<never> | undefined }): [string, string][] {
  const bind = spec.bind;
  if (!bind) return [];
  const pairs = (record: Record<string, string | undefined>): [string, string][] =>
    Object.entries(record).filter((e): e is [string, string] => typeof e[1] === 'string');
  if (Array.isArray(bind)) {
    return bind.flatMap((entry) =>
      typeof entry === 'string'
        ? ([[entry, entry]] as [string, string][])
        : pairs(entry as Record<string, string | undefined>),
    );
  }
  return pairs(bind as Record<string, string | undefined>);
}

/**
 * What a region declares when it is a whole page: the props its screen needs, and — in the type only
 * — which screen that is.
 *
 * `props` is DATA and survives to runtime; the component is a phantom type parameter and does not
 * exist at all once TypeScript is done. That split is what lets an archipelago name an application
 * component without importing one.
 */
export interface PageDeclaration<P> {
  props: P;
  /**
   * Phantom: carries the component's props type without carrying the component. Never read.
   *
   * METHOD SYNTAX ON PURPOSE. A property-style `(props: P) => unknown` is checked contravariantly
   * under `strictFunctionTypes`, so no concrete declaration is assignable to the field's type and
   * every archipelago that declared a page failed to compile. A method is bivariant, which is what a
   * phantom marker wants: it exists to carry `P`, not to be called.
   */
  __page?(props: P): unknown;
}

/**
 * Declare that this archipelago IS a page, and pin the props to the real component's.
 *
 *     import type { LoginScreen } from '@/components/auth/login-screen'
 *     page: pageOf<typeof LoginScreen>({ authError: null }),
 *
 * The type argument is the COMPONENT, so renaming a prop on the screen fails here — which is the
 * whole point of writing it down. The value is the props the lagoon renders it with, and it is the
 * region's own answer to "what state is this page in", exactly as `seed` is for the islands.
 */
export function pageOf<C extends (props: never) => unknown>(
  props: C extends (props: infer P) => unknown ? P : never,
): PageDeclaration<C extends (props: infer P) => unknown ? P : never> {
  return { props };
}

/** The props a region's page takes, or `never` where the region declares no page. */
export type PagePropsOf<A> = A extends { page?: PageDeclaration<infer P> } ? ([P] extends [never] ? never : P) : never;

export interface ArchipelagoConfig<TRegion = Record<string, unknown>, TTag extends string = string> {
  id: string;
  islands: readonly IslandSpec<TRegion, TTag>[];
  /**
   * Store keys fed from OUTSIDE the region — the host's own, written through `provideToArchipelago`
   * or a channel.
   *
   * DERIVED, and only declarable for the case derivation cannot see: a key the host feeds that no
   * island binds. Host-fed is what is LEFT after ownership — every bound key an island does not write
   * is fed from outside, by definition, so listing them restated a subtraction the compiler can do
   * (`HostFedKeys`). The list also had to be maintained: sixteen entries in acme's actions region, each
   * of them a place to typo a key that `keyof TRegion` would have caught anyway.
  /**
   * Which of this region's keys are CLOSED SETS, for the coverage fold.
   *
   * Declared here rather than in `motu.config.json` because it is a fact about the KEY — `viewMode`
   * is one of three words wherever this region is mounted — and it travels with the region rather
   * than with a deployment. Everything else about coverage (whether it runs, where a corpus goes) is
   * a deployment fact and lives in the config.
   *
   * OPT-IN PER KEY, never inferred. A fingerprint reduces every other value to a category precisely
   * so that nothing identifying survives it; motu cannot tell an enum from an email address by
   * looking at one string, and guessing wrong writes a customer's data into a coverage report.
   */
  coverage?: { enums?: readonly (keyof TRegion & string)[] };
  /**
   * THE REGION'S ROOT COMPONENT — the application's own, imported.
   *
   * An archipelago is the scope of one root component. Usually that is a page; it does not have to be
   * (a root can arrange part of one), and nothing here assumes otherwise.
   *
   * This is where the region's ARRANGEMENT is declared, and declaring it here is what leaves only one
   * copy of it. Before, the prop -> island mapping was written twice — once in the page's JSX and once
   * in a hand-written lagoon frame — with nothing comparing them. The frame drifted every time: acme's
   * lagoon showed a `/forgot-password` heading that existed nowhere in the application, and its
   * annuaire rendered with no header at all, both under a green PASS.
   *
   * With a root declared, neither side composes. The page renders `<X.Root prop={…} />` using the
   * APPLICATION's own prop names and never writes a slot; the lagoon renders the same component with
   * islands in the same props and writes no JSX at all.
   *
   * A root the browser does not render — a native app's own screen composable — is an ELEMENT ROOT
   * (`elementRoot`, e.g. `nativeRoot` from @motujs/native-islands): the lagoon renders its custom element with
   * each island inside a child marked with the prop it fills, and the element composes them.
   */
  root?: unknown;
  /**
   * Which of the root's props an ISLAND fills: prop name -> slot.
   *
   * The app's vocabulary on the left, motu's on the right, mapped once. A page that never writes a
   * slot cannot put the wrong island in a prop, and a lagoon that never writes a prop cannot compose
   * the region differently from the page.
   *
   * EXCLUSIVE SLOTS take the object form. Two islands can be alternatives in one position — a sign-in
   * form and the "your link expired" banner — and the page expresses that by passing `null` for the
   * one that does not apply. The LAGOON has no page to do that, so it mounted both and previewed a
   * screen the application can never show. `when` / `unless` name the region key that decides, so the
   * preview makes the same choice the page makes:
   *
   *   slots: {
   *     authError: { slot: 'auth-error', when: 'authError' },
   *     form:      { slot: 'login-form', unless: 'authError' },
   *   }
   *
   * It is the LAGOON's condition only. The page still decides for itself, by passing a node or null —
   * declaring it here does not move that decision, it lets the preview follow it. To hold the PAGE to
   * "never both", declare the pair in `exclusive` as well.
   *
   * A WHOLE REGION can fill a prop too — `{ region: '<id>' }`, the id of another archipelago:
   *
   *   slots: { businessTeamPanel: { region: 'equipage' } }
   *
   * The child stays a region of its own — its islands, keys, seed, flows and address are its own, and
   * none of them count as this one's. The page places the child's composition in the prop
   * (`businessTeamPanel={<Equipage.Region><Equipage.Root /></Equipage.Region>}`); the lagoon shows a
   * PLACEHOLDER naming it, loaded in place only on request, so this region's flows and snapshots do
   * not depend on how the other one renders. An unknown id, a cycle, or a reference from a region with
   * no `root` is refused — see `regionRefProblems`.
   *
   * DOCKS — one region's island placed inside ANOTHER region's arrangement, declared on both sides:
   *
   *   // equipage (B) opens a place:      aside:   { dock: 'equipage-aside' }
   *   // base (A) puts its island there:  conseil: { slot: 'base-conseil', dockInto: { region: 'equipage', dock: 'equipage-aside' } }
   *
   * The island stays A's in every sense (keys, bindings, intents, ownership); only its DOM lands in B's
   * dock, through a portal from A's tree. When B is not on screen it renders where A's root places the
   * claim's prop (`fallback: 'none'` to render nowhere). B's root receives the dock prop from motu,
   * never from the page. See `dockProblems` and docs/proposals/docks.md.
   */
  slots?: Record<string, string | { slot: string; when?: string; unless?: string; dockInto?: DockInto } | RegionRef | DockSlot>;
  /**
   * Root props the HOST fills, and the application component that fills them: prop -> component.
   *
   * For region UI that reads no region key and writes none — acme's annuaire header is a title, a link
   * and two buttons acting on the member, none of it region state. Islanding it would invent an island
   * that binds nothing, so it is declared host-filled instead.
   *
   * A COMPONENT, never a hole. `hostSlots: ['header']` with nothing behind it blesses exactly the bug
   * this replaces — the lagoon rendering nothing there and calling it correct. Naming the component
   * means the preview shows the real one and only its PROPS are supplied as data.
   */
  hostSlots?: Record<string, unknown>;
  /**
   * Root props that are ALTERNATIVES: at most one of each group is non-null, in every render.
   *
   *   exclusive: [['accept', 'connect']]   // the accept bar, or the way to sign in — never both
   *
   * Moving a page to `root` turns `ready ? <A/> : <B/>` into two props, `a={ready ? <A/> : null}` and
   * `b={ready ? null : <B/>}`, and the guarantee the ternary had moves into a comment. Declaring the
   * group puts it back: `<X.Root>` takes one union per group, so the two-ternary shape is a COMPILE
   * error and the page writes one condition (`{...(ready ? { a: <A/> } : { b: <B/> })}`). A cast that
   * gets past the type is reported at runtime, the lagoon shows one alternative instead of a screen
   * the application can never draw, and `page-render` fails a page that renders two.
   *
   * Members are ROOT PROP names — the app's vocabulary, the left side of `slots` — and may be an island
   * slot, a host slot, a `{ region }` slot or a prop passed straight through: an island and the
   * skeleton that stands in for it is the common case, and the skeleton is not an island.
   *
   * `when`/`unless` on a slot are the LAGOON's choice of which alternative to show for a region key;
   * this is the PAGE's guarantee that only one is ever passed. They compose — inside a group the
   * lagoon shows the first member `when`/`unless` allows — and a `when`/`unless` pair on one key with
   * no group is reported, because it describes an either/or nothing enforces.
   */
  exclusive?: readonly (readonly string[])[];
  /**
   * The "new design" layout: HTML arranging the island slots (e.g. hero + toolbar + results). It is
   * rendered natively by <motu-archipelago name="id"> in the standalone app, and swapped in as a
   * whole region when previewing inside the legacy app. Shared so both stay in lock-step.
   */
  layout?: string;
  /**
   * Where the island LIST comes from.
   *
   * `placed` (the default): the page names its islands in source — `<X.Island slot="…">` — and every
   * declared slot must appear there. That is true of most pages and it is what makes `integrate
   * check` able to ask "is this wired".
   *
   * `catalogue`: the region's members are decided at RUNTIME, from data. Twenty's record page renders
   * widgets from a database row through a `WidgetType` enum — users add, remove, drag and resize them
   * — so there is no placement in source to check, and asking for one produces three findings that
   * cannot be true or false. Dashboards, CRMs and BI tools are all this shape.
   *
   * What stays checkable is the CONTRACT: every type the layout may contain declares what it reads and
   * writes, and ownership still has exactly one owner per key. Declaring the membership kind is what
   * lets the checks ask the answerable question instead of the unanswerable one.
   */
  membership?: 'placed' | 'catalogue';
  /**
   * THIS REGION IS A WHOLE PAGE, and here is what the page needs to render.
   *
   * A region is a group of islands that share state. SOME regions are also a PAGE — the thing a route
   * renders, with its own component in the application — and that is a different claim: it says there
   * is one screen this region is the whole of, and that screen can be rendered on its own.
   *
   * Declaring it earns two things nothing else can give:
   *
   *   - the lagoon can render the APPLICATION'S OWN PAGE (`?view=page`), not just motu's arrangement
   *     of the islands, so `page-render` can ask whether the page reaches the slots it names;
   *   - the props are TYPED against the real component, so the question that blocked this — "what does
   *     that screen need in order to render?" — is answered by the compiler instead of guessed.
   *
   * WHAT LIVES HERE IS THE TYPE AND THE DATA, never the component. The archipelago must stay 100%
   * motu or `removal-check` strips it instead of deleting it, so the component is named by a TYPE-ONLY
   * import (which erases) and supplied at runtime by the lagoon overrides. The compiler holds the two
   * halves together; nothing at runtime imports the application from here.
   *
   *     import type { LoginScreen } from '@/components/auth/login-screen'
   *     page: pageOf<typeof LoginScreen>({ authError: null }),
   *
   * ABSENT MEANS "a group of islands", which is a perfectly good thing for a region to be and stays
   * the default. This is not required and will not become required: an archipelago is host-agnostic —
   * an ocean's region has no React component to point at — and a region can legitimately be a panel
   * rather than a page.
   */
  // `any` rather than `never` or `unknown`: this field only has to ACCEPT every concrete declaration.
  // The precise type is recovered where it matters — `PagePropsOf<A>` reads it from the archipelago's
  // own inferred type at the call site, which is what types the lagoon override.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page?: PageDeclaration<any>;
  /**
   * The region's INBOUND seam, named.
   *
   * `writes` says which island updates a key, and everything motu can enforce about ownership follows
   * from that declaration existing. The other direction had none: a key bound by an island and written
   * by no island was "host-fed" — derived, anonymous, and therefore unenforceable. Nothing could say
   * that the page and the lagoon must feed it from the SAME logic, so they drifted, and the framework
   * had only a guideline to offer.
   *
   * Naming the producer closes that. Each entry points at an APPLICATION module — the page's own data
   * source — and lists the keys it produces:
   *
   *   sources: {
   *     results: { module: '@/app/dashboard/directory/directory-source',
   *                produces: ['members', 'total', 'loading', 'loadingMore', 'facetCounts'] },
   *   }
   *
   * It is a reference, not an implementation: the module belongs to the app and survives motu's
   * removal, while this declaration goes with motu. What it buys is checkable — every host-fed key has
   * exactly one declared producer, and both the page and the lagoon must install THAT module rather
   * than restate what it does.
   */
  sources?: Readonly<
    Record<
      string,
      | {
          /**
           * The source itself, IMPORTED from the application beside the thing it describes.
           *
           * It used to be named here as a `module` + `symbol` string pair, which meant the same fact
           * was written in two files with a check to keep them agreeing — a symptom, not a safety
           * property. A reference cannot disagree with itself, and the module a channel installs is
           * the module this points at, by construction rather than by inspection.
           */
          create(...args: never[]): unknown;
          produces: readonly (keyof TRegion & string)[];
          /**
           * The backend this source touches — `{ table: 'shots', operation: 'select' }`,
           * `{ rpc: 'accept_shots' }`, `{ route: '/api/x', method: 'GET' }`.
           *
           * The SOURCE's reach, not the island's. A source reads inside a channel, at region level and
           * outside any island's window, so charging its tables to whichever island was rendering
           * would report a correct declaration as a violation. An island that reaches a backend
           * DIRECTLY declares its own in `contract.effects`, which is the same list in the same
           * vocabulary — one concept, declared wherever the reaching actually happens.
           */
          reaches?: readonly EffectEntry[];
        }
      // A key no channel installs — the page fetches it itself. There is nothing to reference, so the
      // module is still named: it is what `motu integrate check` holds the page to.
      | { module: string; produces: readonly (keyof TRegion & string)[]; reaches?: readonly EffectEntry[] }
    >
  >;
}

/**
 * The keys a region declares as island-produced, as a union.
 *
 * Only meaningful when the config keeps its literal types — declare it with `satisfies
 * ArchipelagoConfig<Region>` rather than a type annotation, or every `produces` entry widens to
 * `keyof Region` and this yields the whole region.
 */
export type ProducedKeys<A> = A extends { islands: readonly (infer I)[] } ? ProducesOf<I> : never;

/** Distributes over the island union; an entry without `writes` contributes nothing. */
type ProducesOf<I> = I extends { writes: infer W } ? KeysIn<W[keyof W]> : never;

/** A `writes` value is the key itself, or a map of detail fields to keys. */
type KeysIn<V> = V extends string ? V : V extends Record<string, infer K> ? (K extends string ? K : never) : never;

/** Every store key an island reads, as a union. Entries without `bind` contribute nothing. */
export type BoundKeys<A> = A extends { islands: readonly (infer I)[] } ? BindsOf<I> : never;
type BindsOf<I> = I extends { bind: infer B }
  ? B extends readonly (infer E)[]
    ? E extends string
      ? E
      : E[keyof E] & string
    : B[keyof B] & string
  : never;

/**
 * Host-fed keys, DERIVED: bound by an island, written by none.
 *
 * This is the whole of `provides`, computed. It is also why nothing can be "unowned" any more: a key
 * either has an island that writes it, or the host feeds it, and there is no third case.
 */
export type HostFedKeys<A> = Exclude<BoundKeys<A>, ProducedKeys<A>>;

/** Every key a declared source claims to produce. */
export type SourcedKeys<A> = A extends { sources: infer S }
  ? S[keyof S] extends { produces: readonly (infer K)[] }
    ? K extends string
      ? K
      : never
    : never
  : never;

/**
 * Host-fed, and claimed by no declared source — the keys nobody has said who feeds.
 *
 * `true` while a region declares no `sources` at all (adoption is per region, like ownership was);
 * once it declares one, every host-fed key has to be accounted for.
 */
export type RegionSourcesOk<A> = [SourcedKeys<A>] extends [never]
  ? true
  : [Exclude<HostFedKeys<A>, SourcedKeys<A>>] extends [never]
    ? true
    : ['host-fed but produced by no declared source:', Exclude<HostFedKeys<A>, SourcedKeys<A>>];

/** Bound, but claimed by nobody. Empty by construction now that host-feeding is the default. */
/**
 * A key more than one ISLAND writes — the thing ownership exists to forbid.
 *
 * Grouped by ELEMENT, not by slot: one island placed twice (acme's filter panel, desktop + mobile) is
 * one producer and stays legal. `ProducedKeys` cannot answer this — it is a union over every island,
 * so two writers of one key collapse into the same member — which is why the walk is per island.
 *
 * This replaces `UnownedKeys` and `DisputedKeys`, both of which were `never` BY CONSTRUCTION.
 * `UnownedKeys` excluded `HostFedKeys`, which is itself `Exclude<BoundKeys, ProducedKeys>`, so every
 * bound key fell in one side or the other and nothing was ever left over; `DisputedKeys` needed
 * `provides`, which no region has used since `HostFedKeys` began deriving it. So the one REQUIRED
 * check on every region resolved to `true` for every region that exists, and a second island claiming
 * a key compiled cleanly — proved by writing exactly that and watching `tsc` pass.
 */
type ElementOf<I> = I extends { element: infer E } ? E : never;
type WritersOtherThan<Is extends readonly unknown[], El, Acc = never> = Is extends readonly [infer H, ...infer T]
  ? WritersOtherThan<T, El, ElementOf<H> extends El ? Acc : Acc | ProducesOf<H>>
  : Acc;
type DupWalk<All extends readonly unknown[], Rest extends readonly unknown[] = All, Acc = never> =
  Rest extends readonly [infer H, ...infer T]
    ? DupWalk<All, T, Acc | (ProducesOf<H> & WritersOtherThan<All, ElementOf<H>>)>
    : Acc;
export type DuplicateProducers<A> = A extends { islands: infer Is extends readonly unknown[] } ? DupWalk<Is> : never;

/**
 * Ownership as a COMPILE failure rather than a report.
 *
 * `verify` can only say these things after the fact, in a separate step someone has to run. They are
 * set operations over declarations the compiler already holds, so they can be a build error instead —
 * in the same loop as the edit that caused them, with `tsc`'s already-machine-readable output. One
 * line per region:
 *
 *   const _ownership: RegionOwnershipOk<typeof actionsArchipelago> = true;
 *
 * Resolves to `true` when every bound key has exactly one owner, and otherwise to a labelled tuple —
 * so the error names the offending keys rather than just failing.
 *
 * What CANNOT move here, and is why `verify` still exists: whether a declared output ever fires, and
 * whether a declaration is HONEST. Both are runtime facts; types can only check consistency.
 */
export type RegionOwnershipOk<A> = [DuplicateProducers<A>] extends [never]
  ? true
  : ['written by more than one island — a key has ONE producer:', DuplicateProducers<A>];

/** The CustomEvent names an island declares as outputs, from its element spec's contract. */
export type EventsOf<E> = E extends { options: { contract: { output: infer O } } }
  ? O[keyof O] & string
  : never;

/**
 * Wiring as a COMPILE failure: every event an island entry wires must be one the island declares.
 *
 * This is the last silently-dead declaration. `writes: { 'week-progres': 'x' }` is a well-typed
 * mapping onto a well-typed key — nothing about it is wrong except that no island will ever dispatch
 * it, which used to be discoverable only by running the region and noticing nothing moved.
 *
 * It needs the project's tag -> element-spec map, which `motu sync` generates beside the
 * registry; pass it as `TElements`. Type-only, so the archipelago gains no runtime dependency on the
 * island modules:
 *
 *   const _wiring: RegionWiringOk<typeof actionsArchipelago, ElementTypes> = true;
 *
 * Checked PER ISLAND when the config is declared through `archipelago()` — wiring island A to island
 * B's event fails, not just a typo. A `satisfies`-declared config degrades to the project's whole
 * event vocabulary, because its entries lose the correlation between `element` and `writes`.
 */
export type RegionWiringOk<A, TElements> = [Undeclared<A, TElements>] extends [never]
  ? true
  : ['wired to an event its island does not declare:', Undeclared<A, TElements>];

type Undeclared<A, TElements> = A extends { islands: readonly (infer I)[] } ? PerIsland<I, TElements> : never;

/**
 * Distributes over the entries, so each one's events are checked against ITS OWN island.
 *
 * This is only precise because the config is declared through `archipelago()`: a `satisfies` array
 * literal is normalised into a union whose members no longer carry their own `element` beside their
 * own `writes`, and the best you can do there is compare against the project's whole vocabulary —
 * which catches a typo but not island A wired to island B's event.
 */
type PerIsland<I, TElements> = I extends { element: infer Tag }
  ? Tag extends keyof TElements
    ? Exclude<WiredEvents<I>, EventsOf<TElements[Tag]>>
    : never
  : never;

/** Every event name an island entry mentions, in `writes` or in `on`. */
// `intents` too: its KEY is the island's own event name (its value is what the host is asked for), so a
// misspelling there is the same silently-dead declaration `writes` and `on` are checked for — the
// intent simply never fires, and nothing but a run would have shown it.
type WiredEvents<I> =
  | (I extends { writes: infer W } ? keyof W & string : never)
  | (I extends { on: infer H } ? keyof H & string : never)
  | (I extends { intents: infer N } ? keyof N & string : never);

/**
 * The half of a region the HOST may still assign — everything it does not declare an island to
 * produce. Put it where the page already declares its shape (`… satisfies HostRegion<R, typeof arch>`)
 * and assigning a produced key becomes a compile error naming the file that was doing the laundering.
 *
 * Named `…Of` because it derives the split FROM an archipelago, which is motu's own type — so this one
 * belongs to motu's side and page code should not name it. The app-facing spelling is
 * `HostRegion<TRegion, TProducedKeys>` in `@motujs/types`: same concept, its own keys, and it survives
 * motu's removal because that package does. The two are asserted to agree by `ProducedKeysAre`.
 */
export type HostRegionOf<R, A> = Omit<R, ProducedKeys<A> & keyof R>;

/**
 * Compile-time cross-check between an app-side host/produced split and what the archipelago declares.
 *
 * Resolves to `true` when they agree, and to a labelled tuple when they do not — so the type error
 * shows which keys are missing on which side:
 *
 *   type _Check = ProducedKeysAre<typeof actionsArchipelago, 'overallProgress' | 'completedCount'>;
 *   const _check: _Check = true;   // fails to compile when the two drift apart
 */
export type ProducedKeysAre<A, Expected extends string> = [ProducedKeys<A>] extends [Expected]
  ? [Expected] extends [ProducedKeys<A>]
    ? true
    : ['declared by the app but not in any `produces`:', Exclude<Expected, ProducedKeys<A>>]
  : ['in `produces` but still assignable by the host:', Exclude<ProducedKeys<A>, Expected>];

/**
 * Phantom carrier for a region's app-side TYPE.
 *
 * `satisfies ArchipelagoConfig<ActionsRegion>` checks the config but throws the region type away —
 * `typeof actionsArchipelago` remembers the literals and nothing else. Declaring through `archipelago()`
 * brands the result so a consumer (`createRegion`) can recover the type without being told it again.
 * Optional and never assigned: it erases completely.
 */
export interface RegionBrand<TRegion> {
  readonly __region?: TRegion;
}

/** The region type carried by a branded config, or an open record when there is none. */
export type RegionOf<C> = C extends RegionBrand<infer R> ? (unknown extends R ? Record<string, unknown> : R) : Record<string, unknown>;

/**
 * A ROOT RENDERED BY A CUSTOM ELEMENT instead of a component the page imports: the application's
 * arrangement lives where the browser cannot run it (an Android screen composable), so what the
 * lagoon mounts is an element that composes it there. The lagoon renders `<tag {...attributes}>` with
 * one child per filled prop — `<div data-motu-root-slot="<prop>">` holding the island — exactly the
 * props `<X.Root>` would have passed a component, so `slots`, `when`/`unless` and `exclusive` apply
 * unchanged.
 */
export interface ElementRoot {
  readonly motuElementRoot: string;
  readonly attributes?: Readonly<Record<string, string>>;
}

/** Declare an element root: the custom element's tag and the attributes it is rendered with. */
export function elementRoot(tag: string, attributes: Record<string, string> = {}): ElementRoot {
  return { motuElementRoot: tag, attributes };
}

export function isElementRoot(root: unknown): root is ElementRoot {
  return !!root && typeof root === 'object' && typeof (root as { motuElementRoot?: unknown }).motuElementRoot === 'string';
}

/** The attribute marking the child of an element root that holds the island filling one prop. */
export const ROOT_SLOT_ATTRIBUTE = 'data-motu-root-slot';

/** A root slot's name, whichever form it was declared in. */
export function slotNameOf(entry: string | { slot: string }): string {
  return typeof entry === 'string' ? entry : entry.slot;
}

/**
 * A root prop filled by ANOTHER REGION rather than by an island: `{ region: '<archipelago id>' }`.
 *
 * A string id, not the archipelago object. An import would make the reference typo-proof, and it
 * would also make a cycle (A fills a slot with B, B with A) an ES-module cycle — one of the two configs
 * read in its temporal dead zone, a `ReferenceError` at boot instead of the error naming the cycle.
 * The id is also how a region is addressed everywhere else: `?region=<id>`, `motu archipelago verify
 * <id>`. What an import would have caught at compile time, `region-ref` catches statically.
 */
export interface RegionRef {
  region: string;
}

/** The region a root slot entry refers to, or undefined when an island fills it. */
export function regionRefOf(entry: unknown): string | undefined {
  if (!entry || typeof entry !== 'object') return undefined;
  const region = (entry as { region?: unknown }).region;
  return typeof region === 'string' ? region : undefined;
}

/** prop -> referenced region id, for every root prop this config fills with another region. */
export function regionRefs(config: { slots?: Record<string, unknown> }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [prop, entry] of Object.entries(config.slots ?? {})) {
    const ref = regionRefOf(entry);
    if (ref !== undefined) out[prop] = ref;
  }
  return out;
}

/** Every region and what it references — the plain-data graph both the lagoon and the CLI build. */
export type RegionRefGraph = Record<string, { root: boolean; refs: Record<string, string> }>;

/** One reason a region reference cannot be honoured. */
export interface RegionRefProblem {
  /** `unknown`: no region has that id. `cycle`: following references comes back. `no-root`: the
   *  referencing region declares no `root`, so it has no prop for the region to fill. */
  kind: 'unknown' | 'cycle' | 'no-root';
  region: string;
  prop: string;
  ref: string;
  /** For a cycle: the ids walked, first and last the same (`['a', 'b', 'a']`). */
  path?: string[];
  message: string;
}

/** The graph, from live configs (the lagoon's registry). */
export function regionRefGraph(configs: Record<string, { root?: unknown; slots?: Record<string, unknown> }>): RegionRefGraph {
  const graph: RegionRefGraph = {};
  for (const [id, config] of Object.entries(configs)) graph[id] = { root: Boolean(config.root), refs: regionRefs(config) };
  return graph;
}

/**
 * Every reference in the graph that cannot be honoured — REFUSED, never rendered as something else.
 *
 * One function for both readers: the lagoon (which refuses to load the slot) and `motu archipelago
 * verify` (which errors), so the two cannot disagree about which references are broken.
 *
 * A cycle is reported once per edge that lies on it, each with the path from that edge's region, so
 * every region in the loop gets its own error and the report names the loop the same way from any
 * side. A self-reference is the one-edge cycle.
 */
export function regionRefProblems(graph: RegionRefGraph): RegionRefProblem[] {
  const problems: RegionRefProblem[] = [];
  /** A path from `from` back to `target`, following references, or null. */
  const pathBack = (from: string, target: string, seen = new Set<string>()): string[] | null => {
    if (from === target) return [target];
    if (seen.has(from)) return null;
    seen.add(from);
    for (const next of Object.values(graph[from]?.refs ?? {})) {
      const rest = pathBack(next, target, seen);
      if (rest) return [from, ...rest];
    }
    return null;
  };
  for (const [region, node] of Object.entries(graph)) {
    for (const [prop, ref] of Object.entries(node.refs)) {
      if (!node.root) {
        problems.push({
          kind: 'no-root', region, prop, ref,
          message:
            `region "${region}" fills \`${prop}\` with region "${ref}" but declares no \`root\` — a region ` +
            `reference fills a ROOT prop, so declare the application's own component as \`root\``,
        });
      }
      if (!(ref in graph)) {
        problems.push({
          kind: 'unknown', region, prop, ref,
          message:
            `region "${region}" fills \`${prop}\` with region "${ref}", and no region has that id ` +
            `(known: ${Object.keys(graph).join(', ') || 'none'})`,
        });
        continue;
      }
      const back = pathBack(ref, region);
      if (back) {
        const path = [region, ...back];
        problems.push({
          kind: 'cycle', region, prop, ref, path,
          message:
            `region "${region}" fills \`${prop}\` with region "${ref}", which leads back to it: ` +
            `${path.join(' → ')} — a region cannot contain itself`,
        });
      }
    }
  }
  return problems;
}

/**
 * Should the LAGOON mount this root slot, given what the region holds?
 *
 * `when`/`unless` name a region key. A slot with neither always mounts, which is every slot that is
 * not one of an exclusive pair.
 */
export function slotShows(entry: string | { slot: string; when?: string; unless?: string }, state: Record<string, unknown>): boolean {
  if (typeof entry === 'string') return true;
  if (entry.when && !state[entry.when]) return false;
  if (entry.unless && state[entry.unless]) return false;
  return true;
}

/** What `exclusiveProblems` reads: the root's declarations, plus the root's own props when known. */
export interface ExclusiveDeclaration {
  root?: unknown;
  slots?: Record<string, unknown>;
  hostSlots?: Record<string, unknown>;
  exclusive?: readonly (readonly string[])[];
}

/** One reason an `exclusive` declaration cannot be honoured. */
export interface ExclusiveProblem {
  /** `no-root`: nothing passes the props. `size`: a group of fewer than two distinct members.
   *  `unknown`: a member that is not a prop of the root. `overlap`: a prop in two groups. */
  kind: 'no-root' | 'size' | 'unknown' | 'overlap';
  group: readonly string[];
  prop?: string;
  message: string;
}

/**
 * Every way a region's `exclusive` groups are wrong — one function for the CLI and anything else that
 * asks, so they cannot disagree.
 *
 * `rootProps` is the root component's own prop names when the caller could read them. Without it a
 * member that is neither a slot nor a host slot is TRUSTED as a pass-through prop rather than called
 * unknown: the alternative is an error on every skeleton, which is the case this exists for.
 */
export function exclusiveProblems(config: ExclusiveDeclaration, rootProps?: readonly string[]): ExclusiveProblem[] {
  const groups = config.exclusive ?? [];
  if (!groups.length) return [];
  const out: ExclusiveProblem[] = [];
  if (!config.root) {
    for (const group of groups) {
      out.push({
        kind: 'no-root',
        group,
        message:
          `exclusive group [${group.join(', ')}] on a region with no \`root\` — nothing passes these as props, ` +
          `so nothing can be held to "at most one"`,
      });
    }
    return out;
  }
  const declared = new Set([...Object.keys(config.slots ?? {}), ...Object.keys(config.hostSlots ?? {})]);
  const known = rootProps ? new Set([...declared, ...rootProps]) : undefined;
  const seenIn = new Map<string, readonly string[]>();
  for (const group of groups) {
    const members = [...new Set(group)];
    if (members.length < 2) {
      out.push({
        kind: 'size',
        group,
        message: `exclusive group [${group.join(', ')}] has ${members.length} distinct member(s) — an either/or needs two`,
      });
    }
    for (const prop of members) {
      if (known && !known.has(prop)) {
        out.push({
          kind: 'unknown',
          group,
          prop,
          message: `exclusive group [${group.join(', ')}] names \`${prop}\`, which is not a prop of the root, a slot or a host slot`,
        });
      }
      const earlier = seenIn.get(prop);
      if (earlier) {
        out.push({
          kind: 'overlap',
          group,
          prop,
          message:
            `\`${prop}\` is in two exclusive groups ([${earlier.join(', ')}] and [${group.join(', ')}]) — ` +
            `merge them into one group, or the guarantee each makes is not the one you meant`,
        });
      } else {
        seenIn.set(prop, group);
      }
    }
  }
  return out;
}

/**
 * The groups a set of root props breaks: every group where more than one member is non-null.
 * What `<X.Root>` reports when a cast got past the type.
 */
export function exclusiveViolations(
  config: { exclusive?: readonly (readonly string[])[] },
  props: Record<string, unknown>,
): { group: readonly string[]; set: string[] }[] {
  const out: { group: readonly string[]; set: string[] }[] = [];
  for (const group of config.exclusive ?? []) {
    const set = [...new Set(group)].filter((p) => props[p] != null);
    if (set.length > 1) out.push({ group, set });
  }
  return out;
}

/**
 * Keep the FIRST non-null member of each exclusive group and null the rest — the lagoon's choice,
 * since it has no page to make one. Returns the props unchanged when no group applies.
 */
export function keepOneAlternative<P extends Record<string, unknown>>(
  config: { exclusive?: readonly (readonly string[])[] },
  props: P,
): P {
  const groups = config.exclusive ?? [];
  if (!groups.length) return props;
  const out: Record<string, unknown> = { ...props };
  for (const group of groups) {
    let kept = false;
    for (const prop of group) {
      if (out[prop] == null) continue;
      if (kept) out[prop] = null;
      else kept = true;
    }
  }
  return out as P;
}

/**
 * Pairs of root props declared `when: k` and `unless: k` on the same key that NO exclusive group
 * covers. The lagoon treats them as alternatives; nothing holds the page to it.
 */
export function undeclaredAlternatives(config: ExclusiveDeclaration): { key: string; when: string; unless: string }[] {
  const when = new Map<string, string[]>();
  const unless = new Map<string, string[]>();
  for (const [prop, entry] of Object.entries(config.slots ?? {})) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as { when?: unknown; unless?: unknown };
    if (typeof e.when === 'string') when.set(e.when, [...(when.get(e.when) ?? []), prop]);
    if (typeof e.unless === 'string') unless.set(e.unless, [...(unless.get(e.unless) ?? []), prop]);
  }
  const covered = (a: string, b: string) => (config.exclusive ?? []).some((g) => g.includes(a) && g.includes(b));
  const out: { key: string; when: string; unless: string }[] = [];
  for (const [key, ws] of when) {
    for (const w of ws) for (const u of unless.get(key) ?? []) if (!covered(w, u)) out.push({ key, when: w, unless: u });
  }
  return out;
}

/** Every slot a config declares, as a union — literal only when declared through `archipelago()`. */
export type SlotsOf<C> = C extends { islands: readonly (infer I)[] } ? (I extends { slot: infer S } ? (S extends string ? S : never) : never) : never;

/**
 * The tag union a second type argument names — whichever of the two forms it was given in.
 *
 * A bare union (`'x-a' | 'x-b'`) is the tags themselves and stays exactly what it was, which is what
 * every archipelago written before the elements map existed passes. An ELEMENTS MAP (`ElementTypes`,
 * or a `Pick<>` of it) is keyed by tag, so the tags are its keys — and unlike the bare union it also
 * carries each tag's contract, which is what `wiring` needs. Passing the map is therefore strictly
 * better: same narrowing, plus a checkable wiring claim.
 */
export type TagsOf<T> = [T] extends [string] ? T : keyof T & string;

/**
 * The cross-checks a region ASSERTS, passed as the declaration's second argument.
 *
 * These were three `const _x: Check<typeof arch> = true` lines under every archipelago, and the
 * repetition was not the problem with them — a file that simply omitted all three looked identical to
 * one that asserted all three, so the checks were opt-in by silence. Making this parameter REQUIRED is
 * the whole point: a region cannot be declared without saying, at minimum, that its keys are owned.
 *
 * Every property is the check's own result type, so the value is always the literal `true` and a
 * failure is a type error ON THAT PROPERTY — naming the offending keys, the way the constants did.
 * The optional ones are optional because adoption is per region (a region with no `sources` has
 * nothing for `sourced` to say, and one whose project has no generated elements map cannot state
 * `wiring`); omitting one skips it, exactly as omitting its `const` used to.
 *
 * Named `sourced` rather than `sources` on purpose: the CLI's text readers look for `sources:` to find
 * a config's declared sources, and a second `sources:` in the same file would be the first thing they
 * found.
 */
/**
 * DID THE COMPILER KEEP YOUR LITERAL, or quietly give up on it?
 *
 * `const A` asks TypeScript to infer the config as narrowly as it can — literal slot names, and the
 * islands as a TUPLE of distinct entries rather than an array of one merged type. Every check below is
 * derived from that: two islands writing one key are only distinguishable while they are still two
 * members of a tuple.
 *
 * It is BEST EFFORT. On a large enough config TypeScript stops and falls back to the CONSTRAINT
 * (`readonly IslandSpec[]`), which is a legal outcome and therefore silent — the value still satisfies
 * it. But the constraint declares `writes?:` as OPTIONAL, and every derivation here asks "does this
 * entry have `writes`?", which an optional property does not answer. So every key set comes back
 * `never`, every check trivially passes, and a region gets a full row of green ticks that mean nothing.
 *
 * A tuple's `length` is a literal (`4`); a plain array's is `number`. That one difference is the whole
 * detector, and it turns the silent case into this error. The fix at the call site is `as const` on the
 * config, which makes the argument narrow BEFORE inference, so there is nothing left to give up on.
 *
 * Found in acme, whose two largest regions had crossed the threshold: `ownership`, `wiring` and
 * `sourced` were all passing vacuously and only `produced` could notice, because it alone compares
 * against a type declared outside the config.
 */
type ConstInferenceLost<A> = A extends { islands: { length: infer L } } ? (number extends L ? true : false) : false;

/**
 * A REGION WITH NO ISLANDS IS NOT ASKED TO PROVE ANYTHING ABOUT THEM.
 *
 * `wiring` and `produced` are required, deliberately — a check that is easy to omit is one nobody
 * adds. But `archipelago create` / `archipelago init` leave a region with `islands: []`, and there
 * `wiring` cannot even be satisfied: it needs the generated `ElementTypes`, and
 * `islands/contracts.generated.ts` does not exist until the first island is synced. So the scaffolded
 * file did not compile, at all, from the moment it was written — measured on a cold adoption, where
 * the adopter's freshly generated archipelago failed `tsc` on motu's own generated line.
 *
 * They become required again the instant the region has a member, which is the point at which the
 * claims mean something. Same rule the CLI already applies to `region-root` and `region-type`.
 */
export type ArchipelagoChecks<A, TElements, TProduced extends string> = A extends {
  islands: readonly [];
}
  ? Partial<FullArchipelagoChecks<A, TElements, TProduced>> & Pick<FullArchipelagoChecks<A, TElements, TProduced>, 'ownership'>
  : FullArchipelagoChecks<A, TElements, TProduced>;

interface FullArchipelagoChecks<A, TElements, TProduced extends string> {
  /**
   * Every bound key has exactly one owner. The one check every region can make, so it is required —
   * which also makes it the right place to report a config the compiler gave up on narrowing.
   */
  ownership: ConstInferenceLost<A> extends true
    ? [
        'motu: the compiler stopped narrowing this config, so every check here would pass without checking anything. Add `as const` to the config object (the first argument).',
      ]
    : RegionOwnershipOk<A>;
  /**
   * Every wired event is one its own island declares.
   *
   * Needs the project's generated elements MAP as `TElements`. Given a bare tag union instead, it has
   * no way to look up any island's events and resolves to `true` for everything — proved by wiring a
   * region to `'TOTALLY-BOGUS-EVENT'` and watching it compile. So the union case is an error naming
   * the fix, rather than a check that quietly agrees with whatever you wrote.
   */
  wiring: [TElements] extends [string]
    ? [
        'motu: `wiring` needs the generated elements map as the second type argument (`ElementTypes`). A bare tag union cannot see any island\'s events, so this check would pass without checking anything.',
      ]
    : RegionWiringOk<A, TElements>;
  /** The produced set and the app's own `Produced…Keys` are the same set. */
  produced: ProducedKeysAre<A, TProduced>;
  /** Every host-fed key is claimed by a declared source. */
  sourced?: RegionSourcesOk<A>;
}

/**
 * Declare an archipelago, keeping its literal types, and assert its cross-checks in the same call.
 *
 * `satisfies` checks a config but widens what it cannot: `slot: 'week-actions'` becomes `string`, and
 * an array literal of differently-shaped entries is normalised into a union whose members no longer
 * carry their own `element` beside their own `writes`. Both matter downstream — the first makes a
 * typed `<Island slot>` possible, the second makes the wiring check per-island rather than per-project.
 * A `const` type parameter keeps both.
 *
 *   export const actionsArchipelago = archipelago<ActionsRegion, ElementTypes, ProducedActionsKeys>()(
 *     { id: 'actions', … },
 *     { ownership: true, wiring: true, produced: true },
 *   );
 *
 * WHY THE CHECKS ARE AN ARGUMENT AND NOT PART OF THE SIGNATURE. They depend on `A`, which is inferred
 * from the config, so the two ways of folding them in that look natural both fail: a self-referential
 * CONSTRAINT reports "argument of type { id: 'actions', … } is not assignable", burying the labelled
 * tuple inside a structural mismatch over the whole literal; and a defaulted type parameter
 * (`_Checks extends true = RegionOwnershipOk<A>`) is checked against its constraint GENERICALLY, at
 * the declaration, where the conditional resolves to the union of both branches — so it errors on
 * motu's own line and never on the call. A second argument is the one position where `A` is already
 * inferred and the error lands on the `true` that failed.
 *
 * `TElements` accepts either form (see `TagsOf`); `TProduced` defaults to `never`, which is right for
 * a region that produces nothing and asserts `produced: true`.
 */
export function archipelago<TRegion, TElements = string, TProduced extends string = never>() {
  return <const A extends ArchipelagoConfig<TRegion, TagsOf<TElements>>>(
    config: A,
    checks: ArchipelagoChecks<A, TElements, TProduced>,
  ): A & RegionBrand<TRegion> => {
    void checks;
    return config;
  };
}

/**
 * A region whose declared shape is not known to the code holding it.
 *
 * Registries, resolvers and the framework's own mount paths only ROUTE archipelagos — they never read
 * a bind key, so the region type is genuinely irrelevant to them, and insisting on it would force
 * every such signature to become generic for no checking gained. The `any` is the erasure, and it is
 * confined to these positions: the place the type actually earns its keep — an archipelago's own
 * declaration — keeps it.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyArchipelagoConfig = ArchipelagoConfig<any, string>;

export interface ArchipelagoOptions {
  /** Outward channel for navigation/actions. Defaults to a warning no-op. */
  host?: HostBridge;
  /** Initial store contents so islands render meaningfully on first mount. */
  seed?: Record<string, unknown>;
  /** Inbound channels: host signals mirrored into the store (host -> islands). */
  channels?: Channel[];
}

interface SlotEntry {
  spec: IslandSpec;
  store: Store;
  host: HostBridge;
}

const slots = new Map<string, SlotEntry>();
const layouts = new Map<string, string>();
const stores = new Map<string, Store>();
// The CONFIG, kept by id. `sources` is the region's answer to "where does this key come from" and it
// was written down, checked, and then reachable nowhere at runtime — so the lens could show an island
// with no requests and no way to say what feeds it.
const configs = new Map<string, AnyArchipelagoConfig>();
const archSlots = new Map<string, string[]>();

/**
 * The channels installed for a region, kept so a SCENARIO lane can start them over.
 *
 * `installChannels` returns a disposer and this call site used to drop it, which made a region's
 * inbound seam un-restartable — fine in production (nothing ever clears a live region) and wrong for
 * the harness: `reset()` forgets the store, and a source that had already answered the seeded inputs
 * has no reason to answer them again. The region then rendered its empty state for the rest of the
 * run, and the flow that asserted on real rows failed for a reason that had nothing to do with it.
 */
const regionChannels = new Map<string, { store: Store; channels: Channel[]; dispose: () => void }>();

/**
 * Dispose and re-install a region's channels, so its sources produce from scratch.
 *
 * For SCENARIO lanes, beside `Store.clear` — a fresh region means both halves: the store forgets, and
 * whatever feeds it starts again. A source keeps its own memory (the last inputs it answered, its
 * generation counter), which no store reset can reach; disposing it is the only way to say "this
 * question has not been asked yet".
 *
 * Returns false when the region has no channels, so a caller can tell "restarted" from "nothing to
 * restart" rather than assuming.
 */
export function restartRegionChannels(id: string): boolean {
  const entry = regionChannels.get(id);
  if (!entry) return false;
  entry.dispose();
  entry.dispose = installChannels(entry.store, entry.channels);
  return true;
}

/** The layout template registered for an archipelago id (used by <motu-archipelago>). */
export function getArchipelagoLayout(id: string): string | undefined {
  return layouts.get(id);
}

/** The slot names of an archipelago, in declared order — the mountpoints the gallery view frames. */
export function getArchipelagoSlots(id: string): string[] {
  return archSlots.get(id) ?? [];
}

/** Every mounted archipelago's declaration — the lens reads `sources` from it. */
export function archipelagoConfigs(): AnyArchipelagoConfig[] {
  return [...configs.values()];
}

/** The store of an archipelago by id — the inbound seam <motu-archipelago>.provide() writes to. */
export function getArchipelagoStore(id: string): Store | undefined {
  return stores.get(id);
}

/**
 * A value a SCENARIO seeded, for a lagoon stub to answer with.
 *
 * The gap this closes: an island that fetches its own data through one of the app's service modules
 * has no props, so a scenario's `seed` reaches nothing. The lagoon replaces that module with a stub,
 * and a stub returning a constant makes every scenario render identically — `data-flow` then either
 * fails honestly or is skipped, and `responsive`, `a11y` and the snapshots all run against ONE state.
 * Three of the four islands on acme's club page were in exactly that position.
 *
 * A stub calls this instead of returning a constant, and the scenario becomes the input again:
 *
 *     export async function fetchClubFeed(limit = 10) {
 *       return (seededValue<ClubFeedEvent[]>('clubFeedEvents') ?? DEFAULT).slice(0, limit);
 *     }
 *
 * It searches every mounted store rather than taking an id, because the caller cannot know one: a
 * single-island verify mounts a synthesised archipelago called `lagoon`, while the region view uses
 * the real id. Asking the stub to guess would make it work in one view and silently not the other.
 */
export function seededValue<T>(key: string): T | undefined {
  for (const store of stores.values()) {
    const value = store.get(key);
    if (value !== undefined) return value as T;
  }
  for (const entry of slots.values()) {
    const value = entry.store?.get(key);
    if (value !== undefined) return value as T;
  }
  return undefined;
}

/** The store backing a slot — the inbound seam a standalone <motu-island>.provide() writes to. */
export function getSlotStore(slot: string): Store | undefined {
  return slots.get(slot)?.store;
}

// --- Dev-only mount registry (debug overlay) -----------------------------------------------------
// The overlay follows islands as they mount/unmount (constantly, under ng-if) WITHOUT holding refs
// that would block their cleanup: it subscribes to this registry and re-reads it, rather than keeping
// its own element list. Each entry carries the linker data the overlay needs (spec.bind/props/on) and
// the shared store, so "bound vs default" and "keys read" are computed with zero per-island cost.

/** One mounted island as the overlay sees it. */
export interface MountedIslandInfo {
  slot: string;
  /** The custom-element tag that was instantiated. */
  element: string;
  el: HTMLElement;
  spec: IslandSpec;
  store: Store;
}

const mounted = new Set<MountedIslandInfo>();
const mountListeners = new Set<() => void>();

/**
 * Feed a value into an archipelago's store from OUTSIDE it — the `provide` seam, without an element.
 *
 * <motu-archipelago>.provide() is the same thing with a DOM handle in front of it, which is what an
 * ocean needs. A React host has no such element (islands render in its own tree), so the seam has to
 * be reachable by archipelago id too, or the host-feeds-the-region direction would exist on one mount
 * path and not the other.
 */
/** The declared source that produces `key` for this region, if one does. */
function sourceProducing(id: string, key: string): string | null {
  const sources = configs.get(id)?.sources as Record<string, { produces?: readonly string[] }> | undefined;
  if (!sources) return null;
  for (const [sourceId, declared] of Object.entries(sources)) {
    if (declared?.produces?.includes(key)) return sourceId;
  }
  return null;
}

export function provideToArchipelago(id: string, key: string, value: unknown): void {
  const store = stores.get(id);
  if (!store) {
    console.warn(`motu: no archipelago "${id}" to provide("${key}")`);
    return;
  }
  // A KEY A DECLARED SOURCE PRODUCES IS NOT THE PAGE'S TO HAND OVER.
  //
  // The lagoon has had no expression position for hand-written orchestration since `channelFrom`
  // stopped taking a factory: it names a declared source and passes DATA. The page kept one — it
  // could fetch however it liked and `provide()` the result — so the two halves were free to
  // diverge, and did: a console whose region declared "picking a repo changes what the list shows"
  // performed that in the page, so the lagoon could not do it at all and no check could see it.
  // Same rule, both sides. Install the source and supply its port; there is then nothing to write.
  const source = sourceProducing(id, key);
  if (source) {
    throw new Error(
      `motu: "${key}" is produced by the declared source "${source}" of archipelago "${id}", so the ` +
        `host cannot provide() it. Install the source instead — the same call the lagoon makes:\n\n` +
        `    createRegion(archipelago, { channels: [channelFrom({ to: archipelago, id: '${source}', args: [port] })] })\n\n` +
        `The page supplies the port; what to do with it is the source's, and then the lagoon and the ` +
        `page cannot disagree about it.`,
    );
  }
  // Tag as a host-origin (external) write so the overlay classifies this key as coming from outside.
  if (DEBUG) runWithWriteSource('host', () => store.set(key, value));
  else store.set(key, value);
}

/**
 * (Re-)establish the INITIAL value of a key from outside the region — including a key an island owns.
 *
 * `provide()` is the host feeding a key it owns; this is the host saying "this is where the data
 * starts", which is a different act and the only legitimate way to touch a produced key from outside
 * (D4: a seed is first paint, `writes` owns what happens next). A page that fetches the week and then
 * lets the island mutate it needs exactly this, and needs it again on every refetch — otherwise the
 * store keeps the island's stale list and the host's new one never lands.
 *
 * Tagged 'seed', so the ownership check lets it through and the lens can tell it from an update. A
 * host that seeds the same key over and over is deriving it, not seeding it — that is the laundering
 * smell in a new hat, and it is worth reporting rather than blocking.
 */
export function seedArchipelago(id: string, key: string, value: unknown): void {
  const store = stores.get(id);
  if (!store) {
    console.warn(`motu: no archipelago "${id}" to seed("${key}")`);
    return;
  }
  if (DEBUG) runWithWriteSource('seed', () => store.set(key, value));
  else store.set(key, value);
}

/**
 * Register an island mounted by something other than the custom element — the React host path, where
 * an island renders inside the page's own tree and no <motu-island> is created.
 *
 * The seam lens reads this registry, so without it a React-mounted island is invisible to the very
 * tool that exists to show what is and is not connected. Returns the disposer to call on unmount.
 * Debug-only, like the registry itself: in production this is a no-op and costs nothing.
 */
export function registerMountedIsland(info: MountedIslandInfo): () => void {
  if (!DEBUG) return () => {};
  mounted.add(info);
  notifyMounts();
  return () => {
    mounted.delete(info);
    notifyMounts();
  };
}

/** Every currently-mounted island (debug only; empty in production). */
export function getMountedIslands(): MountedIslandInfo[] {
  return [...mounted];
}

/** Notified whenever an island mounts or unmounts (debug only). Returns an unsubscribe. */
export function subscribeMounts(cb: () => void): () => void {
  mountListeners.add(cb);
  return () => mountListeners.delete(cb);
}

// --- Dev-only host-intent seam (debug overlay) ---------------------------------------------------
// The HostBridge is the OUTBOUND boundary: an island's intent leaving the motu world for the ocean
// (navigate / action). In debug builds the bridge is wrapped to emit each intent — so the overlay can
// show what an island pushes OUT, attributed to the island whose handler fired it.

/** One outbound intent crossing the motu boundary to the host. */
export interface HostIntent {
  kind: 'navigate' | 'action';
  /** The path (navigate) or action name (action). */
  name: string;
  detail?: unknown;
  /** The island slot the intent was fired from, if inside an event handler. */
  source: string | null;
  at: number;
}

const intentListeners = new Set<(i: HostIntent) => void>();

/**
 * A region's data source: a snapshot, a subscription, and — where the region drives it — the keys it
 * CONSUMES and what to do when they change.
 *
 * `inputs`/`applyInputs` live here and not on the channel deliberately. The page has the same mapping
 * ("the navigator moved, load that week"), so a channel that declared it too would be the input half
 * of the duplication `sources` exists to kill. The source owns both directions; both consumers just
 * install it.
 */
export interface SourceLike {
  /** `object`, not `Record<string, unknown>`: a declared interface has no index signature, so the
   *  stricter shape rejects every real source. The keys that matter are constrained per-channel from
   *  the archipelago's `produces`, which is the check worth having. */
  getState(): object;
  subscribe(listener: () => void): () => void;
  /** Region keys this source consumes, if any. */
  inputs?: readonly string[];
  /** Called when one of them changes — with every input, keyed. */
  applyInputs?(values: Record<string, unknown>): void;
  /** Host intents this source answers: an island asks, the page acts, this is the page's half. */
  intents?: Readonly<Record<string, (detail: unknown) => void>>;
  dispose?(): void;
}

/** The sources a config declares, as a type. */
type SourcesOf<A> = A extends { sources: infer S } ? S : never;
/** The keys one declared source produces, as a union of literals. */
type SourceProduces<A, Id extends keyof SourcesOf<A>> = SourcesOf<A>[Id] extends { produces: readonly (infer K)[] }
  ? K extends string
    ? K
    : never
  : never;

declare const CHANNEL_FROM: unique symbol;
declare const CHANNEL_REGION: unique symbol;
/**
 * A channel motu can vouch for.
 *
 * `channels` accepts THIS, not a bare function, and only `channelFrom` (or a deliberate `rawChannel`)
 * produces one. That is the difference between a convention and a rule: an agent that hand-writes
 * `({ store }) => { … }` does not get a warning, it gets a type error.
 */
export type DeclaredChannel<Id extends string = string> = Channel & {
  readonly [CHANNEL_FROM]: true;
  /**
   * WHICH REGION this channel feeds, carried in the type.
   *
   * `channelFrom` has always known it — `spec.to.id` — and threw it away, so a channel could be filed
   * under any region and the lagoon would install a stand-in that answers questions nobody in that
   * region asks. Phantom and optional: covariant, so a `DeclaredChannel<'actions'>` is still a
   * `DeclaredChannel`, and `rawChannel` (which genuinely belongs to no archipelago) still type-checks.
   */
  readonly [CHANNEL_REGION]?: Id;
};

/** The region a `channelFrom` was built against, at runtime — for the check the type cannot make. */
export const CHANNEL_REGION_ID = Symbol.for('motu.channel.region');

/** The region id stamped on a channel by `channelFrom`, or undefined for a `rawChannel`. */
export function channelRegionId(channel: DeclaredChannel): string | undefined {
  return (channel as unknown as Record<symbol, string | undefined>)[CHANNEL_REGION_ID];
}

/**
 * The escape hatch, and it costs a sentence.
 *
 * Some inbound seam will not be a source — a DOM event mirrored into the region, a socket. Wrapping it
 * says so out loud and leaves the reason in the file, which a check can find; an anonymous function is
 * not findable.
 */
export function rawChannel(reason: string, channel: Channel): DeclaredChannel {
  if (!reason) throw new Error('motu: rawChannel needs a reason — it is the whole point of the wrapper');
  return channel as DeclaredChannel;
}

/** What a source answers when the host asks it something an island could not do itself. */
type IntentHandlers = Record<string, (source: never, detail: unknown) => void>;

/** Region id -> intent name -> the installed answer. Filled while a channel is mounted. */
const intentAnswers = new Map<string, Map<string, (detail: unknown) => void>>();

/**
 * Answer a host intent from whatever source declared it.
 *
 * The composition root used to name each intent by hand (`if (name === 'directory-load-more') …`),
 * which is the same freehand glue as a hand-written `publish()` and rots the same way. A source
 * declares what it answers; the host just passes the message on.
 */
export function answerHostIntent(regionId: string, name: string, detail: unknown): boolean {
  const answer = intentAnswers.get(regionId)?.get(name);
  if (!answer) return false;
  answer(detail);
  return true;
}


/**
 * A CHANNEL from a declared source — and there is nowhere to put anything else.
 *
 * The earlier shape took a `factory`, which is a closure, which is arbitrary code: it could assemble a
 * source inline and re-implement the page inside the very construct meant to prevent that. Checks
 * could chase it (does the factory import the declared module? does it CALL it? is the call dead?) but
 * every one of those is a heuristic over text, and the last one is not decidable that way.
 *
 * So the shape changed instead. A channel now supplies a MODULE and DATA:
 *
 *   channelFrom({ to: actionsArchipelago, id: 'week', from: weekSource, args: [fixtures, { now }] })
 *
 * motu calls `from[symbol](...args)` where `symbol` is what the archipelago declared. The types check
 * that the module exports it, that the arguments match its signature, and that what it returns
 * produces the declared keys. There is no expression position left for hand-written orchestration —
 * not "detected", not "discouraged": absent.
 */
export function channelFrom<
  A extends AnyArchipelagoConfig,
  Id extends keyof SourcesOf<A> & string,
>(spec: {
  to: A;
  id: Id;
  /** The arguments the source takes: data, and nothing else. */
  args: SourcesOf<A>[Id] extends { create: (...args: infer P) => unknown } ? P : never;
  channelName?: string;
}): DeclaredChannel<A['id']> {
  const declared = (spec.to.sources as Record<string, { create?: (...a: unknown[]) => SourceLike; produces: readonly string[] }> | undefined)?.[
    spec.id
  ];
  if (!declared) {
    throw new Error(
      `motu: archipelago "${spec.to.id}" declares no source "${spec.id}" — add it to \`sources\` so the keys ` +
        `it produces are named, or this channel is feeding the region from nowhere.`,
    );
  }
  if (typeof declared.create !== 'function') {
    throw new Error(
      `motu: source "${spec.id}" is declared by module name only, so there is nothing to install — point ` +
        `\`sources.${spec.id}\` at the source itself if a channel should build it.`,
    );
  }
  const islandOwned = new Set<string>();
  for (const island of spec.to.islands) for (const key of writtenKeys(island)) islandOwned.add(key);

  const channel: Channel = ({ store }) => {
    // THE SOURCE'S OWN WINDOW, so what it reaches is attributed to the source rather than to whichever
    // island happened to be rendering when its request went out. Read at REQUEST time, so an async
    // answer landing later is still charged to the right owner.
    const source = runWithSource(spec.id, () => declared.create!(...(spec.args as unknown[])));

    const publish = () => {
      const state = source.getState() as Record<string, unknown>;
      for (const key of declared.produces) {
        // A key a SCENARIO seeded is the scenario's — see `pinRegionKeys`.
        if (pinnedKeys.get(rawStore(store))?.has(key)) continue;
        // A key an island UPDATES is seeded, not written: the page establishing a value is first
        // paint, and writing it from the host is the ownership violation the store guard reports.
        if (islandOwned.has(key)) seedArchipelago(spec.to.id, key, state[key]);
        else store.set(key, state[key]);
      }
    };
    // On CHANGE, deliberately not on install: a seed is first paint (D4), and a source that has not
    // answered yet holds empty defaults — publishing them overwrote the region's seed with nothing.
    const unpublish = source.subscribe(publish);

    let unsubscribe = () => {};
    const inputs = source.inputs;
    // The lens counts a source as a READER of its inputs — on a page where no island binds a key the
    // source consumes, that key is not "going nowhere", it is going here.
    if (inputs?.length) noteChannelReads(store, spec.id, inputs);
    if (inputs?.length && source.applyInputs) {
      let last = '';
      const onRegionChange = () => {
        const values = Object.fromEntries(inputs.map((key) => [key, store.get(key)]));
        const signature = JSON.stringify(inputs.map((key) => values[key] ?? null));
        if (signature === last) return; // our own echo, or a key we do not consume
        last = signature;
        runWithSource(spec.id, () => source.applyInputs!(values));
      };
      onRegionChange();
      unsubscribe = store.subscribe(onRegionChange);
    }

    // What this source answers when an island asks the host for something.
    const answers = new Map<string, (detail: unknown) => void>();
    for (const [name, handler] of Object.entries(source.intents ?? {})) {
      answers.set(name, (detail) => runWithSource(spec.id, () => (handler as (d: unknown) => void)(detail)));
    }
    // MERGED PER REGION, not assigned. A region may declare SEVERAL sources — the login page has one
    // for signing in and one for asking for a fresh invite link — and each answers its own intents.
    // Assigning the map meant whichever channel installed last owned every intent in the region and
    // the other source was simply never called: its keys stayed `undefined`, its flows failed with
    // "expected …, got undefined", and nothing pointed at the channel that had displaced it.
    if (answers.size) {
      const forRegion = intentAnswers.get(spec.to.id) ?? new Map();
      for (const [name, handler] of answers) {
        // TWO SOURCES CLAIMING ONE INTENT is the same shape of mistake as two islands producing one
        // key: "either of these answers it" is not an answer. Loud, once, and never fatal — this runs
        // in a browser, where throwing would take the page down over a diagnostic.
        if (DEBUG && forRegion.has(name) && forRegion.get(name) !== handler) {
          console.error(
            `motu: intent "${name}" is answered by more than one source in region "${spec.to.id}". ` +
              `The last channel installed wins, which makes which answer runs an accident of order. ` +
              `Give the intent to one source, or split it into two intents that say what each does.`,
          );
        }
        forRegion.set(name, handler);
      }
      intentAnswers.set(spec.to.id, forRegion);
    }

    return () => {
      unsubscribe();
      unpublish();
      // Remove only what THIS source answered, and only while it is still the answer: a region with a
      // second source must keep answering after the first is disposed.
      const forRegion = intentAnswers.get(spec.to.id);
      if (forRegion) {
        for (const [name, handler] of answers) if (forRegion.get(name) === handler) forRegion.delete(name);
        if (!forRegion.size) intentAnswers.delete(spec.to.id);
      }
      source.dispose?.();
    };
  };
  if (spec.channelName) (channel as { channelName?: string }).channelName = spec.channelName;
  // The same fact the type now carries, readable at runtime — so `overridesFor` can refuse a channel
  // filed under the wrong region even where the ids are not literal enough for the compiler to see it.
  (channel as unknown as Record<symbol, string>)[CHANNEL_REGION_ID] = spec.to.id;
  // THE SPEC, KEPT: a lagoon WORLD re-answers a source by rebuilding its channel with other `args`
  // (`channelWithArgs`). Without it a channel is a closure over its arguments and nothing can vary them.
  (channel as unknown as Record<symbol, unknown>)[CHANNEL_SPEC] = spec;
  return channel as DeclaredChannel<A['id']>;
}

const CHANNEL_SPEC = Symbol.for('motu.channel.spec');

/** Which declared source a `channelFrom` channel installs, or null for a raw channel. */
export function channelSourceId(channel: unknown): string | null {
  const spec = (channel as Record<symbol, { id?: string }> | null)?.[CHANNEL_SPEC];
  return spec?.id ?? null;
}

/**
 * The same channel, built with other arguments — what a lagoon world uses to re-answer a source's
 * PORT while the source itself still runs. Null for a channel that was not built by `channelFrom`.
 */
export function channelWithArgs<C>(channel: C, args: readonly unknown[]): C | null {
  const spec = (channel as unknown as Record<symbol, Parameters<typeof channelFrom>[0]> | null)?.[CHANNEL_SPEC];
  if (!spec) return null;
  return channelFrom({ ...spec, args } as Parameters<typeof channelFrom>[0]) as unknown as C;
}

/** Observe outbound host intents (navigate/action) crossing the boundary (debug only). */
export function observeHostIntents(cb: (i: HostIntent) => void): () => void {
  intentListeners.add(cb);
  return () => intentListeners.delete(cb);
}

function emitIntent(i: HostIntent): void {
  intentListeners.forEach((l) => l(i));
}

function instrumentHost(host: HostBridge): HostBridge {
  return {
    navigate: (path) => {
      emitIntent({ kind: 'navigate', name: path, source: currentWriteSource(), at: Date.now() });
      host.navigate(path);
    },
    action: (name, detail) => {
      emitIntent({ kind: 'action', name, detail, source: currentWriteSource(), at: Date.now() });
      host.action(name, detail);
    },
  };
}

function notifyMounts(): void {
  mountListeners.forEach((l) => l());
}

/** Every store key an island's `writes` mapping can update. */
export function writtenKeys(spec: IslandSpec): string[] {
  const out: string[] = [];
  for (const target of Object.values(spec.writes ?? {})) {
    if (typeof target === 'string') out.push(target);
    else if (target) out.push(...Object.values(target));
  }
  return out;
}

/** Event names this island's outputs are wired to — declarative writes and intent handlers alike. */
export function outputEvents(spec: IslandSpec): string[] {
  return [...new Set([...Object.keys(spec.writes ?? {}), ...Object.keys(spec.on ?? {})])];
}

/**
 * Apply one output event: the declared writes first, then the handler (which exists for effects that
 * are NOT store writes — a host intent, a refetch). Shared by both mount paths so an island behaves
 * the same however it was mounted.
 */
export function applyOutput(spec: IslandSpec, eventName: string, detail: unknown, ctx: IslandContext): void {
  noteIslandOutput(spec.slot, eventName);
  const target = spec.writes?.[eventName];
  if (typeof target === 'string') {
    ctx.store.set(target, detail);
  } else if (target) {
    const fields = (detail ?? {}) as Record<string, unknown>;
    for (const [field, key] of Object.entries(target)) ctx.store.set(key, fields[field]);
  }
  // A DECLARED SOURCE GETS FIRST REFUSAL on an intent; the host bridge is the fallback.
  //
  // `answerHostIntent` and the `intents` a source declares have existed since sources did, and nothing
  // called it — the ask went straight to the app's bridge and the source's declared answer was dead
  // code, which left the page as the only thing that could answer, by hand. Routed HERE rather than by
  // wrapping the bridge at registration, because the mount paths do not share one: the lagoon gallery
  // builds its own, so a wrapper there covered the page and missed the lagoon — the exact asymmetry
  // this is meant to remove. The region is found from the store the island is bound to.
  const intent = spec.intents?.[eventName];
  if (intent && !answerHostIntent(regionIdOfStore(ctx.store) ?? '', intent, detail)) {
    ctx.host.action(intent, detail);
  }
  spec.on?.[eventName]?.(detail, ctx);
}

/**
 * Which region owns this store. The island spec does not carry its region id; the store identifies it.
 *
 * Exported for the lens, which has a store in hand (every panel section starts from one) and needs the
 * region's NAME to look anything up that is keyed by region — the coverage corpus, to begin with.
 */
export function regionIdOfStore(store: Store): string | null {
  const raw = rawStore(store);
  for (const [id, s] of stores) if (s === raw) return id;
  return null;
}

/**
 * The keys this region is fed from outside, at runtime: bound by an island, written by none — plus
 * anything the config still names explicitly. The value-level twin of `HostFedKeys`.
 */
export function hostFedKeys(config: AnyArchipelagoConfig): Set<string> {
  const produced = new Set<string>();
  for (const island of config.islands) for (const key of writtenKeys(island)) produced.add(key);
  const out = new Set<string>();
  for (const island of config.islands) {
    for (const [, key] of bindEntries(island)) if (!produced.has(key)) out.add(key);
  }
  return out;
}

/**
 * Keys a SCENARIO seeded, per region, which the region's declared channels must not overwrite.
 *
 * An island scenario is the island's whole world; the region's sources still run (an island may need
 * keys only a source produces) but a source answering a moment AFTER the seed used to replace it —
 * Peps' `team-settings` seeded `team: MISSION`, the team source published `team: CONSEIL`, and whether a
 * check saw the mission or the Conseil depended on which landed first. Lagoon-only: set by the lagoon
 * harness when it applies a scenario, cleared when it resets the region. Never set on a live page.
 */
//
// Looked up by the RAW store (`rawStore`): under DEBUG a channel writes through an instrumenting Proxy,
// which is never `===` the registered store, and the pin silently missed it.
const pinnedKeys = new WeakMap<Store, Set<string>>();

/**
 * Pins by region id, OUTLIVING the store. A lagoon mount can dispose and redefine a region (a remount,
 * React's double effect), and a pin consumed by the first store left the second one unpinned — the
 * source then overwrote the scenario on the store that was actually on screen.
 */
const pinsById = new Map<string, readonly string[]>();

export function pinRegionKeys(id: string, keys: readonly string[]): void {
  if (keys.length) pinsById.set(id, keys);
  else pinsById.delete(id);
  const store = stores.get(id);
  if (!store) return;
  if (keys.length) pinnedKeys.set(store, new Set(keys));
  else pinnedKeys.delete(store);
}

/**
 * Forget a region entirely: its store, its slots, its channels. The next `defineArchipelago` for the
 * same id starts from scratch — its own seed, its own host bridge, its sources answering anew.
 *
 * For a SCREEN (the lagoon's experimental view of the app's layout). A region on a screen is mounted
 * the way the app mounts a page's region on a route: fresh, with what THAT address gives it. The
 * provider deliberately REUSES a registered store (StrictMode and Fast Refresh re-run it), which is
 * right for one mount and wrong across screens: the profile reached by clicking Grace Allen showed
 * whichever member the store was first seeded with, and every region kept the host bridge of the view
 * that first built it. Never called on a live application path.
 */
export function disposeArchipelago(id: string): void {
  const pinnedStore = stores.get(id);
  if (pinnedStore) pinnedKeys.delete(pinnedStore);
  const store = stores.get(id);
  regionChannels.get(id)?.dispose();
  regionChannels.delete(id);
  for (const slot of archSlots.get(id) ?? []) {
    if (slots.get(slot)?.store === store) slots.delete(slot);
  }
  stores.delete(id);
  configs.delete(id);
  archSlots.delete(id);
  layouts.delete(id);
}

/**
 * Registers an archipelago. Each island becomes mountable by slot, all sharing one store and host.
 * Returns the store so a composition root can seed or observe it.
 */
export function defineArchipelago(config: ArchipelagoConfig, opts: ArchipelagoOptions = {}): Store {
  const store = new Store(opts.seed);
  // Who owns which key, for the store's write check. A seed is not a write (it goes through the
  // constructor), so first paint never trips it — `produces` is about UPDATES (D4).
  //
  // A key may be claimed by SEVERAL slots when they are the same island mounted more than once — the
  // responsive duplicate (one filter panel, a desktop sidebar and a mobile drawer) is one owner at two
  // slots. Keyed by slot alone, the second declaration silently replaced the first and every write
  // from the other slot was reported as a stranger reaching into the region. Slots of DIFFERENT
  // elements still collide, because that is a real dispute.
  const producers = new Map<string, string[]>();
  const producingElement = new Map<string, string>();
  for (const island of config.islands) {
    for (const key of writtenKeys(island)) {
      const claimed = producingElement.get(key);
      if (claimed !== undefined && claimed !== island.element) {
        producers.set(key, [island.slot]); // a genuine two-island dispute: last declaration wins, as before
        producingElement.set(key, island.element);
        continue;
      }
      producers.set(key, [...(producers.get(key) ?? []), island.slot]);
      producingElement.set(key, island.element);
    }
  }
  declareProducers(store, producers);
  // Who READS each key, so a host write to one can be recognised as feeding an island (see the
  // laundering smell in store.ts).
  const readers = new Map<string, string[]>();
  for (const island of config.islands) {
    for (const [, key] of bindEntries(island)) {
      readers.set(key, [...(readers.get(key) ?? []), island.slot]);
    }
  }
  declareReaders(store, readers);
  const host = DEBUG ? instrumentHost(resolveHostBridge(opts.host)) : resolveHostBridge(opts.host);
  for (const island of config.islands) {
    slots.set(island.slot, { spec: island, store, host });
  }
  stores.set(config.id, store);
  const pinned = pinsById.get(config.id);
  if (pinned) pinnedKeys.set(store, new Set(pinned));
  configs.set(config.id, config as AnyArchipelagoConfig);
  archSlots.set(config.id, config.islands.map((i) => i.slot));
  if (config.layout) {
    layouts.set(config.id, config.layout);
  }
  if (opts.channels?.length) {
    // KEPT, not dropped: see `restartRegionChannels` — a scenario lane needs to be able to start the
    // region's inbound seam over, and the disposer is the only handle on it.
    const channels = [...opts.channels];
    regionChannels.set(config.id, { store, channels, dispose: installChannels(store, channels) });
  }
  // WHICH STATES THIS REGION ACTUALLY REACHES, when the project asked for it. Offered here because
  // this is where BOTH mount paths meet — the element route and the React one — so a host gets it
  // whichever way it composes, and per-region falls out of the fact that this runs once per region.
  // OFFERED, not called: nothing is listening unless the generated registry imported `@motujs/coverage`,
  // which it only does when motu.config.json enables it. A project with coverage off never pulls the
  // module into its graph.
  offerRegionToCoverage(config.id, { enums: config.coverage?.enums as readonly string[] | undefined });
  return store;
}

interface MountedIsland extends HTMLElement {
  __motuDispose?: () => void;
}

/**
 * Mounts the island registered for `slot` into `hostEl`: wires static props, reactive store binds,
 * and event handlers. Returns the created element (with a `__motuDispose` for teardown), or null.
 */
export function mountIsland(slot: string, hostEl: HTMLElement): HTMLElement | null {
  const entry = slots.get(slot);
  if (!entry) {
    console.warn(`motu: no island registered for slot "${slot}"`);
    return null;
  }
  const { spec, store, host } = entry;
  const el = document.createElement(spec.element) as MountedIsland & Record<string, unknown>;

  for (const [k, v] of Object.entries(spec.props ?? {})) {
    el[k] = v;
  }

  let unsub: (() => void) | undefined;
  if (spec.bind) {
    const pairs = bindEntries(spec);
    const apply = () => {
      for (const [prop, key] of pairs) {
        el[prop] = store.get(key);
      }
    };
    apply();
    unsub = store.subscribe(apply);
  }

  for (const eventName of outputEvents(spec)) {
    el.addEventListener(eventName, (e) => {
      const detail = (e as CustomEvent).detail;
      // Tag every store write this event causes with the island, so the overlay's coupling view can
      // attribute writers (reads are already declarative via spec.bind).
      if (DEBUG) runWithWriteSource(slot, () => applyOutput(spec, eventName, detail, { store, host }));
      else applyOutput(spec, eventName, detail, { store, host });
    });
  }

  let info: MountedIslandInfo | undefined;
  if (DEBUG) {
    info = { slot, element: spec.element, el, spec, store };
    mounted.add(info);
    notifyMounts();
  }

  el.__motuDispose = () => {
    unsub?.();
    if (info) {
      mounted.delete(info);
      notifyMounts();
    }
  };
  hostEl.appendChild(el);
  return el;
}
