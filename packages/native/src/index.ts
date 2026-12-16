// @motujs/native — an island the browser does not render.
//
// A native island is a motu island like any other: a custom element with declared inputs and outputs,
// placed in a slot, fed by the region's store, writing through its declared events. Only its RENDERER
// differs. Where a React island hands props to React, a native island hands them, over the Native
// Renderer Protocol (NRP), to a platform process — for Android, a Robolectric sandbox running the app's
// own Compose code — and paints what comes back: one frame and the semantics tree.
//
// The semantics tree is drawn as REAL DOM TEXT, positioned over the frame: each node becomes an element
// at its bounds, carrying its text, with `role="button"` where the node is clickable. So everything
// motu already does with a slot's DOM works unchanged on a native island — `expectRender` reads the text,
// a flow's `click: 'Add'` finds the node, a person reads the picture and an agent reads the words.
//
// What it does NOT do: compute anything. A tap is forwarded to the renderer; the island's own lambda
// runs THERE; what it called comes back as an `event`, which is dispatched as the declared CustomEvent.
// The store write that follows is the archipelago's, exactly as for a React island.
import { defineIsland, elementRoot, ROOT_SLOT_ATTRIBUTE, type ElementRoot, type IslandInstance, type MotuTheme } from '@motujs/core';
import { copied, DEVICE_CSS, DevicePanel, headsUp, SystemUi, systemBars, vibrate, type DeviceNotification, type DeviceOutside, type DevicePending, type DeviceState, type SystemBarsState } from './device-ui.js';

// ------------------------------------------------------------------------------------------ protocol

/** NRP v0 messages the renderer sends (see motu/android/src/dev/motu/android/Protocol.kt). */
export interface SemanticsNode {
  id: number;
  text: string;
  role: string | null;
  clickable: boolean;
  disabled: boolean;
  /** The node's own selection state (a radio row, a tab), when it has one: Compose's `Selected`. */
  selected?: boolean | null;
  /** A toggle's state (a checkbox, a switch), when it has one: Compose's `ToggleableState`. */
  checked?: 'on' | 'off' | 'indeterminate' | null;
  /** [left, top, width, height] in device pixels, relative to the slot. */
  bounds: [number, number, number, number];
}
export interface Settled {
  type: 'settled';
  seq: number;
  slot: string;
  png?: string;
  pngSha256?: string;
  width?: number;
  height?: number;
  density?: number;
  semantics?: { text: string; size: [number, number]; nodes: SemanticsNode[] };
  ms?: number;
  unmounted?: boolean;
  /** In a screen: the root composable this slot is placed in; the frame is then the whole screen. */
  screen?: string;
  /** In a screen: where this slot sits in it, [left, top, width, height] in device pixels. */
  at?: [number, number, number, number];
  /** In a screen: where EVERY placed slot sits — one slot changing size moves the others. */
  places?: Record<string, [number, number, number, number]>;
}
export interface NrpError {
  type: 'error';
  seq: number;
  /** motu's exit semantics: 1 contradicted (fix something), 2 could not run (retry). */
  code: 1 | 2;
  message: string;
}
export interface NrpEvent {
  type: 'event';
  seq: number;
  slot: string;
  name: string;
  detail: unknown[];
}
type Terminal = Settled | NrpError | { type: 'ready'; seq: number; platform: string; renderer: string; sdk: number; app?: string };

/** The device's display, as the renderer reports it (dp; density in px per dp). */
export interface NativeDisplay {
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
  density: number;
}
/** A display to ask for: a size in dp (`width > height` is landscape), or the renderer's own again. */
export type NativeDisplayRequest = { width: number; height: number } | { reset: true };

/**
 * How far the renderer has come before it can answer: what a screen shows instead of black while it
 * waits. An in-browser renderer (a FrameSocket) reports each step of its boot (the Android web build's
 * `progress`); a renderer process is only connected to.
 */
export interface NativeBoot {
  readonly inBrowser: boolean;
  /** In order. `ms` is set once a step is over; a step the boot went past without reporting is `skipped`. */
  readonly steps: ReadonlyArray<{ readonly id: string; readonly label: string; readonly weight: number; ms?: number; skipped?: boolean }>;
  /** The index of the step under way. */
  current: number;
  /** `performance.now()` when the boot, and the current step, began. */
  readonly started: number;
  since: number;
  /** The connection is open: requests are being answered. */
  ready: boolean;
  failed?: string;
  /** What has come down the wire so far (an in-browser renderer's count), and the rate of late, bytes/s. */
  bytes?: number;
  rate?: number;
  /** How busy the in-browser renderer's thread was over the last second (0–1): the CPU's share of the wait. */
  cpu?: number;
  /** The memory its page holds, bytes (the JS heap where the browser says, and the graphics runtime's). */
  heap?: number;
  /** Whose runtime an in-browser renderer runs on, as it asks to be credited: the renderer says, the bezel shows it. */
  credit?: NativeCredit;
}
/** A credit a renderer's runtime asks for. The lagoon names no runtime itself: it shows what the renderer declares. */
export interface NativeCredit {
  readonly text: string;
  readonly href?: string;
}

/**
 * The in-browser renderer's boot (ids from the Android web build's `progress`), with the seconds each
 * took in a warm boot of the example app (31 s in all) — the bar's shares only. A first visit is slower
 * where it downloads: the runtime, then the framework's and the app's classes as they load.
 */
const BROWSER_BOOT: ReadonlyArray<readonly [string, string, number]> = [
  ['opening', 'Opening the renderer', 0.5],
  ['runtime', 'Downloading the Java runtime', 1],
  ['jvm', 'Starting Java', 4],
  ['framework', 'Loading the Android framework', 5],
  ['setup', 'Setting up Android', 1],
  ['graphics', 'Loading the graphics runtime', 0.5],
  ['application', 'Creating the application', 8],
  ['activity', 'Launching the activity', 9],
  ['screen', 'Drawing the first screen', 2.5],
];
const PROCESS_BOOT: ReadonlyArray<readonly [string, string, number]> = [
  ['connecting', 'Connecting to the renderer', 1],
  ['screen', 'Drawing the first screen', 1],
];

/**
 * The display this PAGE asks for: `display=<w>x<h>` (dp) in its address — so a landscape or tablet
 * state is a URL like any other — else the renderer's own. Asked first on every connection, so a page
 * (a check, a fresh tab) never inherits the rotation another page left on the shared device.
 */
export function pageDisplay(): NativeDisplayRequest {
  const g = globalThis as { location?: Location };
  const m = new URLSearchParams(g.location?.search ?? '').get('display')?.match(/^(\d+)x(\d+)$/);
  return m ? { width: Number(m[1]), height: Number(m[2]) } : { reset: true };
}

const DEFAULT_PORT = 8787;

/**
 * Where the renderer listens. Set `window.__MOTU_NATIVE_URL__` (or `VITE_MOTU_NATIVE_URL` at build time)
 * to override; the default is port 8787 on the host that served the lagoon. A `ws:`/`wss:` address is a
 * renderer process; any other address is a PAGE that runs the renderer in the browser (the Android
 * renderer's web build, `?bridge`), opened in a hidden frame and spoken to with postMessage.
 */
export function rendererUrl(): string {
  const r = renderers();
  const chosen = renderer();
  if (chosen === 'local' && r.local) return r.local;
  if (r.server && r.browser) return chosen === 'browser' ? r.browser : r.server;
  return (r.server ?? r.browser)!;
}

export type RendererKind = 'server' | 'browser' | 'local';

/** What starts a renderer on a person's own computer (`motu renderer`, in the project). */
export const LOCAL_RENDERER_COMMAND = 'npx @motujs/cli renderer';

declare const __MOTU_NATIVE_APP__: string | undefined;
/**
 * The app this page's native islands belong to (its Android `applicationId`): baked in by the lagoon
 * build, or `window.__MOTU_NATIVE_APP__`. A renderer running another app is refused. Unset: no check.
 */
export function expectedApp(): string | undefined {
  const g = globalThis as { __MOTU_NATIVE_APP__?: string };
  const baked = typeof __MOTU_NATIVE_APP__ === 'string' ? __MOTU_NATIVE_APP__ : undefined;
  return g.__MOTU_NATIVE_APP__ || baked || undefined;
}

/**
 * The renderers this page can use. A lagoon may carry BOTH: the in-browser renderer
 * (`__MOTU_NATIVE_URL__`, any non-`ws:` address) and a renderer process (`__MOTU_NATIVE_SERVER__`, a
 * `ws:`/`wss:` address or a path on this page's own host). With neither, the server is port 8787 on the
 * host that served the page.
 */
export function renderers(): { server?: string; browser?: string; local?: string } {
  const g = globalThis as { __MOTU_NATIVE_URL__?: string; __MOTU_NATIVE_SERVER__?: string; location?: Location };
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const url = g.__MOTU_NATIVE_URL__ ?? env?.VITE_MOTU_NATIVE_URL;
  let server = g.__MOTU_NATIVE_SERVER__;
  if (server?.startsWith('/') && g.location) server = `${g.location.protocol === 'https:' ? 'wss' : 'ws'}://${g.location.host}${server}`;
  if (url && /^wss?:/i.test(url)) server ??= url;
  const browser = url && !/^wss?:/i.test(url) ? url : undefined;
  // A lagoon that names a renderer is a HOSTED one: a renderer on the viewer's own computer
  // (`motu renderer`) is offered beside it — never looked for unless chosen, because reaching localhost
  // from a public page makes a browser ask the person first. A lagoon naming none is served from the
  // project, and its default (port 8787 on its own host) already IS this computer's renderer.
  const local = server || browser ? `ws://127.0.0.1:${DEFAULT_PORT}` : undefined;
  if (!server && !browser) server = `ws://${g.location?.hostname || '127.0.0.1'}:${DEFAULT_PORT}`;
  return { server, browser, local };
}

const CHOICE = 'motu.native.renderer';
const FELL_BACK = 'motu.native.renderer.fellBack';

function store(kind: 'localStorage' | 'sessionStorage'): Storage | undefined {
  try {
    return (globalThis as unknown as Record<string, Storage | undefined>)[kind];
  } catch {
    return undefined; // storage refused (a sandboxed frame): no memory, the default applies
  }
}

/**
 * Which renderer runs this page's native islands, when both are on offer: the person's choice, kept per
 * browser; else the server, unless it could not be reached earlier in this tab.
 */
export function renderer(): RendererKind {
  const chosen = store('localStorage')?.getItem(CHOICE);
  if (chosen === 'server' || chosen === 'browser') return chosen;
  if (chosen === 'local' && renderers().local) return chosen;
  return store('sessionStorage')?.getItem(FELL_BACK) ? 'browser' : 'server';
}

/** The person's choice: kept per browser, and taken by reloading (every island moves to it at once). */
export function chooseRenderer(kind: RendererKind): void {
  store('localStorage')?.setItem(CHOICE, kind);
  store('sessionStorage')?.removeItem(FELL_BACK);
  (globalThis as { location?: Location }).location?.reload();
}

/** A browser driven by a check (Playwright, WebDriver): it keeps the settled, deterministic screen. */
function automated(): boolean {
  return !!(globalThis as { navigator?: { webdriver?: boolean } }).navigator?.webdriver;
}

/** A screen small enough that the phone should BE the page (immersive) rather than sit in it. */
const SMALL_SCREEN = '(max-width: 600px)';

/** Looks for a renderer at [url] every 2 s and reloads the page once one answers (once per page). */
let watchingLocal = false;
function watchForLocal(url: string, app?: string): void {
  if (watchingLocal || typeof WebSocket === 'undefined') return;
  watchingLocal = true;
  const look = () => {
    const ws = new WebSocket(url);
    const again = () => { ws.onclose = null; ws.close(); setTimeout(look, 2000); };
    const start = () => { ws.onclose = null; ws.close(); (globalThis as { location?: Location }).location?.reload(); };
    // Holding to an app, only a renderer running it starts the page over (the one running is another's).
    ws.onopen = () => (app ? ws.send(JSON.stringify({ type: 'hello', seq: 1 })) : start());
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(String(e.data)) as { type?: string; app?: string };
        if (m.type === 'ready') return m.app === app ? start() : again();
      } catch { /* not the answer */ }
    };
    ws.onclose = () => setTimeout(look, 2000);
    ws.onerror = () => setTimeout(look, 2000);
  };
  setTimeout(look, 2000);
}

/** True when the server is in use only because nobody chose it: a failure may then fall back. */
function serverByDefault(): boolean {
  const r = renderers();
  return !!(r.server && r.browser) && !store('localStorage')?.getItem(CHOICE) && renderer() === 'server';
}

/** The little of a WebSocket NrpClient uses: a renderer process, or a renderer running in a frame. */
interface NrpSocket {
  readonly readyState: number;
  /** Why it closed before it opened, when it can say. */
  readonly failure?: string;
  /** A boot step reported by an in-browser renderer. */
  onprogress?: ((step: string) => void) | null;
  /** The bytes an in-browser renderer has downloaded so far. */
  onbytes?: ((bytes: number) => void) | null;
  /** How busy its thread is (0–1) and the memory its page holds. */
  onload?: ((load: { cpu: number; heap?: number }) => void) | null;
  /** The credit an in-browser renderer's runtime asks for. */
  oncredit?: ((credit: NativeCredit) => void) | null;
  send(text: string): void;
  /** A renderer process's socket closes; a frame's renderer stays (it is this page's own). */
  close?(): void;
  onopen: (() => void) | null;
  onerror: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
}
const OPEN = 1;
/** No heartbeat (every 3 s) for this long: the link is gone. */
const SILENT_MS = 10_000;
/** One request for this long, the renderer otherwise alive: it is stuck on it. */
const STUCK_MS = 30_000;
interface AliveNotice { type: 'alive'; busy?: string; ms?: number }
/** A renderer process's connection: `lost` (closed or silent — reconnecting), or `stuck` on one request. */
export interface NativeHealth { state: 'ok' | 'lost' | 'stuck'; busy?: string; ms?: number }

/**
 * The renderer as a page in a hidden frame (the Android renderer's web build with `?bridge`): it boots a
 * JVM in the browser, then answers each NRP message posted to it with the same replies a renderer
 * process sends. One frame per page, like one WebSocket. Booting takes a while; requests wait for it.
 */
class FrameSocket implements NrpSocket {
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onprogress: ((step: string) => void) | null = null;
  onbytes: ((bytes: number) => void) | null = null;
  oncredit: ((credit: NativeCredit) => void) | null = null;
  onload: ((load: { cpu: number; heap?: number }) => void) | null = null;
  failure?: string;
  #frame: HTMLIFrameElement;
  #origin: string;

