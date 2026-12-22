// A channel is the inbound counterpart to the HostBridge: it observes a host signal (an HTTP call,
// a scope value, a DOM event) and carries it into the archipelago store, which islands react to via
// `bind`. Channels live at the composition root and keep islands mode-agnostic — the "seam" between
// the legacy host and the motu islands, in Feathers' sense: a place to inject behaviour without
// editing the host in place.

import type { Store } from './store';
import { recordSeedWrite } from './store';

// Stripped in production (see the debug overlay). Only in debug builds is each channel handed an
// instrumented store, so its writes are tracked; the typeof guard keeps it safe under bare Node/tsc.
declare const __MOTU_DEBUG__: boolean;
const DEBUG = typeof __MOTU_DEBUG__ !== 'undefined' && __MOTU_DEBUG__;

export interface ChannelContext {
  store: Store;
}

/** Observe a host signal, write the store. Returns an optional disposer. */
export type Channel = (ctx: ChannelContext) => (() => void) | void;

// --- Dev-only channel registry (debug overlay) ---------------------------------------------------
// Channels are anonymous functions with no identity, so the overlay cannot see them directly. In debug
// builds we hand each channel a Proxy over its store that tags every write with the channel, giving us
// "fired / never fired", the last payload + when, and a write count — with no change to any channel.

/** One channel as the overlay sees it. */
export interface ChannelInfo {
  id: number;
  /** Position in the archipelago's channels array. */
  index: number;
  /** Optional author-supplied label (a `channelName` property on the channel function). */
  name?: string;
  /** The store it writes to — identity-compared with an island's store to group by archipelago. */
  store: Store;
  /** Store keys it has written (its "connected" sink side). */
  keys: Set<string>;
  /**
   * Store keys it READS — a source's declared `inputs` — and the source's id. A key only a source
   * reads is still read: without this the lens reported "goes nowhere" over a key the region's own
   * source consumes, because only islands' binds counted as readers.
   */
  reads?: { source: string; keys: string[] };
  fireCount: number;
  lastKey?: string;
  lastValue?: unknown;
  lastAt?: number;
}

const channelRegistry = new Set<ChannelInfo>();
const channelListeners = new Set<() => void>();
let channelSeq = 0;

/** Every installed channel's live info (debug only; empty in production). */
export function getChannels(): ChannelInfo[] {
  return [...channelRegistry];
}

/** Notified whenever a channel is installed or fires (debug only). Returns an unsubscribe. */
export function subscribeChannels(cb: () => void): () => void {
  channelListeners.add(cb);
  return () => channelListeners.delete(cb);
}

function notifyChannels(): void {
  channelListeners.forEach((l) => l());
}

const RAW = Symbol('motu.rawStore');
const READS = Symbol('motu.channelReads');

/**
 * Tell the debug registry which region keys this channel reads. A no-op outside DEBUG, where the
 * channel's store is the plain store and carries no registry entry to write to.
 */
export function noteChannelReads(store: Store, source: string, keys: readonly string[]): void {
  const note = (store as unknown as Record<symbol, ((s: string, k: readonly string[]) => void) | undefined>)[READS];
  if (note) note(source, keys);
}

/**
 * The store a channel's (possibly instrumented) store stands for. Anything keyed by store IDENTITY —
 * a region id lookup, a scenario's pinned keys — must go through this: under DEBUG a channel writes
 * through a Proxy, which is never `===` the registered store, so those lookups silently missed.
 */
export function rawStore(store: Store): Store {
  return ((store as unknown as Record<symbol, Store | undefined>)[RAW]) ?? store;
}

// A Proxy over the real store (so it stays a genuine Store) that records each write against the
// channel before delegating. Only `set` is intercepted; get/subscribe pass straight through.
function instrumentStore(store: Store, info: ChannelInfo): Store {
  return new Proxy(store, {
    get(target, prop, receiver) {
      if (prop === RAW) return rawStore(target);
      if (prop === READS) {
        return (source: string, keys: readonly string[]) => {
          info.reads = { source, keys: [...keys] };
          notifyChannels();
        };
      }
      if (prop === 'set') {
        return (key: string, value: unknown) => {
          info.keys.add(key);
          info.fireCount++;
          info.lastKey = key;
          info.lastValue = value;
          info.lastAt = Date.now();
          notifyChannels();
          recordSeedWrite(key, value, 'channel'); // capture host-fed value for lagoon seed
          target.set(key, value);
        };
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

/**
 * How many channels are installed on a store now, in every build (the registry above is DEBUG's): with
 * none, nothing can write the store on its own later — the lagoon then has no source's answer to wait for
 * before it seeds a state (`waitForQuiet`).
 */
const installed = new WeakMap<Store, number>();
export function channelCount(store: Store): number {
  return installed.get(rawStore(store)) ?? 0;
}

/** Connects channels to a store (usable on its own for a lone island, or via defineArchipelago). */
export function installChannels(store: Store, channels: Channel[]): () => void {
  const disposers: Array<() => void> = [];
  const counted = rawStore(store);
  if (channels.length) installed.set(counted, (installed.get(counted) ?? 0) + channels.length);
  let disposed = false;
  channels.forEach((channel, index) => {
    let ctxStore = store;
    if (DEBUG) {
      const info: ChannelInfo = {
        id: ++channelSeq,
        index,
        name: (channel as { channelName?: string }).channelName,
        store,
        keys: new Set(),
        fireCount: 0,
      };
      channelRegistry.add(info);
      ctxStore = instrumentStore(store, info);
      notifyChannels();
    }
    const dispose = channel({ store: ctxStore });
    if (dispose) disposers.push(dispose);
  });
  return () => {
    for (const d of disposers) d();
    disposers.length = 0;
    if (!disposed && channels.length) installed.set(counted, Math.max(0, (installed.get(counted) ?? 0) - channels.length));
    disposed = true;
  };
}