  constructor(url: string) {
    const at = new URL(url, location.href);
    this.#origin = at.origin;
    const frame = (this.#frame = document.createElement('iframe'));
    frame.src = at.href;
    frame.title = 'Android renderer (runs in this browser)';
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    // Off screen but rendered: a display:none frame may be throttled, and this one does the work.
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:400px;height:300px;border:0;opacity:0;pointer-events:none';
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || e.origin !== this.#origin) return;
      const d = e.data as { motuNrp?: string; motuNrpReady?: boolean; motuNrpFailed?: string; motuNrpProgress?: { step?: unknown; bytes?: unknown; cpu?: unknown; heap?: unknown };
        motuNrpCredit?: { text?: unknown; href?: unknown } };
      if (d?.motuNrpCredit) {
        const { text, href } = d.motuNrpCredit;
        // Shown as text and, when it is a web address, as a link: nothing else from the frame reaches the page.
        if (typeof text === 'string' && text) {
          this.oncredit?.({ text: text.slice(0, 80), ...(typeof href === 'string' && /^https:\/\//.test(href) ? { href } : {}) });
        }
      } else if (d?.motuNrpProgress) {
        if (typeof d.motuNrpProgress.step === 'string') this.onprogress?.(d.motuNrpProgress.step);
        if (typeof d.motuNrpProgress.bytes === 'number') this.onbytes?.(d.motuNrpProgress.bytes);
        const { cpu, heap } = d.motuNrpProgress;
        if (typeof cpu === 'number') this.onload?.({ cpu, ...(typeof heap === 'number' ? { heap } : {}) });
      } else if (d?.motuNrpReady) {
        this.readyState = OPEN;
        this.onopen?.();
      } else if (d?.motuNrpFailed) {
        console.error(`motu: the in-browser renderer did not start: ${d.motuNrpFailed}`);
        this.failure = `the in-browser renderer stopped: ${d.motuNrpFailed}`;
        this.readyState = 3;
        removeEventListener('message', onMessage);
        this.onerror?.();
        this.onclose?.();
      } else if (typeof d?.motuNrp === 'string') {
        this.onmessage?.({ data: d.motuNrp });
      }
    };
    addEventListener('message', onMessage);
    document.body.append(frame);
  }

  send(text: string): void {
    this.#frame.contentWindow?.postMessage({ motuNrp: text }, this.#origin);
  }
}

function openSocket(url: string): NrpSocket {
  if (!/^wss?:/i.test(url)) return new FrameSocket(url);
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer'; // pushed live frames (see StreamFrame)
  return ws as unknown as NrpSocket;
}

/**
 * A live frame a renderer PUSHED (NRP `stream`): the rectangle `x y w h` of the `width`×`height` surface
 * that changed since the frame before, as a PNG — or, when the page asked for it (`codecs: ['vp9']`) and
 * the renderer can encode it, the whole frame as VP9 (`codec: 'vp9'`, `key`, and the `codedWidth`×
 * `codedHeight` the encoder padded to). Wire: `MOTF`, a u32 (big-endian) JSON length, the JSON, the
 * picture (`png` holds it either way).
 */
export interface StreamFrame {
  frame: number;
  x: number; y: number; w: number; h: number;
  width: number; height: number;
  full: boolean;
  animating?: boolean;
  keyboard?: boolean;
  codec?: 'vp9';
  key?: boolean;
  codedWidth?: number;
  codedHeight?: number;
  png: Uint8Array;
}

/** VP9 profile 0, level 3.1 (up to 720×1280 at 30 fps and beyond), 8-bit. */
const VP9 = 'vp09.00.31.08';
let codecsAsked: Promise<string[]> | undefined;
/** Why this page does or does not ask for VP9 (said to the renderer, which logs it). */
let vp9Why = '';
/**
 * The codecs this page can decode live frames in (WebCodecs): VP9 is 10–35x fewer bytes than the PNG
 * rectangles on a phone's link. `localStorage['motu.native.stream'] = 'png'` asks for PNG only (exact pixels).
 */
function streamCodecs(): Promise<string[]> {
  return (codecsAsked ??= (async () => {
    try { if (localStorage.getItem('motu.native.stream') === 'png') { vp9Why = 'off'; return []; } } catch { /* no storage */ }
    if (typeof VideoDecoder === 'undefined') { vp9Why = 'no-webcodecs'; return []; }
    try {
      const s = await VideoDecoder.isConfigSupported({ codec: VP9, codedWidth: 720, codedHeight: 1280, optimizeForLatency: true });
      vp9Why = s.supported ? 'yes' : 'unsupported';
      return s.supported ? ['vp9'] : [];
    } catch (e) {
      vp9Why = `error: ${String(e).slice(0, 80)}`;
      return [];
    }
  })());
}

/** What a renderer says about the stream: it went `still`, or it `ended` (another page took the phone). */
export interface StreamNotice {
  type: 'stream';
  /** `app`: what the app did with the phone in a live frame (a dialog the system now shows, a vibration…). */
  state: 'still' | 'ended' | 'app';
  app?: unknown;
  keyboard?: boolean;
  reason?: string;
}

function parseStreamFrame(data: ArrayBuffer): StreamFrame | null {
  const b = new Uint8Array(data);
  if (b.length < 8 || b[0] !== 0x4d || b[1] !== 0x4f || b[2] !== 0x54 || b[3] !== 0x46) return null; // MOTF
  const n = new DataView(data).getUint32(4);
  const meta = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n)));
  return { ...meta, png: b.subarray(8 + n) };
}

/**
 * The app's sound (NRP `audio`): ~20 ms of one AudioTrack of the app, 16-bit little-endian interleaved.
 * Wire: `MOTA`, a u32 (big-endian) JSON length, the JSON (`track`, `rate`, `channels`, `seq`), the samples.
 */
export interface AudioChunk {
  track: number;
  rate: number;
  channels: number;
  seq: number;
  pcm: Int16Array;
}

function parseAudioChunk(data: ArrayBuffer): AudioChunk | null {
  const b = new Uint8Array(data);
  if (b.length < 8 || b[0] !== 0x4d || b[1] !== 0x4f || b[2] !== 0x54 || b[3] !== 0x41) return null; // MOTA
  const n = new DataView(data).getUint32(4);
  const meta = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n)));
  const bytes = b.slice(8 + n); // copied: aligned for 16-bit reads
  return { ...meta, pcm: new Int16Array(bytes.buffer, 0, bytes.length >> 1) };
}

/**
 * Plays what the renderer sends of the app's sound: each track's chunks one after the other, a little
 * ahead of now (the link's jitter), as the device's mixer plays its tracks together.
 */
class SoundOut {
  readonly ctx = new AudioContext({ latencyHint: 'interactive' });
  #next = new Map<number, number>();
  /** How far ahead of now a track (re)starts: what a late chunk may be late by without a gap. */
  static readonly AHEAD = 0.08;

  play(c: AudioChunk): void {
    const channels = Math.max(1, c.channels);
    const frames = Math.floor(c.pcm.length / channels);
    if (!frames || this.ctx.state === 'closed') return;
    const buffer = this.ctx.createBuffer(channels, frames, c.rate);
    for (let ch = 0; ch < channels; ch++) {
      const out = buffer.getChannelData(ch);
      for (let i = 0; i < frames; i++) out[i] = c.pcm[i * channels + ch] / 32768;
    }
    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.ctx.destination);
    const now = this.ctx.currentTime;
    // Starved (the app paused, the link stalled): start again a little ahead instead of in the past.
    const at = Math.max(this.#next.get(c.track) ?? 0, now + SoundOut.AHEAD);
    node.start(at);
    this.#next.set(c.track, at + buffer.duration);
  }

  close(): void {
    void this.ctx.close().catch(() => {});
  }
}

/** One connection per page, shared by every native island on it. Requests resolve on their ONE terminal reply. */
class NrpClient {
  #ws?: NrpSocket;
  #open?: Promise<NrpSocket>;
  #seq = 0;
  #waiting = new Map<number, (m: Terminal) => void>();
  #listeners = new Map<string, (e: NrpEvent) => void>();
  #displayListeners = new Set<(d: NativeDisplay) => void>();
  /** The device's display as last reported on this connection. */
  display?: NativeDisplay;
  readonly boot: NativeBoot;
  #bootListeners = new Set<(b: NativeBoot) => void>();

  constructor(readonly url: string) {
    const inBrowser = !/^wss?:/i.test(url);
    const now = typeof performance === 'undefined' ? 0 : performance.now();
    this.boot = {
      inBrowser,
      steps: (inBrowser ? BROWSER_BOOT : PROCESS_BOOT).map(([id, label, weight]) => ({ id, label, weight })),
      current: 0,
      started: now,
      since: now,
      ready: false,
    };
  }

  /** The boot as it goes (called at once with where it is). Returns the unsubscribe. */
  onBoot(fn: (b: NativeBoot) => void): () => void {
    this.#bootListeners.add(fn);
    fn(this.boot);
    return () => this.#bootListeners.delete(fn);
  }

  #emitBoot() {
    for (const fn of this.#bootListeners) fn(this.boot);
  }

  // ---- HEALTH (a renderer process only). Its heartbeat (`alive`, every 3 s, from its socket thread) tells a
  // link gone silent from a renderer alive but stuck on one request: an open socket alone tells neither.
  health: NativeHealth = { state: 'ok' };
  #healthListeners = new Set<(h: NativeHealth) => void>();
  /** When this connection last heard anything; heartbeats are only expected once one has come. */
  #heard = 0;
  #beats = false;
  #watch: ReturnType<typeof setInterval> | undefined;

  /** The connection's health (called at once with where it is). Returns the unsubscribe. */
  onHealth(fn: (h: NativeHealth) => void): () => void {
    this.#healthListeners.add(fn);
    fn(this.health);
    return () => this.#healthListeners.delete(fn);
  }

  #setHealth(h: NativeHealth) {
    const was = this.health;
    if (was.state === h.state && was.busy === h.busy && Math.floor((was.ms ?? 0) / 5000) === Math.floor((h.ms ?? 0) / 5000)) return;
    this.health = h;
    for (const fn of this.#healthListeners) fn(h);
  }

  #watchSilence(ws: NrpSocket, lost: () => void) {
    clearInterval(this.#watch);
    this.#heard = Date.now();
    this.#beats = false;
    this.#watch = setInterval(() => {
      if (this.#ws !== ws) return clearInterval(this.#watch);
      if (!this.#beats || Date.now() - this.#heard < SILENT_MS) return;
      // Nothing for three heartbeats: the link is gone (a tunnel, a mobile network) whatever the socket
      // says — a browser can take minutes to notice. Give it up and look for the renderer again.
      clearInterval(this.#watch);
      console.warn(`motu: the native renderer at ${this.url} has said nothing for ${Math.round((Date.now() - this.#heard) / 1000)} s — reconnecting`);
      (ws as unknown as { close?: () => void }).close?.();
      lost();
    }, 1000);
  }

  #byteSamples: Array<[number, number]> = [];

  // ---- THE STREAM (a renderer process only): frames it pushes while a screen is live, acknowledged one by one.
  #onStreamFrame: ((f: StreamFrame) => void) | null = null;
  #onStreamStill: ((m: StreamNotice) => void) | null = null;
  #onStreamEnd: (() => void) | null = null;
  /** The app's sound, while this page hears it (see SoundOut). */
  #onAudio: ((c: AudioChunk) => void) | null = null;
  onAudio(play: ((c: AudioChunk) => void) | null): void {
    this.#onAudio = play;
  }

  #opened = false;
  /** Why this page will not use the renderer at this address: it runs another app. */
  #refused: string | undefined;
  #retryMs = 1000;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #reopenListeners = new Set<() => void>();

  /** Called each time the connection opens again after it was lost: re-establish what the renderer held. */
  onReopen(listener: () => void): () => void {
    this.#reopenListeners.add(listener);
    return () => this.#reopenListeners.delete(listener);
  }

  #reconnectSoon(): void {
    if (this.#retryTimer) return;
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = undefined;
      this.#connect().catch(() => {
        this.#retryMs = Math.min(this.#retryMs * 2, 15000);
        this.#reconnectSoon();
      });
    }, this.#retryMs);
  }

  /** A renderer process can push live frames; an in-browser one is ticked by its page. */
  get canStream(): boolean {
    return !this.boot.inBrowser;
  }

  onStream(frame: ((f: StreamFrame) => void) | null, still?: (m: StreamNotice) => void, end?: () => void): void {
    this.#onStreamFrame = frame;
    this.#onStreamStill = frame ? (still ?? null) : null;
    this.#onStreamEnd = frame ? (end ?? null) : null;
  }

  /** A pushed frame is drawn: room for the next (the renderer keeps a few in flight, no more). */
  ack(frame: number): void {
    if (this.#ws?.readyState === OPEN) this.#ws.send(JSON.stringify({ type: 'ack', frame }));
  }

  /** The renderer's download so far; the rate is over the last few seconds. */
  #bootBytes(bytes: number) {
    const now = performance.now();
    const s = this.#byteSamples;
    s.push([now, bytes]);
    while (s.length > 2 && now - s[0][0] > 4000) s.shift();
    this.boot.bytes = bytes;
    this.boot.rate = s.length > 1 && now > s[0][0] ? ((bytes - s[0][1]) * 1000) / (now - s[0][0]) : undefined;
    this.#emitBoot();
  }

  /** A step began: the one under way is over, any between were passed without a word (a build without them). */
  #bootStep(id: string) {
    const b = this.boot;
    const at = b.steps.findIndex((s) => s.id === id);
    if (at <= b.current) return;
    const now = performance.now();
    b.steps[b.current].ms = now - b.since;
    for (let i = b.current + 1; i < at; i++) b.steps[i].skipped = true;
    b.current = at;
    b.since = now;
    this.#emitBoot();
  }

  onDisplay(fn: (d: NativeDisplay) => void): () => void {
    this.#displayListeners.add(fn);
    if (this.display) fn(this.display);
    return () => this.#displayListeners.delete(fn);
  }

  #noteDisplay(m: Terminal) {
    const d = m.type === 'settled' ? (m as Settled & { display?: NativeDisplay }).display : undefined;
    if (!d) return;
    this.display = d;
    for (const fn of this.#displayListeners) fn(d);
  }

  onEvents(slot: string, fn: ((e: NrpEvent) => void) | null): void {
    if (fn) this.#listeners.set(slot, fn);
    else this.#listeners.delete(slot);
  }

  request(msg: Record<string, unknown>): Promise<Terminal> {
    return this.#connect().then(
      (ws) =>
        new Promise<Terminal>((resolve) => {
          const seq = ++this.#seq;
          this.#waiting.set(seq, resolve);
          ws.send(JSON.stringify({ ...msg, seq }));
        }),
      (e: Error): Terminal => ({ type: 'error', seq: -1, code: 2, message: e.message }),
    );
  }

  /** The renderer runs this page's app (or cannot say): the connection is this page's. */
  #opening(ws: NrpSocket, resolve: (ws: NrpSocket) => void): void {
    this.#bootStep('screen');
    if (!this.boot.ready) {
      this.boot.ready = true;
      this.boot.failed = undefined;
      this.#emitBoot();
    }
    // This page's display, before anything it mounts (one connection's requests are taken in order).
    const seq = ++this.#seq;
    this.#waiting.set(seq, (m) => {
      if (m.type === 'error') console.error(`motu: the display this page asks for: ${m.message}`);
    });
    ws.send(JSON.stringify({ type: 'display', ...pageDisplay(), seq }));
    // Open again after a connection that went away: the renderer may be a new one (restarted, a tunnel
    // re-made) that knows none of this page's islands. They mount again, in order, before anything else.
    if (this.#opened) for (const listener of [...this.#reopenListeners]) listener();
    this.#opened = true;
    this.#retryMs = 1000;
    this.#setHealth({ state: 'ok' });
    if (this.canStream) this.#watchSilence(ws, () => { ws.onclose?.(); ws.onclose = null; });
    resolve(ws);
  }

  #connect(): Promise<NrpSocket> {
    if (this.#refused) return Promise.reject(new Error(this.#refused));
    if (this.#ws?.readyState === OPEN) return Promise.resolve(this.#ws);
    if (this.#open) return this.#open;
    this.#open = new Promise<NrpSocket>((resolve, reject) => {
      const ws = openSocket(this.url);
      ws.onprogress = (step) => this.#bootStep(step);
      ws.onbytes = (bytes) => this.#bootBytes(bytes);
      ws.onload = ({ cpu, heap }) => {
        this.boot.cpu = cpu;
        if (heap != null) this.boot.heap = heap;
        this.#emitBoot();
      };
      ws.oncredit = (credit) => {
        this.boot.credit = credit;
        this.#emitBoot();
      };
      const local = this.url === renderers().local && renderer() === 'local';
      let helloSeq = -1;
      ws.onopen = () => {
        this.#ws = ws;
        // Which app this renderer runs, before anything else is sent: two apps' renderers answer on one
        // port (this computer's) and one hosted path, and a page drawing another app's screens as its own
        // is worse than no screen. Nothing mounts until the renderer has said it runs this page's app.
        const app = expectedApp();
        if (!app) return this.#opening(ws, resolve);
        const seq = (helloSeq = ++this.#seq);
        this.#waiting.set(seq, (m) => {
          const runs = (m as { app?: string }).app;
          if (m.type === 'ready' && (runs === app || runs === undefined)) {
            // A renderer too old to say which app it runs cannot be held to one: said, not refused.
            if (runs === undefined) console.warn(`motu: the renderer at ${this.url} does not say which app it runs (this page is ${app})`);
            return this.#opening(ws, resolve);
          }
          if (m.type === 'error' && m.code === 2) return; // the connection went away first: onclose says so
          const other = runs ?? /runs ([\w.]+)/.exec(m.type === 'error' ? m.message : '')?.[1] ?? 'another app';
          this.#refused = `${local ? "This computer's renderer" : `The renderer at ${this.url}`} runs ${other}, not ${app} (this lagoon's app).`
            + (local ? ` Stop it, and in this app's project run: ${LOCAL_RENDERER_COMMAND} — this page connects as soon as it starts.` : '');
          console.error(`motu: ${this.#refused}`);
          this.boot.ready = false;
          this.boot.failed = this.#refused;
          this.#emitBoot();
          ws.onclose = null;
          ws.close?.();
          this.#ws = undefined;
          if (local) watchForLocal(this.url, app);
          reject(new Error(this.#refused));
        });
        ws.send(JSON.stringify({ type: 'hello', expect: app, seq }));
      };
      ws.onerror = () => {
        const message = ws.failure ?? `the native renderer is not reachable at ${this.url}`;
        if (!this.boot.ready && serverByDefault()) {
          // Nobody chose the server and it is not there: this tab runs Android in the browser instead.
          const tab = store('sessionStorage');
          tab?.setItem(FELL_BACK, '1');
          if (tab?.getItem(FELL_BACK)) {
            console.warn(`motu: ${message} — running the native islands in this browser instead`);
            (globalThis as { location?: Location }).location?.reload();
          }
        }
        if (!this.boot.ready) {
          this.boot.failed = local && !this.#opened
            ? `No renderer is running on this computer. In the project, run: ${LOCAL_RENDERER_COMMAND} — this page connects as soon as it starts.`
            : message;
          this.#emitBoot();
        }
        // The person chose this computer's renderer: watch for it, and start over the moment it answers.
        if (local && !this.#opened) watchForLocal(this.url, expectedApp());
        reject(new Error(message));
      };
      ws.onclose = () => {
        if (this.#ws !== ws && this.#ws !== undefined) return; // a socket given up already (silent), closing late
        if (this.#opened && this.canStream) this.#setHealth({ state: 'lost' });
        clearInterval(this.#watch);
        this.#open = undefined;
        this.#ws = undefined;
        this.#onStreamEnd?.();
        // A renderer PROCESS that went away is looked for again, so the page is back before the next tap.
        if (this.#opened && this.canStream) this.#reconnectSoon();
        // Anything still waiting will never be answered: could not run, retry.
        for (const [seq, done] of this.#waiting) done({ type: 'error', seq, code: 2, message: 'the native renderer closed the connection' });
        this.#waiting.clear();
      };
      ws.onmessage = (e) => {
        this.#heard = Date.now();
        if (e.data instanceof ArrayBuffer) {
          const a = parseAudioChunk(e.data);
          if (a) { this.#onAudio?.(a); return; }
          const f = parseStreamFrame(e.data);
          if (f) this.#onStreamFrame?.(f);
          return;
        }
        const m = JSON.parse(String(e.data)) as Terminal | NrpEvent | StreamNotice | AliveNotice;
        if (m.type === 'alive') {
          this.#beats = true;
          // Alive, and either free or on one request for longer than any request takes: stuck.
          this.#setHealth(m.busy && (m.ms ?? 0) > STUCK_MS ? { state: 'stuck', busy: m.busy, ms: m.ms } : { state: 'ok' });
          return;
        }
        if (m.type === 'stream') {
          this.#onStreamStill?.(m as StreamNotice);
          return;
        }
        if (m.type === 'event') {
          this.#listeners.get(m.slot)?.(m);
          return;
        }
        this.#noteDisplay(m);
        // A renderer from before `ready` carried its request's number answers the app question with none.
        if (m.type === 'ready' && m.seq === undefined) (m as { seq: number }).seq = helloSeq;
        const done = this.#waiting.get(m.seq);
        if (done) {
          this.#waiting.delete(m.seq);
          done(m);
        }
      };
    }).finally(() => {
      if (!this.#ws) this.#open = undefined;
    });
    return this.#open;
  }
}

const clients = new Map<string, NrpClient>();
function clientFor(url: string): NrpClient {
  let c = clients.get(url);
  if (!c) clients.set(url, (c = new NrpClient(url)));
  return c;
}

// ------------------------------------------------------------------------------------------ the island

/** An input by Kotlin parameter name, or `{ name, default }` when the composable has no default of its own. */
export type NativeInput = string | { readonly name: string; readonly default?: unknown; readonly required?: boolean };
const inputName = (i: NativeInput) => (typeof i === 'string' ? i : i.name);

export interface NativeContract {
  /**
   * The composable's value parameters this island takes from the region (by Kotlin parameter name).
   * A default declared HERE is motu's, not the app's: use it where the Kotlin parameter has none, so
   * the island still renders from defaults alone, and take the value from the host's own starting state.
   */
  input?: readonly NativeInput[];
  /** Kotlin lambda parameter -> the island's event name, e.g. `{ onIncrement: 'increment' }`. */
  output?: Readonly<Record<string, string>>;
}

export interface NativeElementSpec<C extends NativeContract> {
  tag: string;
  platform: 'android';
  /** Fully qualified function: `<package>.<FileKt>.<function>`, e.g. `dev.example.hello.GroupSummaryKt.GroupSummary`. */
  target: string;
  contract: C;
}

/**
 * A native island as an element-registry entry. It registers itself (`define`), the way an AngularJS
 * island does, and carries its contract as a literal type so the archipelago's wiring check
 * (`RegionWiringOk`) sees the events it declares.
 */
export function nativeElement<const C extends NativeContract>(spec: NativeElementSpec<C>) {
  observed.set(spec.target, spec.tag);
  return {
    tag: spec.tag,
    platform: spec.platform,
    target: spec.target,
    define: (shared: { css?: string; defaultTheme?: MotuTheme }) =>
      defineIsland(spec.tag, (ctx) => mountNative(spec, ctx.container, ctx.props), {
        contract: {
          input: (spec.contract.input ?? []).map((i) => (typeof i === 'string' ? i : { ...i })),
          output: { ...(spec.contract.output ?? {}) },
        },
        css: shared.css,
        defaultTheme: shared.defaultTheme,
        isolation: 'light',
      }),
    options: { contract: spec.contract },
  };
}

// ------------------------------------------------------------------------------------------ the screen

/**
 * Every composable this lagoon declares — an island's function (with its tag) or a region's root (null) —
 * so the APP screen can ask the renderer which of them the running app composed, and with what.
 */
const observed = new Map<string, string | null>();

/** What the app composed of the declared composables, after a request (`AppMode.composed`). */
export interface AppComposed {
  /** The Activity in front. */
  activity: string | null;
  /** Each declared composable on screen: its function, its island tag (null for a root), its arguments. */
  composed: { target: string; tag: string | null; args: Record<string, unknown> }[];
}

/**
 * The event the app screen dispatches (bubbling, out of its shadow root) after every reply that says
 * what the app composed. Nothing on the native side decides what a region IS: the gallery maps the
 * targets to its own declarations.
 */
export const APP_COMPOSED_EVENT = 'motu-app-composed';

const SCREEN_TAG = 'motu-native-screen';

export interface NativeRootSpec {
  platform: 'android';
  /** The app's own arrangement: a composable whose `@Composable () -> Unit` parameters are the places islands fill. */
  target: string;
}

/**
 * The region's ROOT, when it is a native screen: the app's own root composable (e.g.
 * `dev.example.hello.GroupScreenKt.GroupScreen`). Declare it as the archipelago's `root`, with
 * `slots` mapping each of its places to an island. The lagoon renders `<motu-native-screen>`; the
 * renderer composes the root once at the device's size with every island in its place, and the
 * screen shows that one frame — the arrangement the app itself draws, not a copy of it.
 */
export function nativeRoot(spec: NativeRootSpec): ElementRoot {
  observed.set(spec.target, null);
  defineScreen();
  return elementRoot(SCREEN_TAG, { platform: spec.platform, target: spec.target });
}

export interface NativeAppSpec {
  platform: 'android';
  /** An Activity of the app (`.SettingsActivity`, or its full class name); the manifest's LAUNCHER by default. */
  activity?: string;
}

/**
 * The APP as a screen: its real Activities run in the renderer, started as on a fresh install, its own
 * navigation (`startActivity`, results, Back) followed as a device follows it. Nothing about the app's
 * screens, routes or results is declared here: the renderer reads them from the app (its manifest, the
 * Intents it builds). Use it as a screen's layout (`screen({ layout: nativeApp(…), slots: {} })`): the
 * lagoon then shows the app the way a person meets it, around the regions it is made of.
 */
export function nativeApp(spec: NativeAppSpec): ElementRoot {
  defineScreen();
  return elementRoot(SCREEN_TAG, { platform: spec.platform, app: spec.activity ?? '', target: `app:${spec.activity ?? 'launcher'}` });
}

/** What the app did since the last reply (`AppMode`): an Activity finished, a Toast, an Intent that left it. */
type AppHappened =
  | { kind: 'toast'; text: string }
  | { kind: 'intent'; action?: string; type?: string; chooser?: boolean; title?: string | null; extras?: Record<string, unknown> }
  | { kind: 'finished'; activity: string; result?: string }
  | { kind: 'device'; service: string; text: string; level: 'info' | 'warn' | 'error'; steps?: [number, boolean][]; posted?: boolean; key?: string; text2?: string }
  | { kind: string };
type AppReply = Settled & {
  /** The phone around the app: its knobs and what the app listens to. */
  device?: DeviceState;
  /** What the system shows over the app, waiting for the person (a share sheet, a permission dialog…). */
  pending?: DevicePending;
  /** Another app the person opened, in front of this one. */
  outside?: DeviceOutside;
  /** The phone's status and gesture bars, as the app's window is told them (absent: no bars). */
  bars?: SystemBarsState;
  activity?: string | null;
  title?: string | null;
  stack?: string[];
  happened?: AppHappened[];
  composed?: { target: string; args?: Record<string, unknown> }[];
};

interface NativeScreenElement extends HTMLElement {
  paintFrame(png: string, width: number, height: number, density: number): void;
  /**
   * Which element holds the island mounted as renderer slot [slot], so a reply can move it; and how to
   * read that island again (a settled reply: its frame and readable nodes) once live frames go still.
   */
  register(slot: string, holder: HTMLElement | null, refresh?: (pictured?: boolean) => void): void;
  place(places: Record<string, [number, number, number, number]>, density: number): void;
  /** LIVE: a person's pointer is the app's finger and frames are drawn as they happen (see below). */
  readonly live: boolean;
  /** After an island's input or key change in live mode: draw the frames that follow it. */
  frames(): void;
  /** The device's display, as last reported. */
  readonly displayNow: NativeDisplay | undefined;
  /** Rotate or resize the device (a configuration change in the app), then read every island again. */
  display(size: NativeDisplayRequest): Promise<NativeDisplay | undefined>;
  /** Swap the display's width and height. */
  rotate(): Promise<NativeDisplay | undefined>;
  /** A line in the device's "What happened" panel, from the page around it — with a button, if given. */
  note(n: NativeNote): void;
}

/** A line for the device's panel: what the page around the device has to say, and what a person can do. */
export interface NativeNote {
  text: string;
  action?: { label: string; run: () => void };
}

/**
 * Fired (bubbling, composed) each time a native island's output runs: the island's tag, the Kotlin
 * parameter, and the declared event. The lagoon decides whether its region answers it; [note] writes to
 * the device's panel when the island sits on a device that has one.
 */
export const NATIVE_OUTPUT_EVENT = 'motu-native-output';
export interface NativeOutputDetail {
  tag: string;
  output: string;
  event: string;
  note?: (n: NativeNote) => void;
}

/**
 * The last settled frame each screen drew, by its target. A lagoon REMOUNTS a region to show another
 * flow (a new element, its renderer mount made again), and the frame for the new state takes a moment
 * — seconds, with the renderer in a phone's browser. Meanwhile the new element shows the last one,
 * dimmed, instead of a black screen. It is never read as evidence: the slot stays pending until its
 * own frame is back.
 */
const lastFrames = new Map<string, { png: string; width: number; height: number; density: number }>();

/** The sizes the bezel offers (portrait, dp); rotating swaps them. */
const DISPLAY_PRESETS: ReadonlyArray<readonly [string, number, number]> = [
  ['Phone', 360, 640],
  ['Small phone', 320, 568],
  ['Large phone', 412, 915],
  ['Small tablet', 600, 960],
  ['Tablet', 800, 1280],
];

/**
 * A device's screen: the frame the renderer drew for the whole root, at its CSS size, inside a plain
 * bezel (the lagoon's chrome — nothing in it comes from the app). The islands stay this element's
 * children, as React rendered them; a <slot> lays them over the frame, each where its place is.
 */
/** The keys that go to the app as KeyEvents (DOM `KeyboardEvent.code`); everything else typed is text. */
const KEYS = new Set(['Backspace', 'Delete', 'Enter', 'NumpadEnter', 'Tab', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

function defineScreen(): void {
  if (typeof customElements === 'undefined' || customElements.get(SCREEN_TAG)) return;
  customElements.define(
    SCREEN_TAG,
    class extends HTMLElement implements NativeScreenElement {
      #img?: HTMLImageElement;
      #screen?: HTMLDivElement;
      #holders = new Map<string, HTMLElement>();
      #refresh = new Map<string, (pictured?: boolean) => void>();
      #density = 1;
      #live = false;
      #liveButton?: HTMLButtonElement;
      #soundButton?: HTMLButtonElement;
      /** This page hears the app (see #setSound). */
      #sound?: { out: SoundOut; reopenOff: () => void };
      /** The bezel's progress bar: the RENDERER at work on an input (a new Activity opening), never the app. */
      #working?: HTMLElement;
      #workingCount = 0;
      #health?: HTMLElement;
      #healthOff?: () => void;
      #workingTimer?: ReturnType<typeof setTimeout>;

      // ---- THE BOOT. Until the first frame, the screen shows how far the renderer has come instead of
      // black: an in-browser one boots a JVM and Android, which takes a while and longer on a first visit.
      #boot?: HTMLDivElement;
      #bootTimer?: ReturnType<typeof setInterval>;
      #bootOff?: () => void;

      #showBoot(b: NativeBoot) {
        const box = this.#boot;
        if (!box) return;
        const now = performance.now();
        const secs = (ms: number) => (ms < 950 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`);
        const title = box.querySelector('.boot-title')!;
        // Android already running (this screen was mounted again, for another state): only the drawing
        // is left, and the boot's steps and clock — long over — would say it is starting again.
        const drawing = b.ready && !b.failed;
        title.textContent = b.failed
          ? 'The renderer could not start'
          : drawing ? 'Drawing the screen' : b.inBrowser ? 'Starting Android in this browser' : 'Waiting for the native renderer';
        const list = box.querySelector('.boot-steps')!;
        list.replaceChildren(
          ...b.steps.map((step, i) => {
            const li = document.createElement('li');
            const state = step.skipped ? 'skipped' : i < b.current ? 'done' : i === b.current ? (b.failed ? 'failed' : 'now') : 'todo';
            li.className = state;
            const mark = document.createElement('span');
            mark.className = 'mark';
            mark.textContent = state === 'done' ? '✓' : state === 'failed' ? '✕' : state === 'skipped' ? '–' : '';
            const label = document.createElement('span');
            label.className = 'label';
            label.textContent = step.label;
            const time = document.createElement('span');
            time.className = 'time';
            time.textContent = state === 'done' && step.ms != null ? secs(step.ms) : state === 'now' ? secs(now - b.since) : '';
            li.append(mark, label, time);
            return li;
          }),
        );
        // The bar: the steps done, and the one under way creeping toward its share (it never claims it).
        const total = b.steps.reduce((n, st) => n + st.weight, 0);
        const done = b.steps.slice(0, b.current).reduce((n, st) => n + st.weight, 0);
        const w = b.steps[b.current].weight;
        const part = b.failed ? 0 : w * (1 - Math.exp(-(now - b.since) / (w * 1000)));
        (box.querySelector('.boot-fill') as HTMLElement).style.width = `${Math.min(100, ((done + part) / total) * 100).toFixed(1)}%`;
        box.querySelector('.boot-total')!.textContent = `${secs(now - b.started)}`;
        // Network or CPU? What has come down, and how fast of late: a slow step at a low rate is the network.
        const mb = (n: number) => (n >= 1e7 ? `${Math.round(n / 1e6)}` : (n / 1e6).toFixed(1));
        // What the boot is waiting on: the NETWORK (bytes coming in) or the CPU (the renderer's thread busy
        // starting Java and Android), with a meter each, and the memory the page holds. Said in one line
        // too, since that is the question a long boot raises.
        const net = box.querySelector('.boot-net') as HTMLElement;
        if (b.bytes == null && b.cpu == null) net.replaceChildren();
        else {
          const row = (name: string, fill: number | null, value: string) => {
            const r = document.createElement('div');
            r.className = 'boot-meter';
            const n = document.createElement('span');
            n.className = 'boot-meter-name';
            n.textContent = name;
            const bar = document.createElement('span');
            bar.className = 'boot-meter-bar';
            if (fill != null) {
              const f = document.createElement('span');
              f.style.width = `${Math.round(Math.max(0, Math.min(1, fill)) * 100)}%`;
              bar.append(f);
            } else bar.style.visibility = 'hidden';
            const v = document.createElement('span');
            v.className = 'boot-meter-value';
            v.textContent = value;
            r.append(n, bar, v);
            return r;
          };
          const live = !b.failed;
          const rate = live ? (b.rate ?? 0) : 0;
          // Log scale: 10 kB/s is empty, 10 MB/s full — a phone's link and a desktop's both move it.
          const netFill = rate > 0 ? Math.log10(rate / 1e4) / 3 : 0;
          const rows = [
            row('Network', netFill, `${b.rate != null && live ? `${mb(b.rate)} MB/s · ` : ''}${mb(b.bytes ?? 0)} MB loaded`),
          ];
          if (b.cpu != null) rows.push(row('CPU', live ? b.cpu : 0, `${Math.round((live ? b.cpu : 0) * 100)}% busy`));
          if (b.heap != null) rows.push(row('Memory', null, `${Math.round(b.heap / 1e6)} MB`));
          if (live && b.cpu != null) {
            const downloading = rate > 20e3, working = b.cpu > 0.4;
            const why = document.createElement('div');
            why.className = 'boot-why';
            why.textContent = downloading && working ? 'Downloading and working: both the network and the CPU are busy'
              : downloading ? 'Waiting on the network: downloading'
              : working ? 'Waiting on the CPU: the network is done, this device is working'
              : 'Neither the network nor the CPU is busy';
            rows.push(why);
          }
          net.replaceChildren(...rows);
        }
        const note = box.querySelector('.boot-note')!;
        note.textContent = b.failed ?? (b.inBrowser ? 'A first visit downloads the runtime; later ones start from this browser\'s cache.' : '');
        // Said once per step, not once a second: the live region holds the step's name only.
        const now$ = box.querySelector('.boot-now')!;
        const said = b.failed ? `The renderer could not start: ${b.failed}` : b.steps[b.current].label;
        if (now$.textContent !== said) now$.textContent = said;
        box.dataset.state = b.failed ? 'failed' : drawing ? 'drawing' : 'booting';
      }

      disconnectedCallback() {
        if (this.#sound) void this.#setSound(false);
        this.#healthOff?.();
        this.#healthOff = undefined;
        if (this.#bootTimer) clearInterval(this.#bootTimer);
        this.#bootTimer = undefined;
        if (this.#immersive) {
          // Gone (another state mounted): give the page its scrolling back; the next screen decides again.
          document.documentElement.style.overflow = this.#overflowBefore;
          (window.visualViewport ?? window).removeEventListener('resize', this.#onViewport);
          this.#immersive = false;
          this.removeAttribute('data-motu-immersive');
        }
      }

      #endBoot() {
        if (this.#bootTimer) clearInterval(this.#bootTimer);
        this.#bootTimer = undefined;
        this.#bootOff?.();
        this.#bootOff = undefined;
        this.#boot?.remove();
        this.#boot = undefined;
        // LIVE IS THE DEFAULT for a person, on every renderer: it is what scrolls, flings and animates,
        // and a streamed phone is now quick enough that the settled frames have nothing left to offer
        // them. A check keeps the settled screen (deterministic: a flow's `click` is a settled tap). On a
        // renderer process the live phone is one person's: when someone else holds it, this page says so
        // and stays settled — it never takes it from them.
        if (!this.#liveChosen && (!clientFor(rendererUrl()).canStream || !automated())) this.#setLive(true);
      }
      /** The person turned live on or off themselves: nothing turns it on for them after that. */
      #liveChosen = false;

      get live() {
        return this.#live;
      }

      // ---- THE DISPLAY. Rotate or resize the device: the renderer makes it a configuration change (the
      // app's Activities recreated as Android recreates them, a region's screen relaid with its islands'
      // state kept), and every island is read again at the new size. The display is the DEVICE's: every
      // page on the renderer shares it; a page asks for its own (`display=` in its address) when it opens.
      #displayNow?: NativeDisplay;
      #said?: HTMLDivElement;

      // ---- WHAT HAPPENED. What the person should know — a Toast, a share the app handed to the system,
      // an error, the live phone being busy — is kept, newest first, in a panel BESIDE the device (a bottom
      // sheet in immersive mode), never as a line that replaces the last one under the screen. A Toast is
      // also drawn on the screen for a moment, where Android draws it.
      #events: Array<{ at: Date; text: string; kind: string; action?: NativeNote['action'] }> = [];

      note(n: NativeNote) {
        this.#say(n.text, 'note', n.action);
      }
      #eventsList?: HTMLOListElement;
      #eventsCount?: HTMLElement;

      #say(text: string, kind: 'toast' | 'share' | 'error' | 'warn' | 'device' | 'note' = 'note', action?: NativeNote['action']) {
        if (!text) return;
        this.#events.unshift({ at: new Date(), text, kind, ...(action ? { action } : {}) });
        this.#events.length = Math.min(this.#events.length, 100);
        if (this.#said) this.#said.textContent = text; // announced (visually hidden)
        this.#renderEvents();
      }

      #renderEvents() {
        const list = this.#eventsList;
        if (!list) return;
        list.replaceChildren(...this.#events.map((e) => {
          const li = document.createElement('li');
          li.dataset.kind = e.kind;
          const time = document.createElement('time');
          time.dateTime = e.at.toISOString();
          time.textContent = e.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          const what = document.createElement('span');
          what.textContent = e.text;
          li.append(time, what);
          if (e.action) {
            const { label, run } = e.action;
            const go = document.createElement('button');
            go.type = 'button';
            go.className = 'events-action';
            go.textContent = label;
            go.addEventListener('click', run);
            li.append(go);
          }
          return li;
        }));
        const empty = list.parentElement?.querySelector('.events-empty') as HTMLElement | null;
        if (empty) empty.hidden = this.#events.length > 0;
        if (this.#eventsCount) this.#eventsCount.textContent = this.#events.length ? String(this.#events.length) : '';
      }

      #toast(text: string) {
        const screen = this.#screen;
        if (!screen) return;
        screen.querySelector('.toast')?.remove();
        const t = document.createElement('div');
        t.className = 'toast';
        t.setAttribute('aria-hidden', 'true'); // the panel announces it
        t.textContent = text;
        screen.append(t);
        setTimeout(() => t.remove(), 2500);
      }

      // ---- IMMERSIVE. On a small screen the phone IS the page: it fills the viewport, the app is given
      // exactly that display (no scaling, no letterbox), the page under it stops scrolling, and a thin bar
      // on top keeps Back, Relaunch, live, what happened, and the way out. Entered by itself on a small
      // screen (never under a check), and from the bezel's ⛶ on a larger one.
      #immersive = false;
      #displayBefore?: NativeDisplay;
      #overflowBefore = '';
      #fitTimer = 0;
      #onViewport = () => {
        clearTimeout(this.#fitTimer);
        this.#fitTimer = window.setTimeout(() => this.#fit(), 250);
      };

      get immersive() {
        return this.#immersive;
      }

      setImmersive(on: boolean) {
        if (on === this.#immersive) return;
        this.#immersive = on;
        this.toggleAttribute('data-motu-immersive', on);
        this.toggleAttribute('data-motu-sheet', false);
        const html = document.documentElement;
        const vv = window.visualViewport;
        if (on) {
          this.#displayBefore = this.#displayNow;
          this.#overflowBefore = html.style.overflow;
          html.style.overflow = 'hidden';
          (vv ?? window).addEventListener('resize', this.#onViewport);
          this.#fit();
        } else {
          html.style.overflow = this.#overflowBefore;
          (vv ?? window).removeEventListener('resize', this.#onViewport);
          // The display it had — or, entered before one was known (a small screen, at mount), the page's own.
          const d = this.#displayBefore;
          if (!d) void this.display(pageDisplay());
          else if (d.width !== this.#displayNow?.width || d.height !== this.#displayNow?.height) void this.display({ width: d.width, height: d.height });
        }
      }

      /** The display the viewport holds under the immersive bar, in dp (a CSS px is a dp here). */
      #fit() {
        if (!this.#immersive) return;
        const bar = this.shadowRoot?.querySelector('.bar') as HTMLElement | null;
        const vv = window.visualViewport;
        const width = Math.floor(vv?.width ?? window.innerWidth);
        const height = Math.floor((vv?.height ?? window.innerHeight) - (bar?.offsetHeight ?? 44));
        const now = this.#displayNow;
        if (width < 200 || height < 200 || (now && now.width === width && now.height === height)) return;
        void this.display({ width, height });
      }
      #rotateButton?: HTMLButtonElement;
      #sizeSelect?: HTMLSelectElement;

      get displayNow() {
        return this.#displayNow;
      }

      #showDisplay(d: NativeDisplay) {
        this.#displayNow = d;
        this.dataset.motuDisplay = `${d.width}x${d.height}`;
        if (this.#sizeSelect) {
          const [w, h] = d.width <= d.height ? [d.width, d.height] : [d.height, d.width];
          const known = DISPLAY_PRESETS.some(([, pw, ph]) => pw === w && ph === h);
          this.#sizeSelect.value = known ? `${w}x${h}` : 'other';
          // Each option reads as the screen would be drawn now: rotated, "Phone" is 640×360.
          const land = d.width > d.height;
          for (const [label, pw, ph] of DISPLAY_PRESETS) {
            const option = this.#sizeSelect.querySelector(`option[value="${pw}x${ph}"]`) as HTMLOptionElement;
            option.textContent = `${label} · ${land ? `${ph}×${pw}` : `${pw}×${ph}`}`;
          }
          const other = this.#sizeSelect.querySelector('option[value="other"]') as HTMLOptionElement;
          other.hidden = known;
          other.textContent = `${d.width}×${d.height}`;
        }
        if (this.#rotateButton) this.#rotateButton.title = `Rotate the device (now ${d.width}×${d.height} dp, ${d.orientation})`;
      }

      async display(size: NativeDisplayRequest): Promise<NativeDisplay | undefined> {
        const r = await this.#send({ type: 'display', ...size });
        if (!r || r.type !== 'settled') {
          console.error(`motu: display: ${(r as NrpError | null)?.message ?? 'no island is mounted on this screen'}`);
          return this.#displayNow;
        }
        // Every island again: the screen was relaid, the frame has the new size, each place moved.
        for (const refresh of this.#refresh.values()) refresh();
        this.frames();
        return this.#displayNow;
      }

      rotate() {
        const d = this.#displayNow;
        return d ? this.display({ width: d.height, height: d.width }) : Promise.resolve(undefined);
      }

      register(slot: string, holder: HTMLElement | null, refresh?: () => void) {
        if (holder) this.#holders.set(slot, holder);
        else this.#holders.delete(slot);
        if (holder && refresh) this.#refresh.set(slot, refresh);
        else this.#refresh.delete(slot);
      }

      // ---- LIVE. Off by default: the region's checks drive this screen through its readable nodes (a
      // flow's `click` is a settled tap), and that stays deterministic. A person turns it on with the
      // bezel's button. Then the pointer on the screen is the app's FINGER — touchscreen MotionEvents,
      // every finger in one stream (a press and its ripple, a scroll and its fling, a pinch), Ctrl+wheel a
      // pinch, the wheel a mouse wheel — and the renderer's frames are drawn as they happen, one `tick` per
      // animation frame, until nothing moves; it comes back when the app has a task due (`wakeInMs`).
      // What the app's lambdas call still arrives as each island's declared events, into the region's
      // store. Once the frames go still, every island reads its readable nodes again.
      #client?: NrpClient;
      #chain: Promise<unknown> = Promise.resolve();
      #fingers = new Set<number>();
      #moved = new Map<number, { id: number; x: number; y: number }>();
      #moveT = 0;
      #looping?: Promise<void>;
      #lastTick = 0;
      #wakeIn: number | null = null;
      #wakeTimer = 0;
      #wheel: { x: number; y: number; vscroll: number; hscroll: number } | null = null;
      #pinch: { cx: number; cy: number; gap: number; timer: number } | null = null;
      #kbd?: HTMLTextAreaElement;
      #keyboardWanted = false;
      // A renderer PROCESS pushes the live frames (NRP `stream`): only the rectangle that changed, drawn
      // on a canvas over the settled frame, each acknowledged so it keeps a few in flight, no more. The
      // in-browser renderer runs in this page, so it is ticked from here instead (`#run`).
      #streaming = false;
      #streamReopenOff?: () => void;
      #canvas?: HTMLCanvasElement;
      #drawn: Promise<void> = Promise.resolve();

      #setLive(on: boolean) {
        this.#live = on;
        this.toggleAttribute('data-motu-live', on);
        if (this.#liveButton) {
          this.#liveButton.textContent = on ? '● live' : '○ live';
          this.#liveButton.setAttribute('aria-pressed', String(on));
          this.#liveButton.title = on
            ? 'Live: your pointer is the app\'s finger. Click to go back to the settled frames the checks see.'
            : 'Use the app live: touch, drag, scroll, pinch, with every frame drawn';
        }
        if (on) {
          this.#say('');
          this.#client ??= clientFor(rendererUrl());
          if (this.#client.canStream) this.#startStream();
          else this.frames();
        } else {
          if (this.#streaming) this.#stopStream();
          clearTimeout(this.#wakeTimer);
          this.#wakeIn = null;
          this.#showKeyboard(false);
          for (const refresh of this.#refresh.values()) refresh();
        }
      }

      #anySlot(): string | undefined {
        return this.#holders.keys().next().value;
      }

      /**
       * One request after the last, in order. A function is called when its turn comes, so what was
       * coalesced while it waited (moves, wheel turns) goes in it; null sends nothing.
       */
      #send(msg: Record<string, unknown> | (() => Record<string, unknown> | null)): Promise<Terminal | null> {
        this.#client ??= clientFor(rendererUrl());
        const client = this.#client;
        let answer: Promise<Terminal | null> = Promise.resolve(null);
        const turn = this.#chain.then(() => {
          let m = typeof msg === 'function' ? msg() : msg;
          if (!m) return;
          // The APP as the screen (nativeApp): a finger, a key, typing go to the app's top window, and a
          // display change answers with the app's state. No island is mounted: the requests name `app`.
          if (this.#isApp()) {
            if (m.type === 'input') m = { ...m, type: 'app' };
            else if (m.type === 'display') m = { ...m, app: true };
            // Ask, with every request, which declared composables the app has on screen.
            if (m.type === 'app' && observed.size) m = { ...m, observe: [...observed.keys()] };
          }
          const slot = this.#isApp() ? 'app' : this.#anySlot();
          if (!slot) {
            answer = Promise.resolve({ type: 'error', seq: -1, code: 2, message: 'no island is mounted on this screen' } as NrpError);
            return;
          }
          answer = client.request({ ...m, slot });
          // A renderer PROCESS takes one connection's requests in order: the next goes as soon as this one
          // is SENT, not answered — a tap's release must not wait a round trip for its press's answer. The
          // in-browser renderer is ticked from this page, one request at a time, as before.
          if (!client.canStream) return answer;
        });
        this.#chain = turn.catch(() => null);
        return turn.then(() => answer);
      }

      #toWindow(e: PointerEvent | WheelEvent) {
        const b = this.#screen!.getBoundingClientRect();
        const d = this.#density;
        return { x: Math.round((e.clientX - b.left) * d), y: Math.round((e.clientY - b.top) * d), t: Math.round(e.timeStamp) };
      }

      /**
       * The bezel's bar while the renderer works on an input the page waits for: a lifted finger or an app
       * action answers once what it started has settled — an Activity opened, laid out and at rest — which on a
       * phone is the app's own transition, and here is the sandbox's time. Shown only past 150 ms, so a quick
       * answer never flashes it, and never under automation, whose screenshots must not depend on timing.
       */
      #whileWorking<T>(p: Promise<T>): Promise<T> {
        if (automated()) return p;
        if (this.#workingCount++ === 0) {
          this.#workingTimer = setTimeout(() => { if (this.#working) this.#working.hidden = false; }, 150);
        }
        const done = () => {
          if (--this.#workingCount > 0) return;
          clearTimeout(this.#workingTimer);
          if (this.#working) this.#working.hidden = true;
        };
        p.then(done, done);
        return p;
      }

      #showHealth(h: NativeHealth) {
        const el = this.#health;
        if (!el) return;
        const was = el.dataset.state ?? 'ok';
        el.dataset.state = h.state;
        el.hidden = h.state === 'ok';
        if (h.state === 'lost') {
          el.textContent = 'Lost the connection to the renderer — reconnecting…';
          if (was !== 'lost') this.#say('Lost the connection to the renderer; reconnecting', 'error');
        } else if (h.state === 'stuck') {
          el.textContent = `The renderer has been on “${h.busy}” for ${Math.round((h.ms ?? 0) / 1000)} s without answering: it is stuck. `
            + (this.shadowRoot?.querySelector('.where') ? 'Restart it, or choose another renderer below.' : 'It needs restarting.');
          if (was !== 'stuck') this.#say(`The renderer is stuck on “${h.busy}”`, 'error');
        } else if (was !== 'ok') {
          this.#say('The renderer answers again');
        }
      }

      #finger(phase: string, at: Record<string, unknown>) {
        const sent = this.#send({ type: 'input', action: 'pointer', phase, ...at });
        return (phase === 'up' ? this.#whileWorking(sent) : sent).then((r) => {
          if (r?.type === 'error') console.error(`motu: live pointer ${phase}: ${r.message}`);
          // A finger lifted on the app answers with the app's state: what it opened, a Toast it showed.
          else if (r && this.#isApp() && (r as AppReply).stack) this.#showApp(r as AppReply);
          return r;
        });
      }

      #queueMove(id: number, at: { x: number; y: number; t: number }) {
        const waiting = this.#moved.size > 0;
        this.#moved.set(id, { id, x: at.x, y: at.y });
        this.#moveT = at.t;
        if (waiting) return;
        void this.#send(() => {
          const pointers = [...this.#moved.values()];
          this.#moved.clear();
          return pointers.length ? { type: 'input', action: 'pointer', phase: 'move', pointers, t: this.#moveT } : null;
        });
      }

      #startStream() {
        const client = this.#client!;
        this.#streaming = true;
        // A renderer that came back (restarted, reconnected) streams to no one: ask again.
        this.#streamReopenOff?.();
        this.#streamReopenOff = client.onReopen(() => {
          if (this.#live) this.#startStream();
        });
        client.onStream(
          (f) => this.#drawStream(f),
          (m) => {
            if (m.state === 'ended') {
              this.#streaming = false;
              client.onStream(null);
              this.#setLive(false);
              this.#say('Another page took the live phone after this one sat idle. Turn live on to take it back when it is free.', 'error');
              return;
            }
            if (m.state === 'app') {
              // What the app did with the phone in a live frame: shown as a tap's answer is.
              if (m.app) this.#showApp(m.app as AppReply);
              return;
            }
            if (m.keyboard != null && m.keyboard !== this.#keyboardWanted) this.#showKeyboard(m.keyboard);
            // The frames went still: every island reads its readable nodes again — WITHOUT a picture, since
            // the stream's canvas already shows these pixels; on a slow link a picture per island is seconds
            // of bytes queued ahead of the next tap's answer. Turning live off reads them with pictures.
            if (!this.#fingers.size) for (const refresh of this.#refresh.values()) refresh(false);
          },
          () => { this.#streaming = false; },
        );
        void streamCodecs().then((codecs) => {
          const asked = this.#vp9Broken ? [] : codecs;
          return this.#send({ type: 'stream', on: true, window: 4, vp9: this.#vp9Broken ? 'failed' : vp9Why, ...(asked.length ? { codecs: asked } : {}) });
        }).then((r) => {
          if (r?.type === 'settled' && (r as Settled & { stream?: boolean }).stream) return;
          if (r?.type === 'error' && /\bbusy\b/i.test(r.message)) {
            // One live phone per renderer process: someone else holds it.
            client.onStream(null);
            this.#streaming = false;
            this.#setLive(false);
            const other = [renderers().local && '"This computer"', renderers().browser && '"In this browser"'].filter(Boolean);
            this.#say(other.length
              ? `Someone else is using the live phone on the server, so this one shows settled frames (taps work, scrolling does not). Switch to ${other.join(' or ')} to use your own.`
              : 'Someone else is using the live phone on this renderer, so this one shows settled frames (taps work, scrolling does not). Turn live on again in a moment.', 'error');
            return;
          }
          // This renderer does not push: tick it from here.
          console.warn(`motu: live stream refused (${(r as NrpError | null)?.message ?? 'no answer'}), ticking instead`);
          this.#streaming = false;
          client.onStream(null);
          this.frames();
        });
      }

      /**
       * Hear the app, or no longer. The AudioContext is made here, in the click: a browser plays sound only
       * once the person asked for it. A renderer process only (an in-browser one sends no binary).
       */
      async #setSound(on: boolean): Promise<void> {
        this.#client ??= clientFor(rendererUrl());
        const client = this.#client;
        if (!on) {
          const was = this.#sound;
          this.#sound = undefined;
          client.onAudio(null);
          was?.reopenOff();
          was?.out.close();
          if (this.#soundButton) this.#soundButton.textContent = '🔈 sound';
          void this.#send({ type: 'audio', on: false });
          return;
        }
        if (!client.canStream) {
          this.#say('Sound needs a renderer process ("Server" or "This computer"): this browser\'s renderer sends none.', 'error');
          return;
        }
        const out = new SoundOut();
        void out.ctx.resume();
        client.onAudio((c) => out.play(c));
        // A renderer that came back holds nobody's sound: ask again.
        const reopenOff = client.onReopen(() => { if (this.#sound?.out === out) void this.#send({ type: 'audio', on: true }); });
        this.#sound = { out, reopenOff };
        if (this.#soundButton) this.#soundButton.textContent = '🔊 sound';
        const r = await this.#send({ type: 'audio', on: true });
        if (r?.type === 'settled' && (r as Settled & { audio?: boolean }).audio) return;
        if (this.#sound?.out === out) {
          await this.#setSound(false);
          this.#say(`This renderer cannot send the app's sound (${(r as NrpError | null)?.message ?? 'no answer'}).`, 'error');
        }
      }

      #stopStream() {
        this.#streamReopenOff?.();
        this.#streamReopenOff = undefined;
        this.#streaming = false;
        this.#client?.onStream(null);
        void this.#send({ type: 'stream', on: false });
        this.#closeDecoder();
        if (this.#canvas) this.#canvas.hidden = true;
      }

      // ---- VP9 live frames: decoded in arrival order (each depends on the one before), drawn in order.
      #decoder?: VideoDecoder;
      #decoding = new Map<number, { ok: (v: VideoFrame) => void; fail: (e: unknown) => void }>();
      /** This page could not decode VP9 after all: its next stream asks for PNG rectangles. */
      #vp9Broken = false;

      #decode(f: StreamFrame): Promise<VideoFrame> {
        if (f.key) {
          this.#closeDecoder();
          const d = new VideoDecoder({
            output: (v) => {
              const w = this.#decoding.get(v.timestamp);
              this.#decoding.delete(v.timestamp);
              if (w) w.ok(v);
              else v.close();
            },
            error: (e) => this.#vp9Failed(e),
          });
          d.configure({ codec: VP9, codedWidth: f.codedWidth ?? f.width, codedHeight: f.codedHeight ?? f.height, optimizeForLatency: true });
          this.#decoder = d;
        }
        const d = this.#decoder;
        if (!d || d.state !== 'configured') return Promise.reject(new Error('a VP9 frame with no key frame before it'));
        return new Promise((ok, fail) => {
          this.#decoding.set(f.frame, { ok, fail });
          d.decode(new EncodedVideoChunk({ type: f.key ? 'key' : 'delta', timestamp: f.frame, data: f.png }));
        });
      }

      #closeDecoder() {
        for (const w of this.#decoding.values()) w.fail(new Error('the VP9 decoder was closed'));
        this.#decoding.clear();
        if (this.#decoder && this.#decoder.state !== 'closed') this.#decoder.close();
        this.#decoder = undefined;
      }

      #vp9Failed(e: unknown) {
        console.error('motu: live VP9 frames could not be decoded; going on with PNG rectangles', e);
        this.#vp9Broken = true;
        this.#closeDecoder();
        // Asked again without VP9: the renderer starts over with a whole PNG frame.
        if (this.#live && this.#streaming) this.#startStream();
      }

      #drawStream(f: StreamFrame) {
        const client = this.#client!;
        const bitmap: Promise<ImageBitmap | VideoFrame> = f.codec === 'vp9'
          ? this.#decode(f)
          : createImageBitmap(new Blob([f.png as BlobPart], { type: 'image/png' }));
        // Decoded in parallel, drawn in order: each rectangle is relative to the one before.
        this.#drawn = this.#drawn.then(async () => {
          const bmp = await bitmap;
          const canvas = (this.#canvas ??= this.#makeCanvas());
          if (f.full || canvas.width !== f.width || canvas.height !== f.height) {
            canvas.width = f.width;
            canvas.height = f.height;
          }
          // A VP9 frame is the whole surface, padded to even sizes: the padding is cropped off.
          if (f.codec === 'vp9') canvas.getContext('2d')!.drawImage(bmp, 0, 0, f.width, f.height, 0, 0, f.width, f.height);
          else canvas.getContext('2d')!.drawImage(bmp, f.x, f.y);
          bmp.close();
          if (this.#boot) this.#endBoot();
          this.#screen!.style.width = `${f.width / this.#density}px`;
          this.#screen!.style.height = `${f.height / this.#density}px`;
          canvas.hidden = false;
          if (f.keyboard != null && f.keyboard !== this.#keyboardWanted) this.#showKeyboard(f.keyboard);
          client.ack(f.frame);
        }).catch((e) => {
          console.error('motu: live frame', e);
          client.ack(f.frame);
        });
      }

      #makeCanvas() {
        const canvas = document.createElement('canvas');
        canvas.className = 'frame';
        this.#img!.after(canvas);
        return canvas;
      }

      frames() {
        if (!this.#live || this.#streaming) return;
        clearTimeout(this.#wakeTimer);
        void this.#loop(false);
      }

      #loop(waking: boolean): Promise<void> {
        return (this.#looping ??= this.#run(waking).finally(() => {
          this.#looping = undefined;
          if (!this.#live) return;
          if (this.#wakeIn != null) {
            clearTimeout(this.#wakeTimer);
            this.#wakeTimer = window.setTimeout(() => void this.#loop(true), Math.max(16, this.#wakeIn));
          }
          if (!this.#fingers.size) for (const refresh of this.#refresh.values()) refresh();
        }));
      }

      async #run(waking: boolean) {
        let last = waking && this.#lastTick ? this.#lastTick : performance.now();
        let wake = waking;
        let still = 0;
        while (this.#live && (this.#fingers.size > 0 || still < 10)) {
          await new Promise(requestAnimationFrame);
          const now = performance.now();
          const r = await this.#send({ type: 'tick', ...(wake ? { dtMs: Math.round(now - last), wake: true } : { dtMs: Math.min(100, Math.round(now - last)) }) });
          wake = false;
          last = this.#lastTick = now;
          if (!r || r.type !== 'settled') { console.error(`motu: live tick: ${(r as NrpError | null)?.message}`); break; }
          const t = r as Settled & { animating?: boolean; wakeInMs?: number; keyboard?: boolean; app?: AppReply };
          if (t.app) this.#showApp(t.app);
          this.#wakeIn = t.wakeInMs ?? null;
          if (t.keyboard != null && t.keyboard !== this.#keyboardWanted) this.#showKeyboard(t.keyboard);
          if (t.png) this.paintFrame(t.png, t.width ?? 0, t.height ?? 0, this.#density);
          still = t.animating ? 0 : still + 1;
        }
      }

      #lift(id: number, at: Record<string, unknown>, phase: 'up' | 'cancel') {
        if (!this.#fingers.has(id)) return;
        this.#fingers.delete(id);
        if (phase === 'cancel') this.#fingers.clear();
        this.#moved.delete(id);
        void this.#finger(phase, { id, ...at });
        this.frames();
      }

      // The KEYBOARD: a hidden text input inside the screen takes the person's typing while the app wants
      // a keyboard (a text field has focus — the tick says so). Text goes to the focused field through its
      // InputConnection, as an IME's would, composition included; Backspace, Enter, Tab, arrows, Escape
      // and shortcuts go as KeyEvents. Nothing here edits text: the app's field does.
      #typed(action: 'key' | 'text', extra: Record<string, unknown>) {
        void this.#send({ type: 'input', action, ...extra }).then((r) => {
          if (r?.type === 'error') console.error(`motu: live ${action}: ${r.message}`);
        });
        this.frames();
      }

      #showKeyboard(want: boolean) {
        this.#keyboardWanted = want;
        const kbd = this.#kbd;
        if (!kbd) return;
        kbd.setAttribute('inputmode', want ? 'text' : 'none');
        const focused = this.shadowRoot?.activeElement === kbd;
        if (want && !focused) kbd.focus({ preventScroll: true });
        if (!want && focused) kbd.blur();
      }

      #keyboard(screen: HTMLDivElement) {
        const kbd = document.createElement('textarea');
        Object.assign(kbd, { autocapitalize: 'off', autocomplete: 'off', spellcheck: false });
        kbd.setAttribute('autocorrect', 'off');
        kbd.setAttribute('aria-label', 'keyboard input to the app');
        kbd.setAttribute('inputmode', 'none');
        kbd.className = 'kbd';
        screen.append(kbd);
        this.#kbd = kbd;
        screen.addEventListener('pointerup', () => { if (this.#live && this.#keyboardWanted) kbd.focus({ preventScroll: true }); });
        kbd.addEventListener('keydown', (e) => {
          if (!this.#live || e.isComposing || e.keyCode === 229) return; // the input method has it
          const shortcut = (e.ctrlKey || e.metaKey || e.altKey) && /^(Key[A-Z]|Digit\d)$/.test(e.code);
          if (!KEYS.has(e.code) && !shortcut) return; // text: it arrives as input
          e.preventDefault();
          this.#typed('key', { key: e.code, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey });
        });
        kbd.addEventListener('beforeinput', (e) => {
          if (!this.#live || e.isComposing || e.inputType === 'insertCompositionText') return;
          e.preventDefault();
          if (e.inputType === 'deleteContentBackward') this.#typed('key', { key: 'Backspace' });
          else if (e.inputType === 'deleteContentForward') this.#typed('key', { key: 'Delete' });
          else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') this.#typed('key', { key: 'Enter' });
          else {
            const text = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
            if (text) this.#typed('text', { text });
          }
        });
        kbd.addEventListener('compositionupdate', (e) => { if (this.#live) this.#typed('text', { text: e.data, composing: true }); });
        kbd.addEventListener('compositionend', (e) => { if (this.#live) this.#typed('text', { text: e.data }); kbd.value = ''; });
      }

      #wire(screen: HTMLDivElement) {
        this.#keyboard(screen);
        screen.addEventListener('pointerdown', (e) => {
          if (!this.#live) return;
          if (e.pointerType === 'mouse' ? e.button !== 0 || this.#fingers.size > 0 : this.#fingers.has(e.pointerId)) return;
          e.preventDefault();
          screen.setPointerCapture(e.pointerId);
          this.#fingers.add(e.pointerId);
          void this.#finger('down', { id: e.pointerId, ...this.#toWindow(e) });
          this.frames();
        });
        screen.addEventListener('pointermove', (e) => {
          if (this.#live && this.#fingers.has(e.pointerId)) this.#queueMove(e.pointerId, this.#toWindow(e));
        });
        screen.addEventListener('pointerup', (e) => this.#lift(e.pointerId, this.#toWindow(e), 'up'));
        screen.addEventListener('pointercancel', (e) => this.#lift(e.pointerId, this.#toWindow(e), 'cancel'));
        screen.addEventListener('wheel', (e) => {
          if (!this.#live) return;
          e.preventDefault(); // the app scrolls or zooms, not the page
          const at = this.#toWindow(e);
          if (e.ctrlKey) return this.#pinchWheel(e, at);
          if (this.#fingers.size) return;
          const per = e.deltaMode === 1 ? 3 : e.deltaMode === 2 ? 1 : 100;
          const queued = this.#wheel;
          this.#wheel = { x: at.x, y: at.y, vscroll: (queued?.vscroll ?? 0) - e.deltaY / per, hscroll: (queued?.hscroll ?? 0) + e.deltaX / per };
          if (queued) return;
          void this.#send(() => {
            const w = this.#wheel;
            this.#wheel = null;
            return w ? { type: 'input', action: 'pointer', phase: 'scroll', ...w } : null;
          }).then(() => this.frames());
        }, { passive: false });
      }

      #pinchWheel(e: WheelEvent, at: { x: number; y: number; t: number }) {
        const d = this.#density;
        const ends = (p: { cx: number; cy: number; gap: number }) => [
          { id: -1, x: Math.round(p.cx - p.gap / 2), y: p.cy },
          { id: -2, x: Math.round(p.cx + p.gap / 2), y: p.cy },
        ];
        if (!this.#pinch) {
          if (this.#fingers.size) return;
          this.#pinch = { cx: at.x, cy: at.y, gap: 160 * d, timer: 0 };
          for (const p of ends(this.#pinch)) {
            this.#fingers.add(p.id);
            void this.#finger('down', { ...p, t: at.t });
          }
          this.frames();
        }
        const p = this.#pinch;
        p.gap = Math.min(this.#screen!.clientWidth * d, Math.max(24 * d, p.gap * Math.exp(-e.deltaY / 100)));
        for (const q of ends(p)) this.#queueMove(q.id, { x: q.x, y: q.y, t: at.t });
        clearTimeout(p.timer);
        p.timer = window.setTimeout(() => {
          const t = Math.round(performance.now());
          this.#pinch = null;
          for (const q of ends(p)) this.#lift(q.id, { x: q.x, y: q.y, t }, 'up');
        }, 250);
      }

      place(places: Record<string, [number, number, number, number]>, density: number) {
        for (const [slot, at] of Object.entries(places)) {
          const holder = this.#holders.get(slot);
          if (!holder) continue;
          const [l, t, w, h] = at.map((v) => v / density);
          Object.assign(holder.style, { position: 'absolute', left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${h}px` });
        }
      }

      connectedCallback() {
        if (this.shadowRoot) {
          if (this.#boot && !this.#bootTimer) this.#bootTimer = setInterval(() => this.#showBoot(clientFor(rendererUrl()).boot), 500);
          return;
        }
        const root = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = `
:host { display: inline-block; line-height: 0; }
.device { display: inline-block; width: min-content; margin: 16px; padding: 14px; border-radius: 36px; background: #1f2328;
  box-shadow: 0 1px 2px rgba(0,0,0,.25), 0 8px 24px rgba(0,0,0,.18); }
.screen { position: relative; overflow: hidden; border-radius: 22px; background: #000;
  width: 360px; height: 640px; }
.frame { position: absolute; inset: 0; width: 100%; height: 100%; user-select: none; }
:host([data-motu-pending]) .frame { opacity: .9; }
:host([data-motu-redrawing]) img.frame { opacity: .45; filter: grayscale(.4); transition: opacity .2s; }
.bar { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; align-items: center; margin-top: 8px; line-height: 1.6; }
.live, .rotate, .size, .where { font: 12px/1.6 system-ui, sans-serif; color: #e6e8eb; background: transparent;
  border: 1px solid #4b5563; border-radius: 999px; padding: 0 10px; cursor: pointer; }
.size, .where { padding: 0 6px; }
.size option, .where option { color: #111; }
.said { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.stage { display: flex; flex-wrap: wrap; align-items: flex-start; line-height: normal; }
.events { box-sizing: border-box; width: 260px; max-height: 760px; margin: 16px 16px 16px 0; padding: 12px; border-radius: 14px;
  background: #161b22; color: #e6e8eb; font: 12px/1.45 system-ui, sans-serif; display: flex; flex-direction: column; gap: 8px; overflow: hidden; }
.events-head { display: flex; justify-content: space-between; align-items: center; font-weight: 600; font-size: 13px; }
.events-clear { font: 11px system-ui, sans-serif; color: #9aa4b2; background: none; border: 0; cursor: pointer; padding: 0; }
.events-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; display: grid; gap: 6px; }
.events-list:empty { display: none; }
.events-empty { margin: 0; color: #8b949e; }
.events-list li { display: grid; gap: 2px; padding: 6px 8px; border-radius: 8px; background: #0d1117; border-left: 3px solid #4b5563; }
.events-list li[data-kind="toast"] { border-left-color: #22c55e; }
.events-list li[data-kind="share"] { border-left-color: #60a5fa; }
.events-list li[data-kind="error"] { border-left-color: #f87171; }
.events-action { justify-self: start; margin-top: 2px; font: 12px/1.6 system-ui, sans-serif; color: #0d1117; background: #58a6ff;
  border: 0; border-radius: 999px; padding: 0 10px; cursor: pointer; }
.events-list time { color: #8b949e; font-size: 11px; font-variant-numeric: tabular-nums; }
.toast { position: absolute; left: 50%; bottom: 56px; transform: translateX(-50%); z-index: 3; max-width: 80%;
  padding: 8px 14px; border-radius: 18px; background: rgba(50,50,50,.92); color: #fff; font: 14px/1.4 system-ui, sans-serif;
  text-align: center; pointer-events: none; animation: toast-in .2s ease-out; }
@keyframes toast-in { from { opacity: 0; transform: translate(-50%, 8px); } }
.immersive-in, .immersive-out, .sheet-toggle { font: 12px/1.6 system-ui, sans-serif; color: #e6e8eb; background: transparent;
  border: 1px solid #4b5563; border-radius: 999px; padding: 0 10px; cursor: pointer; }
.immersive-out, .sheet-toggle { display: none; }
.sheet-toggle .count:not(:empty) { margin-left: 4px; padding: 0 5px; border-radius: 999px; background: #22c55e; color: #0d1117; font-weight: 600; }
@media (min-width: 901px) { .immersive-in { display: none; } }
:host([data-motu-immersive]) .device { position: fixed; inset: 0; z-index: 2147483646; margin: 0; padding: 0; border-radius: 0;
  width: auto; display: flex; flex-direction: column; background: #000; box-shadow: none; }
:host([data-motu-immersive]) .bar { order: -1; margin: 0; padding: 6px 8px; flex-wrap: nowrap; overflow-x: auto; justify-content: flex-start;
  background: #1f2328; min-height: 32px; }
:host([data-motu-immersive]) .screen { border-radius: 0; margin: 0 auto; }
:host([data-motu-immersive]) :is(.rotate, .size, .immersive-in, .credit) { display: none; }
:host([data-motu-immersive]) :is(.immersive-out, .sheet-toggle) { display: inline-block; flex: none; }
:host([data-motu-immersive]) .immersive-out { margin-left: auto; }
:host([data-motu-immersive]) .events { position: fixed; left: 0; right: 0; bottom: 0; z-index: 2147483647; width: auto; max-height: 55vh;
  margin: 0; border-radius: 16px 16px 0 0; transform: translateY(100%); transition: transform .2s ease-out; }
:host([data-motu-immersive][data-motu-sheet]) .events { transform: none; box-shadow: 0 -8px 24px rgba(0,0,0,.4); }
.device { position: relative; }
.working { position: absolute; left: 40px; right: 40px; top: 5px; height: 3px; border-radius: 2px; overflow: hidden;
  background: rgba(88,166,255,.18); pointer-events: none; }
.working[hidden] { display: none; }
.working::before { content: ''; position: absolute; top: 0; bottom: 0; width: 35%; border-radius: 2px; background: #58a6ff;
  animation: working-slide 1.1s ease-in-out infinite; }
@keyframes working-slide { from { left: -35%; } to { left: 100%; } }
@media (prefers-reduced-motion: reduce) { .working::before { animation: none; left: 0; width: 100%; opacity: .6; } }
:host([data-motu-immersive]) .working { left: 0; right: 0; top: 41px; border-radius: 0; z-index: 1; }
.health { position: absolute; left: 12px; right: 12px; top: 12px; z-index: 4; padding: 10px 12px; border-radius: 12px;
  background: rgba(22,27,34,.94); color: #e6e8eb; font: 13px/1.45 system-ui, sans-serif; border-left: 3px solid #f59e0b;
  box-shadow: 0 4px 16px rgba(0,0,0,.35); }
.health[hidden] { display: none; }
.health[data-state="stuck"] { border-left-color: #f87171; }
.credit { margin-top: 6px; font: 11px/1.4 system-ui, sans-serif; text-align: center; color: #9aa4b2; }
.credit:empty { display: none; }
.credit a { color: inherit; }
.live[aria-pressed="true"] { color: #fff; border-color: #22c55e; }
:host([data-motu-live]) .screen { touch-action: none; user-select: none; -webkit-user-select: none; }
.kbd { position: absolute; left: 0; top: 0; width: 1px; height: 1px; opacity: 0; border: 0; padding: 0; resize: none; pointer-events: none; }
.boot { position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; justify-content: center;
  gap: 14px; padding: 28px 26px; background: #0d1117; color: #e6e8eb; font: 13px/1.45 system-ui, sans-serif; }
.boot-title { font-size: 15px; font-weight: 600; }
.boot[data-state="drawing"] :is(.boot-steps, .boot-bar, .boot-net, .boot-foot) { display: none; }
.boot-steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 5px; }
.boot-steps li { display: grid; grid-template-columns: 16px 1fr auto; gap: 8px; align-items: baseline; color: #57606a; }
.boot-steps li.done { color: #8b949e; }
.boot-steps li.done .mark { color: #22c55e; }
.boot-steps li.skipped { display: none; }
.boot-steps li.now { color: #fff; }
.boot-steps li.now .mark::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%;
  background: #22c55e; animation: boot-pulse 1.2s ease-in-out infinite; }
.boot-steps li.failed { color: #f87171; }
.boot-steps .time { font-variant-numeric: tabular-nums; font-size: 12px; }
.boot-bar { height: 3px; border-radius: 2px; background: #21262d; overflow: hidden; }
.boot-fill { height: 100%; width: 0; background: #22c55e; transition: width .4s linear; }
.boot[data-state="failed"] .boot-fill { background: #f87171; }
.boot-foot { display: flex; justify-content: space-between; gap: 12px; color: #8b949e; font-size: 12px; }
.boot-total { font-variant-numeric: tabular-nums; white-space: nowrap; }
.boot-net { margin-top: -8px; color: #8b949e; font-size: 12px; font-variant-numeric: tabular-nums; min-height: 1.45em; display: grid; gap: 3px; }
.boot-meter { display: grid; grid-template-columns: 5.5em 1fr auto; gap: 8px; align-items: center; }
.boot-meter-bar { height: 4px; border-radius: 2px; background: #21262d; overflow: hidden; }
.boot-meter-bar > span { display: block; height: 100%; background: #58a6ff; transition: width .4s; }
.boot-why { color: #c9d1d9; margin-top: 2px; }
.boot-now { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
@keyframes boot-pulse { 50% { opacity: .25; } }
@media (prefers-reduced-motion: reduce) { .boot-steps li.now .mark::before { animation: none; } .boot-fill { transition: none; } }` + DEVICE_CSS;
        const device = document.createElement('div');
        device.className = 'device';
        device.setAttribute('part', 'device');
        const screen = document.createElement('div');
        screen.className = 'screen';
        screen.setAttribute('part', 'screen');
        const img = document.createElement('img');
        img.className = 'frame';
        img.alt = '';
        img.draggable = false;
        screen.append(img, document.createElement('slot'));
        const boot = document.createElement('div');
        boot.className = 'boot';
        boot.setAttribute('part', 'boot');
        boot.innerHTML = '<div class="boot-title"></div><ol class="boot-steps"></ol><div class="boot-bar"><div class="boot-fill"></div></div><div class="boot-net"></div>'
          + '<div class="boot-foot"><span class="boot-note"></span><span class="boot-total"></span></div><div class="boot-now" role="status" aria-live="polite"></div>';
        screen.append(boot);
        this.#boot = boot;
        this.#bezel = device;
        if (this.#isApp()) {
          // What the system shows over the app: drawn here, over the frames, never in them.
          const system = document.createElement('div');
          system.className = 'system';
          system.setAttribute('part', 'system');
          system.hidden = true;
          screen.append(system);
          this.#system = new SystemUi(system,
            (m) => void this.#whileWorking(this.#appRequest({ action: 'answer', ...m })).then(() => this.frames()),
            () => void this.#whileWorking(this.#appRequest({ action: 'back' })).then(() => this.frames()));
        }
        // Shown again (a remount for another state): the last frame until this state's own is drawn.
        const before = lastFrames.get(this.getAttribute('target') ?? '');
        if (before) queueMicrotask(() => {
          if (!this.#boot) return; // its own frame came first
          this.#paint(before);
          this.toggleAttribute('data-motu-redrawing', true);
        });
        const live = document.createElement('button');
        live.type = 'button';
        live.className = 'live';
        live.setAttribute('part', 'live');
        live.addEventListener('click', () => {
          this.#liveChosen = true;
          this.#setLive(!this.#live);
        });
        this.#liveButton = live;
        const rotate = document.createElement('button');
        rotate.type = 'button';
        rotate.className = 'rotate';
        rotate.setAttribute('part', 'rotate');
        rotate.setAttribute('aria-label', 'Rotate the device');
        rotate.textContent = '⟳';
        rotate.addEventListener('click', () => void this.rotate());
        this.#rotateButton = rotate;
        const size = document.createElement('select');
        size.className = 'size';
        size.setAttribute('part', 'size');
        size.setAttribute('aria-label', 'Display size');
        for (const [label, w, h] of DISPLAY_PRESETS) size.append(new Option(`${label} · ${w}×${h}`, `${w}x${h}`));
        size.append(Object.assign(new Option('', 'other'), { hidden: true, disabled: true }));
        size.addEventListener('change', () => {
          const [w, h] = size.value.split('x').map(Number);
          const land = (this.#displayNow?.width ?? 0) > (this.#displayNow?.height ?? 1);
          void this.display(land ? { width: h, height: w } : { width: w, height: h });
        });
        this.#sizeSelect = size;
        const bar = document.createElement('div');
        bar.className = 'bar';
        if (this.#isApp()) {
          // The app's own Back (the system's: the top Activity finishes, its result goes back), and a fresh
          // start in the running renderer — the app's data cleared, no new boot.
          const back = document.createElement('button');
          back.type = 'button';
          back.className = 'live';
          back.textContent = '◁ Back';
          back.title = 'The system Back: the app decides what it does';
          back.addEventListener('click', () => void this.#appRequest({ action: 'back' }).then(() => this.frames()));
          const again = document.createElement('button');
          again.type = 'button';
          again.className = 'live';
          again.textContent = '↺ Relaunch';
          again.title = 'Start the app again as on a fresh install: its stored data cleared';
          again.addEventListener('click', () => void this.#launchApp());
          bar.append(back, again);
        }
        const sound = document.createElement('button');
        sound.type = 'button';
        sound.className = 'live';
        sound.setAttribute('part', 'sound');
        sound.textContent = '🔈 sound';
        sound.title = "Hear the app: what it plays, through any of its AudioTracks (OpenSL ES and AAudio's included)";
        sound.addEventListener('click', () => void this.#setSound(!this.#sound));
        this.#soundButton = sound;
        bar.append(live, sound, rotate, size);
        // Where Android runs, when the lagoon offers a choice: a renderer process (fast, one person at a
        // time), one on this computer (`motu renderer`: fast, yours), or this browser (anyone, a long first
        // start). Kept per browser; taking it reloads the page.
        const offered = renderers();
        const choices = ([['server', 'Server'], ['local', 'This computer'], ['browser', 'In this browser']] as const)
          .filter(([k]) => offered[k]);
        if (choices.length > 1) {
          const where = document.createElement('select');
          where.className = 'where';
          where.setAttribute('part', 'renderer');
          where.setAttribute('aria-label', 'Where Android runs');
          for (const [k, label] of choices) where.append(new Option(label, k));
          where.value = renderer();
          where.title = 'Server: Android runs on a machine and the frames are streamed. This computer: a renderer you start in the project ('
            + LOCAL_RENDERER_COMMAND + '). In this browser: Android runs here (the first start downloads it).';
          where.addEventListener('change', () => chooseRenderer(where.value as RendererKind));
          bar.append(where);
        }
        // Immersive: in (⛶, on a smaller screen) and out (✕), and what happened, as a bottom sheet.
        const enter = document.createElement('button');
        enter.type = 'button';
        enter.className = 'immersive-in';
        enter.textContent = '⛶';
        enter.setAttribute('aria-label', 'Fill the screen with the phone');
        enter.title = 'Fill the screen with the phone';
        enter.addEventListener('click', () => this.setImmersive(true));
        const sheet = document.createElement('button');
        sheet.type = 'button';
        sheet.className = 'sheet-toggle';
        sheet.setAttribute('aria-label', 'What happened');
        sheet.title = 'What happened: toasts, shares, errors';
        const count = document.createElement('span');
        count.className = 'count';
        sheet.append('☰', count);
        sheet.addEventListener('click', () => this.toggleAttribute('data-motu-sheet'));
        this.#eventsCount = count;
        const out = document.createElement('button');
        out.type = 'button';
        out.className = 'immersive-out';
        out.textContent = '✕';
        out.setAttribute('aria-label', 'Leave full screen');
        out.title = 'Leave full screen';
        out.addEventListener('click', () => this.setImmersive(false));
        bar.append(enter, sheet, out);
        const said = document.createElement('div');
        said.className = 'said';
        said.setAttribute('role', 'status');
        said.setAttribute('aria-live', 'polite');
        this.#said = said;
        // Drawn by the page, in the bezel, outside the screen: the frames stay exactly what the app draws.
        const working = document.createElement('div');
        working.className = 'working';
        working.setAttribute('part', 'working');
        working.setAttribute('role', 'progressbar');
        working.setAttribute('aria-label', 'The renderer is working on your input');
        working.hidden = true;
        this.#working = working;
        device.append(working, screen, bar, said);
        const events = document.createElement('aside');
        events.className = 'events';
        events.setAttribute('part', 'events');
        events.setAttribute('aria-label', 'What happened');
        events.innerHTML = '<div class="events-head"><span class="events-tabs"><button type="button" class="events-tab" role="tab" aria-selected="true">What happened</button></span><button type="button" class="events-clear">Clear</button></div>'
          + '<div class="events-pane"><p class="events-empty">Nothing yet. Toasts, shares the app hands to the system, and errors appear here.</p><ol class="events-list"></ol></div>';
        events.querySelector('.events-clear')!.addEventListener('click', () => { this.#events = []; this.#renderEvents(); });
        if (this.#isApp()) {
          // The PHONE: the knobs a person turns (permissions, location, motion, network, battery, clipboard,
          // other apps) and, beside each, what the app does with it.
          const panel = new DevicePanel(
            (knobs) => void this.#whileWorking(this.#appRequest({ action: 'device', set: knobs })).then(() => this.frames()),
            (key) => void this.#whileWorking(this.#appRequest({ action: 'device', notification: key })).then(() => this.frames()),
          );
          this.#devicePanel = panel;
          const tabs = events.querySelector('.events-tabs')!;
          const happened = tabs.querySelector('.events-tab') as HTMLButtonElement;
          const phone = document.createElement('button');
          phone.type = 'button';
          phone.className = 'events-tab';
          phone.setAttribute('role', 'tab');
          phone.setAttribute('aria-selected', 'false');
          phone.textContent = 'Phone';
          phone.title = 'The phone around the app: permissions, location, sensors, network, battery, clipboard, notifications, other apps';
          tabs.append(phone);
          const pane = document.createElement('div');
          pane.className = 'events-pane';
          pane.setAttribute('part', 'phone');
          pane.hidden = true;
          pane.append(panel.el);
          events.append(pane);
          const list = events.querySelector('.events-pane') as HTMLElement;
          const clear = events.querySelector('.events-clear') as HTMLElement;
          const pick = (onPhone: boolean) => {
            happened.setAttribute('aria-selected', String(!onPhone));
            phone.setAttribute('aria-selected', String(onPhone));
            list.hidden = onPhone;
            pane.hidden = !onPhone;
            clear.hidden = onPhone;
          };
          happened.addEventListener('click', () => pick(false));
          phone.addEventListener('click', () => pick(true));
        }
        this.#eventsList = events.querySelector('.events-list') as HTMLOListElement;
        this.#renderEvents();
        clientFor(rendererUrl()).onDisplay((d) => this.#showDisplay(d));
        const client = clientFor(rendererUrl());
        this.#bootOff = client.onBoot((b) => this.#showBoot(b));
        // The connection's health, over the screen: drawn by the page, never part of the frames.
        const health = document.createElement('div');
        health.className = 'health';
        health.setAttribute('part', 'health');
        health.setAttribute('role', 'status');
        health.hidden = true;
        screen.append(health);
        this.#health = health;
        this.#healthOff = client.onHealth((h) => this.#showHealth(h));
        // The runtime's credit, for as long as the device is shown (the boot's listener ends with the boot).
        const credit = document.createElement('div');
        credit.className = 'credit';
        credit.setAttribute('part', 'credit');
        device.append(credit);
        client.onBoot((b) => {
          if (!b.credit || credit.dataset.text === b.credit.text) return;
          credit.dataset.text = b.credit.text;
          if (b.credit.href) {
            const a = document.createElement('a');
            a.href = b.credit.href;
            a.target = '_blank';
            a.rel = 'noopener';
            a.textContent = b.credit.text;
            credit.replaceChildren(a);
          } else credit.replaceChildren(b.credit.text);
        });
        this.#bootTimer = setInterval(() => this.#showBoot(client.boot), 500);
        const stage = document.createElement('div');
        stage.className = 'stage';
        stage.append(device, events);
        root.append(style, stage);
        this.#img = img;
        this.#screen = screen;
        this.dataset.motuNativeScreen = this.getAttribute('target') ?? '';
        this.#wire(screen);
        this.#setLive(false);
        if (!automated() && window.matchMedia?.(SMALL_SCREEN).matches && !document.querySelector('[data-motu-immersive]')) this.setImmersive(true);
        this.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.#immersive) this.setImmersive(false); });
        if (this.#isApp()) {
          ensureStyle();
          // Read again once live frames go still (its nodes), and after a display change (its picture too).
          this.#refresh.set('app', (pictured = true) => void this.#appRequest({ action: 'state' }, pictured));
          void this.#launchApp();
        }
      }

      // ---- THE APP (nativeApp). The screen is the app's top window: its picture, and its readable nodes
      // over it in this element's own light DOM, where a flow's `click`, `expectRender` and a screen reader
      // find them, as an island's. A node answers a click when the screen is not live (a settled tap on
      // the node, as a flow's) and the keyboard always; live, the pointer is the finger.
      #isApp() {
        return this.hasAttribute('app');
      }
      #appLayer?: HTMLDivElement;
      #bezel?: HTMLElement;
      #system?: SystemUi;
      #devicePanel?: DevicePanel;

      #launchApp() {
        this.#say('');
        const activity = this.getAttribute('app') || undefined;
        return this.#appRequest({ action: 'launch', fresh: true, ...(activity ? { activity } : {}) }).then(() => this.frames());
      }

      async #appRequest(msg: Record<string, unknown>, pictured = true): Promise<AppReply | null> {
        this.setAttribute('data-motu-pending', '');
        try {
          const sent = this.#send({ type: 'app', ...msg, ...(pictured ? { picture: true } : {}) });
          const r = (await (msg.action === 'state' ? sent : this.#whileWorking(sent))) as AppReply | NrpError | null;
          if (r) this.#showApp(r);
          return r?.type === 'settled' ? r : null;
        } finally {
          this.removeAttribute('data-motu-pending');
        }
      }

      #showApp(r: AppReply | NrpError) {
        if (r.type === 'error') {
          console.error(`motu: the app: ${r.message}`);
          this.#say(`The app: ${r.message}`, 'error');
          return;
        }
        if (r.composed) {
          const detail: AppComposed = {
            activity: r.activity ?? null,
            composed: r.composed.map((c) => ({ target: c.target, tag: observed.get(c.target) ?? null, args: c.args ?? {} })),
          };
          this.dispatchEvent(new CustomEvent(APP_COMPOSED_EVENT, { detail, bubbles: true, composed: true }));
        }
        const density = r.density ?? this.#density;
        if (r.png) this.paintFrame(r.png, r.width ?? 0, r.height ?? 0, density);
        this.#density = density;
        this.#screen?.setAttribute('aria-label', r.title || r.activity || 'the app');
        if (r.semantics) {
          let layer = this.#appLayer;
          if (!layer) {
            const holder = document.createElement('div');
            holder.className = 'motu-native';
            holder.dataset.motuNative = this.getAttribute('platform') ?? 'android';
            holder.dataset.motuNativeState = 'settled';
            holder.dataset.motuApp = '';
            holder.style.cssText = 'position:absolute;left:0;top:0';
            layer = this.#appLayer = document.createElement('div');
            layer.className = 'motu-native__nodes';
            holder.append(layer);
            this.append(holder);
          }
          const [w, h] = r.semantics.size ?? [0, 0];
          Object.assign(layer.parentElement!.style, { width: `${w / density}px`, height: `${h / density}px` });
          layer.replaceChildren(...r.semantics.nodes.map((n) => this.#appNode(n, density)));
        }
        if (r.device) this.#devicePanel?.update(r.device);
        if (this.#screen) systemBars(this.#screen, r.bars ?? null, r.device ?? this.#devicePanel?.state ?? null, density);
        if (this.#system) {
          this.#system.show(r.pending ?? null, r.outside ?? null, r.device?.app ?? this.#devicePanel?.state.app ?? '');
          // Under the system's UI the app's own nodes are out of reach, as they are for a finger.
          if (this.#appLayer?.parentElement) (this.#appLayer.parentElement as HTMLElement).inert = this.#system.covering;
        }
        for (const e of r.happened ?? []) {
          if (e.kind === 'device' && 'service' in e) {
            const d = e as Extract<AppHappened, { kind: 'device' }>;
            this.#say(d.text, d.level === 'error' ? 'error' : d.level === 'warn' ? 'warn' : d.service === 'share' ? 'share' : 'device');
            if (d.service === 'vibration' && d.steps && this.#bezel) vibrate(this.#bezel, d.steps);
            if (d.service === 'notification' && d.posted && this.#screen) {
              const n = d as unknown as DeviceNotification;
              headsUp(this.#screen, n, r.device?.app ?? '', (key) => void this.#appRequest({ action: 'device', notification: key }).then(() => this.frames()));
            }
            if (d.service === 'clipboard' && 'sensitive' in d && this.#screen) copied(this.#screen, (d as { text?: string | null }).text ?? null);
            continue;
          }
          if (e.kind === 'toast' && 'text' in e) {
            this.#toast(e.text);
            this.#say(`Toast: ${e.text}`, 'toast');
          }
          else if (e.kind === 'intent' && 'action' in e) {
            // What a person would see: the app's own title for a chooser (its share sheet), then what it
            // hands over. An Intent with no title is named by its action, which is all the app gave it.
            const what = 'extras' in e && e.extras ? Object.values(e.extras).join(' ') : '';
            const title = 'title' in e && typeof e.title === 'string' && e.title ? e.title : null;
            this.#say(title
              ? `${title}${what ? `: “${what}”` : ''} — the system's share sheet, outside the app`
              : `Left the app: ${e.action ?? 'an Intent'}${what ? ` — ${what}` : ''}`, 'share');
          }
        }
      }

      #appNode(n: SemanticsNode, density: number) {
        const el = document.createElement(n.clickable ? 'button' : 'span');
        el.className = 'motu-native__node';
        el.textContent = n.text;
        el.dataset.motuNode = String(n.id);
        if (n.role) el.dataset.motuRole = n.role;
        if (n.selected != null) el.setAttribute('aria-selected', String(n.selected));
        if (n.checked != null) el.setAttribute('aria-checked', n.checked === 'indeterminate' ? 'mixed' : String(n.checked === 'on'));
        const [l, t, w, h] = n.bounds.map((v) => v / density);
        Object.assign(el.style, { left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${h}px` });
        if (n.clickable) {
          (el as HTMLButtonElement).type = 'button';
          if (n.disabled) (el as HTMLButtonElement).disabled = true;
          el.addEventListener('click', (ev) => {
            ev.preventDefault();
            if (this.#live && (ev as MouseEvent).detail > 0) return; // live: the finger already pressed it
            void this.#appRequest({ action: 'tap', node: n.id }).then(() => this.frames());
          });
        }
        return el;
      }

      paintFrame(png: string, width: number, height: number, density: number) {
        if (!this.#img || !this.#screen) this.connectedCallback();
        lastFrames.set(this.getAttribute('target') ?? '', { png, width, height, density });
        this.removeAttribute('data-motu-redrawing');
        this.#paint({ png, width, height, density });
      }

      #paint({ png, width, height, density }: { png: string; width: number; height: number; density: number }) {
        this.#density = density;
        if (this.#boot) this.#endBoot();
        this.#screen!.style.width = `${width / density}px`;
        this.#screen!.style.height = `${height / density}px`;
        this.#img!.src = `data:image/png;base64,${png}`;
        // A settled frame is the whole screen; the live canvas keeps what was pushed, for the next push.
        if (this.#canvas) this.#canvas.hidden = true;
      }
    },
  );
}

let pageSlots = 0;
const PAGE = Math.random().toString(36).slice(2, 8);

/**
 * The values the renderer seeds from: declared inputs only, functions left out. An input the region
 * holds no value for (undefined or null) takes the default declared for it here (motu's, for a parameter with none of its
 * own); a plain-name input is left out, so the composable's own default applies.
 */
function seedOf(spec: NativeElementSpec<NativeContract>, props: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const input of spec.contract.input ?? []) {
    const name = inputName(input);
    // `null` is "no value" too: the region cleared the key, so the declared default applies again.
    const v = props[name] != null ? props[name] : typeof input === 'string' ? undefined : input.default;
    if (v !== undefined && typeof v !== 'function') out[name] = v;
  }
  return out;
}

/**
 * A renderer slot whose island went away, HELD for a moment for the island that replaces it. A lagoon
 * remounts a region to show another state (another flow, a what-if, "As seeded"): every island goes and
 * the same ones come straight back, in the same places. Unmounting each slot and mounting it again
 * tore the screen's root composable down and composed it again, a settle per request — seconds per
 * switch, and on a phone running the renderer in its browser, fifteen. Held, the island that comes
 * back MOUNTS AGAIN UNDER THE SAME SLOT: the renderer gives it a new generation (its remembered state
 * starts again from the seed, as a new mount's does) inside the arrangement that is still composed.
 * Nobody coming back: the unmount goes after [PARK_MS].
 */
const PARK_MS = 2000;
const parked = new Map<string, { slot: string; timer: ReturnType<typeof setTimeout> }>();
/** How many islands on this page hold each place (a key of [parked]) right now. */
const holding = new Map<string, number>();

function mountNative(
  spec: NativeElementSpec<NativeContract>,
  container: HTMLElement,
  initial: Record<string, unknown>,
): IslandInstance {
  ensureStyle();
  const client = clientFor(rendererUrl());
  let props = initial;

  // Inside a SCREEN (an element root, `nativeRoot`): this island fills one place of the app's own root
  // composable. It mounts INTO that place, the screen element draws the whole frame, and this island
  // keeps only its readable layer — positioned where its slot sits.
  const holder = container.closest(`[${ROOT_SLOT_ATTRIBUTE}]`) as HTMLElement | null;
  const screenEl = holder?.parentElement?.closest(SCREEN_TAG) as NativeScreenElement | null;
  const place = screenEl && holder ? { root: screenEl.getAttribute('target') ?? '', param: holder.getAttribute(ROOT_SLOT_ATTRIBUTE) ?? '' } : null;

  // The slot: the one held for this island's place when it was just here (see [parked]), else a new one.
  const placeKey = `${client.url}|${spec.tag}|${spec.target}|${place ? `${place.root}/${place.param}` : ''}`;
  const held = parked.get(placeKey);
  if (held) {
    clearTimeout(held.timer);
    parked.delete(placeKey);
  }
  const slot = held?.slot ?? `${spec.tag}#${PAGE}.${++pageSlots}`;
  holding.set(placeKey, (holding.get(placeKey) ?? 0) + 1);

  // Live (the screen's toggle): once its frames go still, read this island again — a settled reply,
  // its frame and its readable nodes — so what a reader finds is what is on screen.
  screenEl?.register(slot, holder, (pictured = true) => {
    const ask = () => client.request({ type: 'keys', slot, values: {}, ...(pictured ? {} : { frame: 'none' }) });
    // A stream's re-read takes no turn: one socket answers in order, and the key change a tap causes must
    // not wait a whole round trip behind it (on a phone's link, most of a second).
    if (!pictured && sent && client.canStream) {
      void ask().then((r) => { if (!disposed) paint(r); });
      return;
    }
    work.push(ask);
    void pump();
  });

  const frame = document.createElement('div');
  frame.className = 'motu-native';
  frame.dataset.motuNative = spec.platform;
  frame.dataset.motuNativeTarget = spec.target;
  container.replaceChildren(frame);

  // Not on a screen: until this island's first answer, its frame says how far the renderer has come — on
  // a screen, the screen shows it. Once the renderer answers, there is nothing to say.
  let bootOff: (() => void) | undefined;
  if (!screenEl) {
    const line = document.createElement('div');
    line.className = 'motu-native__boot';
    line.setAttribute('role', 'status');
    const show = (b: NativeBoot) => {
      if (frame.dataset.motuNativeState) return;
      const step = b.steps[b.current];
      const n = b.steps.filter((st) => !st.skipped);
      line.textContent = b.failed
        ? `The renderer could not start: ${b.failed}`
        : `${b.inBrowser ? 'Starting Android in this browser' : 'Waiting for the native renderer'} — ${step.label} (${n.indexOf(step) + 1} of ${n.length})`;
      if (!line.isConnected) frame.replaceChildren(line);
    };
    bootOff = client.onBoot((b) => (b.ready ? (bootOff?.(), (bootOff = undefined), line.remove()) : show(b)));
    if (client.boot.ready) bootOff();
  }

  // Outputs: the island's own lambda ran in the renderer; report it as the declared CustomEvent by
  // calling the handler defineIsland built for that output (it dispatches the event).
  client.onEvents(slot, (e) => {
    const handler = props[e.name];
    if (typeof handler !== 'function') {
      console.error(`motu: <${spec.tag}> called ${e.name}, which its contract does not declare as an output`);
      return;
    }
    (handler as (d: unknown) => void)(e.detail.length === 0 ? undefined : e.detail.length === 1 ? e.detail[0] : e.detail);
    const detail: NativeOutputDetail = {
      tag: spec.tag,
      output: e.name,
      event: spec.contract.output?.[e.name] ?? e.name,
      ...(screenEl ? { note: (n: NativeNote) => screenEl.note(n) } : {}),
    };
    (holder ?? container).dispatchEvent(new CustomEvent(NATIVE_OUTPUT_EVENT, { detail, bubbles: true, composed: true }));
  });

  // One request at a time; while one is in flight, only the LATEST wanted seed is kept.
  let sent: Record<string, unknown> | null = null;
  let wanted = seedOf(spec, props);
  let busy = false;
  let disposed = false;
  let mounting = false;
  const work: Array<() => Promise<Terminal>> = [];

  // `data-motu-pending` is motu's own "not settled" marker: the harness waits for it before it reads a
  // slot. `aria-busy` says the same to assistive technology.
  const pending = (on: boolean) => {
    if (on) {
      frame.setAttribute('data-motu-pending', '');
      frame.setAttribute('aria-busy', 'true');
    } else {
      frame.removeAttribute('data-motu-pending');
      frame.removeAttribute('aria-busy');
    }
  };

  const retried = new WeakSet<object>();
  const pump = async () => {
    if (busy || disposed) return;
    busy = true;
    pending(true);
    try {
      for (;;) {
        let reply: Terminal;
        // Not mounted (yet, or again): the mount goes first, whatever is queued behind it.
        const job = sent ? work.shift() : undefined;
        if (job) {
          reply = await job();
          if (reply.type === 'error' && /which is not mounted/.test(reply.message) && !retried.has(job)) {
            // Sent to a renderer that no longer holds this island: mount it again, then do this again.
            retried.add(job);
            sent = null;
            work.unshift(job);
            continue;
          }
          // An input's events have been dispatched; the store write they cause re-renders the region,
          // which hands this island (and its neighbours) new props. Stay pending through that frame,
          // so "not pending" never means "settled on the state before the tap".
          await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
        }
        else if (!sent || JSON.stringify(sent) !== JSON.stringify(wanted)) {
          const values = wanted;
          // Live: the change goes in without a settled frame (that would end what is animating — a released
          // ripple); the screen's frames show it, and the island is read again once they go still.
          const live = !!screenEl?.live;
          mounting = !sent;
          reply = sent
            ? await client.request({ type: 'keys', slot, values: changed(sent, values), ...(live ? { live: true } : {}) })
            : await client.request({ type: 'mount', slot, target: spec.target, seed: values, ...(place ? { screen: place } : {}) });
          mounting = false;
          if (reply.type === 'settled') sent = values;
          if (live && sent) screenEl?.frames();
        } else break;
        if (disposed) return;
        paint(reply);
        if (reply.type === 'error') break;
      }
    } finally {
      busy = false;
      if (!disposed) pending(work.length > 0 || !sent || JSON.stringify(sent) !== JSON.stringify(wanted));
      if (!disposed && work.length) void pump();
    }
  };

  const paint = (m: Terminal) => {
    bootOff?.();
    bootOff = undefined;
    if (m.type === 'error') {
      frame.dataset.motuNativeState = 'error';
      frame.replaceChildren(errorBox(spec, m));
      console.error(`motu: <${spec.tag}> ${m.code === 2 ? 'could not run' : 'contradicted'}: ${m.message}`);
      return;
    }
    if (m.type !== 'settled' || !m.semantics) return;
    const onScreen = !!(m.screen && m.at && screenEl && holder);
    // No picture is an answer only on a screen whose stream already shows the pixels (`frame: 'none'`).
    if (!m.png && !onScreen) return;
    frame.dataset.motuNativeState = 'settled';
    const density = m.density ?? 1;
    if (onScreen && m.at && screenEl) {
      // The frame is the screen's; this island is its slot's rectangle in it, holding the readable nodes.
      if (m.png) screenEl.paintFrame(m.png, m.width ?? 0, m.height ?? 0, density);
      screenEl.place(m.places ?? { [slot]: m.at }, density);
      const [, , w, h] = m.at.map((v) => v / density);
      frame.style.width = `${w}px`;
      frame.style.height = `${h}px`;
      const layer = document.createElement('div');
      layer.className = 'motu-native__nodes';
      for (const n of m.semantics.nodes) layer.append(nodeEl(n, density));
      frame.replaceChildren(layer);
      return;
    }
    const img = document.createElement('img');
    img.className = 'motu-native__frame';
    img.src = `data:image/png;base64,${m.png!}`;
    img.alt = '';
    img.draggable = false;
    img.style.width = `${(m.width ?? 0) / density}px`;
    img.style.height = `${(m.height ?? 0) / density}px`;
    const layer = document.createElement('div');
    layer.className = 'motu-native__nodes';
    for (const n of m.semantics.nodes) layer.append(nodeEl(n, density));
    frame.replaceChildren(img, layer);
  };

  const nodeEl = (n: SemanticsNode, density: number) => {
    const el = document.createElement(n.clickable ? 'button' : 'span');
    el.className = 'motu-native__node';
    el.textContent = n.text;
    el.dataset.motuNode = String(n.id);
    if (n.role) el.dataset.motuRole = n.role;
    // The node's state, as the app's semantics state it — what a person hears, and what expectRender reads.
    if (n.selected != null) el.setAttribute('aria-selected', String(n.selected));
    if (n.checked != null) el.setAttribute('aria-checked', n.checked === 'indeterminate' ? 'mixed' : String(n.checked === 'on'));
    const [l, t, w, h] = n.bounds.map((v) => v / density);
    Object.assign(el.style, { left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${h}px` });
    if (n.clickable) {
      (el as HTMLButtonElement).type = 'button';
      if (n.disabled) (el as HTMLButtonElement).disabled = true;
      el.addEventListener('click', (ev) => {
        ev.preventDefault();
        // Live: a pointer is the finger on the screen (it already pressed what is under it); this node
        // answers the keyboard only (a click with no pointer: detail 0).
        if (screenEl?.live && (ev as MouseEvent).detail > 0) return;
        work.push(() => client.request({ type: 'input', slot, action: 'tap', node: n.id }));
        void pump();
      });
    }
    return el;
  };

  // The renderer was replaced under this page (restarted, reconnected): mount again with what it shows now.
  const offReopen = client.onReopen(() => {
    sent = null;
    void pump();
  });

  void pump();

  return {
    update(next) {
      props = next;
      wanted = seedOf(spec, next);
      if (!sent || JSON.stringify(sent) !== JSON.stringify(wanted)) {
        pending(true);
        void pump();
      }
    },
    unmount() {
      disposed = true;
      bootOff?.();
      offReopen();
      client.onEvents(slot, null);
      screenEl?.register(slot, null);
      const still = (holding.get(placeKey) ?? 1) - 1;
      if (still > 0) holding.set(placeKey, still);
      else holding.delete(placeKey);
      // Also while the mount is in flight (a view that remounts its islands at once): the renderer takes
      // one connection's requests in order, so this lands after the mount — else the slot would stay, and
      // the island replacing this one would find its place already filled.
      if (sent || mounting) {
        // HELD for the island that comes back to this place (see [parked]) — unless one already has (it
        // mounted before this one went) or one is held already: then this slot goes now, as before.
        if (still > 0 || parked.has(placeKey)) void client.request({ type: 'unmount', slot });
        else {
          parked.set(placeKey, {
            slot,
            timer: setTimeout(() => {
              if (parked.get(placeKey)?.slot !== slot) return;
              parked.delete(placeKey);
              void client.request({ type: 'unmount', slot });
            }, PARK_MS),
          });
        }
      }
      container.replaceChildren();
    },
  };
}

/** The entries that differ; a key that disappeared is sent as null (the renderer then uses the default). */
function changed(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) out[k] = k in after ? after[k] : null;
  }
  return out;
}

function errorBox(spec: NativeElementSpec<NativeContract>, m: NrpError): HTMLElement {
  const box = document.createElement('div');
  box.className = 'motu-native__error';
  box.dataset.motuNativeCode = String(m.code);
  const head = document.createElement('strong');
  head.textContent = m.code === 2 ? `${spec.tag}: the native renderer could not run` : `${spec.tag}: the renderer refused this state`;
  const body = document.createElement('div');
  body.textContent = m.message;
  box.append(head, body);
  if (m.code === 2 && /^wss?:/i.test(rendererUrl())) {
    const hint = document.createElement('div');
    hint.className = 'motu-native__hint';
    hint.textContent = 'Start it with motu/android/run-renderer.sh, then reload.';
    box.append(hint);
  }
  return box;
}

const STYLE_ID = 'motu-native-style';
function ensureStyle(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  // The overlay text is transparent: the picture is what a person sees, the text is what the DOM reads.
  style.textContent = `
.motu-native { position: relative; display: inline-block; line-height: 0; }
.motu-native[data-motu-pending] .motu-native__frame { opacity: .85; }
.motu-native__frame { display: block; user-select: none; }
.motu-native__nodes { position: absolute; inset: 0; }
.motu-native__node {
  position: absolute; box-sizing: border-box; margin: 0; padding: 0; border: 0; background: transparent;
  color: transparent; font: 1px/1 sans-serif; overflow: hidden; white-space: nowrap; text-align: left;
}
button.motu-native__node { cursor: pointer; border-radius: 6px; }
/* An island's readable nodes show on hover; the APP's do not — the app draws no such boxes. */
.motu-native:not([data-motu-app]):hover .motu-native__node { outline: 1px dashed rgba(90,103,242,.55); }
button.motu-native__node:focus-visible { outline: 2px solid rgb(90,103,242); }
.motu-native__error {
  line-height: 1.5; font: 12px/1.5 ui-monospace, monospace; color: #b45309; padding: 12px;
  border: 1px dashed #b45309; border-radius: 6px; max-width: 480px; white-space: pre-wrap;
}
.motu-native__hint { opacity: .8; margin-top: 6px; }
.motu-native__boot { line-height: 1.5; font: 12px/1.5 system-ui, sans-serif; color: #57606a; padding: 12px; }
`;
  document.head.appendChild(style);
}
