// @motujs/native-islands — The connection to a renderer: the socket, frames and stream, sound, and one NRP client per renderer.
import { defineIsland, elementRoot, ROOT_SLOT_ATTRIBUTE, type ElementRoot, type IslandInstance, type MotuTheme } from '@motujs/core';
import { copied, DEVICE_CSS, DevicePanel, headsUp, SystemUi, systemBars, vibrate, type DeviceNotification, type DeviceOutside, type DevicePending, type DeviceState, type SystemBarsState } from './device-ui.js';
import { RecordedSocket } from './recorded.js';
import { BROWSER_BOOT, IOS_BROWSER_BOOT, JAVA_KEPT_LABEL, type BootingNotice, type NativeBoot, type NativeCredit, type NativeDisplay, type NrpEvent, PROCESS_BOOT, type Settled, type Terminal } from './protocol.js';
import { browserHealth, type NativeRequest } from './drawing.js';
import { LOCAL_RENDERER_COMMAND, SEALED, type NrpSocket, expectedApp, renderer, renderers, watchForLocal, pageDisplay } from './renderers.js';

const OPEN = 1;
/** No heartbeat (every 3 s) for this long: the link is gone. */
const SILENT_MS = 10_000;
/** One request for this long, the renderer otherwise alive: it is stuck on it. */
const STUCK_MS = 30_000;
interface AliveNotice { type: 'alive'; busy?: string; ms?: number }
/**
 * The renderer's health: `lost` (a process: closed or silent — reconnecting), `stuck` on one request, or
 * `stopped` (one in this browser ended: `busy` says why). `loading`: its request waits for files of the app
 * this page did not have yet.
 */
export interface NativeHealth { state: 'ok' | 'lost' | 'stuck' | 'loading' | 'resting' | 'stopped'; busy?: string; ms?: number }

/**
 * How long a HIDDEN page keeps its renderer connection. A renderer serves the pages connected to it, and
 * a renderer hub stops one that no page has been connected to for a minute; a tab left in the background
 * would otherwise keep a renderer running for nobody. Past this, the page lets go of its connection,
 * and takes it again the moment it is shown.
 */
export const HIDDEN_RELEASE_MS = 30_000;

/**
 * The renderer as a page in a hidden frame (the Android renderer's web build with `?bridge`): it boots a
 * JVM in the browser, then answers each NRP message posted to it with the same replies a renderer
 * process sends. One frame per page, like one WebSocket. Booting takes a while; requests wait for it.
 */
export class FrameSocket implements NrpSocket {
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  /** An answer, and its picture already decoded when the page sends one (see the ready message). */
  onmessage: ((e: { data: unknown; bitmap?: ImageBitmap }) => void) | null = null;
  onprogress: ((step: string, label?: string) => void) | null = null;
  onbytes: ((bytes: number, total?: number) => void) | null = null;
  /** Files of the app fetched while the renderer waited for them. */
  onfetched: (() => void) | null = null;
  oncredit: ((credit: NativeCredit) => void) | null = null;
  onload: ((load: { cpu: number; heap?: number }) => void) | null = null;
  /** A tick's picture, sent after its answer (`frame: "follows"`) once the renderer has drawn it. */
  onpicture: ((p: LivePicture) => void) | null = null;
  /** A SurfaceView layer's new buffer, from its producer, apart from any answer (see `LiveLayer`). */
  onlayer: ((l: LiveLayer) => void) | null = null;
  failure?: string;
  #frame: HTMLIFrameElement;
  #origin: string;

  constructor(url: string) {
    const at = new URL(url, location.href);
    this.#origin = at.origin;
    // An isolated page says so, and a renderer on its own origin then skips the isolation it would give
    // itself (the motu host drops its Document-Isolation-Policy): such a frame shares this page's
    // process instead of getting one of its own, which Chrome on Android schedules on the slow cores.
    if (self.crossOriginIsolated && at.origin === location.origin) at.searchParams.set('motu-coi', '1');
    const frame = (this.#frame = document.createElement('iframe'));
    frame.src = at.href;
    frame.title = `${/[?&]platform=ios\b/.test(url) ? 'iOS' : 'Android'} renderer (runs in this browser)`;
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    // Off screen but rendered: a display:none frame may be throttled, and this one does the work.
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:400px;height:300px;border:0;opacity:0;pointer-events:none';
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || e.origin !== this.#origin) return;
      const d = e.data as { motuNrp?: string; motuNrpBitmap?: unknown; motuNrpPicture?: { seq?: unknown; width?: unknown; height?: unknown };
        motuNrpLayer?: { id?: unknown; width?: unknown; height?: unknown }; motuNrpReady?: boolean; motuNrpFailed?: string; motuNrpProgress?: { step?: unknown; bytes?: unknown; total?: unknown; cpu?: unknown; heap?: unknown; fetched?: unknown; kept?: unknown };
        motuNrpCredit?: { text?: unknown; href?: unknown } };
      if (d?.motuNrpCredit) {
        const { text, href } = d.motuNrpCredit;
        // Shown as text and, when it is a web address, as a link: nothing else from the frame reaches the page.
        if (typeof text === 'string' && text) {
          this.oncredit?.({ text: text.slice(0, 80), ...(typeof href === 'string' && /^https:\/\//.test(href) ? { href } : {}) });
        }
      } else if (d?.motuNrpProgress) {
        if (typeof d.motuNrpProgress.step === 'string') this.onprogress?.(d.motuNrpProgress.step, d.motuNrpProgress.kept === true ? JAVA_KEPT_LABEL : undefined);
        if (typeof d.motuNrpProgress.bytes === 'number') {
          const { bytes, total } = d.motuNrpProgress;
          this.onbytes?.(bytes, typeof total === 'number' && total > 0 ? total : undefined);
        }
        if (typeof d.motuNrpProgress.fetched === 'number') this.onfetched?.();
        const { cpu, heap } = d.motuNrpProgress;
        if (typeof cpu === 'number') this.onload?.({ cpu, ...(typeof heap === 'number' ? { heap } : {}) });
      } else if (d?.motuNrpReady) {
        // Pictures as decoded pixels, moved to this page, not as a PNG: a page in this browser has its
        // pixels already, and encoding them only for this page to decode them again is most of a frame.
        // A page that does not know this message keeps sending PNG.
        // And a tick's picture apart from its answer: the answer comes as soon as the app has made the
        // frame, and the next request goes while the renderer still draws this one (see `onpicture`).
        // And the SurfaceView layers composited here, as a device's compositor does: their buffers come as
        // their producers post them (`onlayer`), and the window's pictures leave their holes.
        frame.contentWindow?.postMessage({ motuNrpBitmaps: true, motuNrpPictures: true, motuNrpLayers: true }, this.#origin);
        this.readyState = OPEN;
        this.onopen?.();
      } else if (d?.motuNrpFailed) {
        console.error(`motu: the in-browser renderer did not start: ${d.motuNrpFailed}`);
        this.failure = `the in-browser renderer stopped: ${d.motuNrpFailed}`;
        this.readyState = 3;
        removeEventListener('message', onMessage);
        this.onerror?.();
        this.onclose?.();
      } else if (d?.motuNrpLayer && d.motuNrpBitmap instanceof ImageBitmap) {
        const { id, width, height } = d.motuNrpLayer;
        if (typeof id === 'number' && typeof width === 'number' && typeof height === 'number' && this.onlayer) this.onlayer({ id, width, height, bitmap: d.motuNrpBitmap });
        else d.motuNrpBitmap.close();
      } else if (d?.motuNrpPicture && d.motuNrpBitmap instanceof ImageBitmap) {
        const { seq, width, height } = d.motuNrpPicture;
        if (typeof seq === 'number' && typeof width === 'number' && typeof height === 'number') this.onpicture?.({ seq, width, height, bitmap: d.motuNrpBitmap });
      } else if (typeof d?.motuNrp === 'string') {
        this.onmessage?.({ data: d.motuNrp, ...(d.motuNrpBitmap instanceof ImageBitmap ? { bitmap: d.motuNrpBitmap } : {}) });
      }
    };
    addEventListener('message', onMessage);
    document.body.append(frame);
  }

  send(text: string): void {
    this.#frame.contentWindow?.postMessage({ motuNrp: text }, this.#origin);
  }
}

/** A sealed page with nothing to run its app: says so, as a renderer that cannot be reached would. */
class SealedSocket implements NrpSocket {
  readyState = 3;
  readonly failure: string;
  onopen: NrpSocket['onopen'] = null;
  onerror: NrpSocket['onerror'] = null;
  onclose: NrpSocket['onclose'] = null;
  onmessage: NrpSocket['onmessage'] = null;
  constructor() {
    // Why it carries none, when the publish said (the app ships native libraries, say).
    const why = renderers().browserUnavailable;
    this.failure = `this lagoon is sealed and carries nothing that runs its app here${why ? ` (${why})` : ''}: publish it with the app's in-browser build or a recording, or open its tethered address`;
    setTimeout(() => { this.onerror?.(); this.onclose?.(); });
  }
  send(): void { /* nobody to hear it */ }
}

function openSocket(url: string): NrpSocket {
  if (url === SEALED) return new SealedSocket();
  if (url.startsWith('recorded:')) return new RecordedSocket(url.slice('recorded:'.length));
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
/** A live tick's picture, decoded, that came after its answer (an in-browser renderer: FrameSocket). */
export interface LivePicture { seq: number; width: number; height: number; bitmap: ImageBitmap }

/**
 * A SurfaceView layer's latest buffer ([id] as a tick's `layers` name it), composited by the page under or over
 * the window's picture, at the place the tick gives: what a device's compositor does with a game's frames.
 */
export interface LiveLayer { id: number; width: number; height: number; bitmap: ImageBitmap }

/** Where a tick puts a layer: in the window's pixels, and over the window or under it (in its hole). */
export interface LayerPlace { id: number; x: number; y: number; width: number; height: number; above: boolean }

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
export const VP9 = 'vp09.00.31.08';
let codecsAsked: Promise<string[]> | undefined;
/** Why this page does or does not ask for VP9 (said to the renderer, which logs it). */
export let vp9Why = '';
/**
 * The codecs this page can decode live frames in (WebCodecs): VP9 is 10–35x fewer bytes than the PNG
 * rectangles on a phone's link. `localStorage['motu.native.stream'] = 'png'` asks for PNG only (exact pixels).
 */
export function streamCodecs(): Promise<string[]> {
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
export class SoundOut {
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
export class NrpClient {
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

  /** Answers from a recording (recorded.ts): settled frames only, nothing live, no display to change. */
  readonly recorded: boolean;

  constructor(public url: string) {
    this.recorded = url.startsWith('recorded:');
    const inBrowser = !/^wss?:/i.test(url) && !this.recorded;
    const system = /[?&]platform=ios\b/.test(url) ? 'iOS' as const : 'Android' as const;
    if (!inBrowser && !this.recorded) this.#releaseWhenHidden();
    const now = typeof performance === 'undefined' ? 0 : performance.now();
    this.boot = {
      inBrowser,
      system,
      steps: (inBrowser ? (system === 'iOS' ? IOS_BROWSER_BOOT : BROWSER_BOOT) : PROCESS_BOOT).map(([id, label, weight]) => ({ id, label, weight })),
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

  // ---- WHAT IS ASKED. The requests still unanswered and the last ones answered: what a screen with no picture
  // yet is waiting for (drawing.ts), and how a renderer in this browser, which sends no heartbeat, is found stuck.
  readonly requests: NativeRequest[] = [];

  #ask(seq: number, m: Record<string, unknown>) {
    const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
    this.requests.push({ seq, type: String(m.type), action: str(m.action), slot: str(m.slot), target: str(m.target), at: performance.now() });
    if (this.requests.length > 80) {
      const old = this.requests.findIndex((r) => r.ms != null);
      if (old >= 0) this.requests.splice(old, 1);
    }
  }

  #answered(m: Terminal) {
    const i = this.requests.findIndex((r) => r.seq === m.seq);
    if (i < 0) return;
    const r = this.requests[i];
    r.ms = performance.now() - r.at;
    if (m.type === 'error') r.error = m.message;
    else if (r.type === 'tick') this.requests.splice(i, 1); // one a frame: nothing to keep
  }

  #watchBrowser(ws: NrpSocket) {
    clearInterval(this.#watch);
    this.#watch = setInterval(() => {
      if (this.#ws !== ws) return clearInterval(this.#watch);
      const oldest = this.requests.find((r) => r.ms == null);
      // One request at a time: it is under way since the last answer, not since it was sent.
      const ms = oldest ? performance.now() - Math.max(oldest.at, ...this.requests.map((r) => (r.ms != null ? r.at + r.ms : 0))) : 0;
      this.#setBrowserHealth(oldest && browserHealth(ms, performance.now() - this.#fetchedAt), oldest?.action ?? oldest?.type, ms);
    }, 1000);
  }

  #setBrowserHealth(state: 'ok' | 'stuck' | 'loading' | undefined, busy: string | undefined, ms: number) {
    if (state === 'stuck' || state === 'loading') this.#setHealth({ state, busy, ms });
    else if (this.health.state === 'stuck' || this.health.state === 'loading') this.#setHealth({ state: 'ok' });
  }

  // ---- HEALTH. A renderer process's heartbeat (`alive`, every 3 s, from its socket thread) tells a
  // link gone silent from a renderer alive but stuck on one request: an open socket alone tells neither.
  health: NativeHealth = { state: 'ok' };
  #healthListeners = new Set<(h: NativeHealth) => void>();
  /** When this connection last heard anything; heartbeats are only expected once one has come. */
  #heard = 0;
  #beats = false;
  /** When a renderer in this browser last fetched files its request waited for. */
  #fetchedAt = -Infinity;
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
  /** Who paints a tick's picture that comes after its answer (`frame: "follows"`). */
  #onPicture: ((p: LivePicture) => void) | null = null;
  onPicture(paint: ((p: LivePicture) => void) | null): void {
    this.#onPicture = paint;
  }
  /** Who paints a SurfaceView layer's buffers (a renderer in this browser that composites them here). */
  #onLayer: ((l: LiveLayer) => void) | null = null;
  onLayer(paint: ((l: LiveLayer) => void) | null): void {
    this.#onLayer = paint;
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

  /** The starting state this client's address asks for (`?snapshot=`), or null. */
  #snapshotWanted(): string | null {
    if (!/^wss?:/i.test(this.url)) return null;
    try { return new URL(this.url).searchParams.get('snapshot'); } catch { return null; }
  }

  /** Let go of the connection while the page is hidden (see HIDDEN_RELEASE_MS); took again when shown. */
  #resting = false;
  #hiddenTimer: ReturnType<typeof setTimeout> | undefined;
  #releaseWhenHidden(): void {
    const doc = (globalThis as { document?: Document }).document;
    if (!doc?.addEventListener) return;
    doc.addEventListener('visibilitychange', () => {
      clearTimeout(this.#hiddenTimer);
      this.#hiddenTimer = undefined;
      if (doc.visibilityState === 'hidden') {
        this.#hiddenTimer = setTimeout(() => {
          if (doc.visibilityState !== 'hidden' || !this.#ws) return;
          this.#resting = true;
          this.#setHealth({ state: 'resting' });
          const ws = this.#ws;
          ws.onclose?.();
          ws.onclose = null;
          ws.close?.();
        }, HIDDEN_RELEASE_MS);
      } else if (this.#resting) {
        this.#resting = false;
        // Shown again: the connection is taken back at once, and what the renderer held mounts again
        // (onReopen) — on the same renderer, or on a new one the hub started meanwhile.
        this.#connect().catch(() => this.#reconnectSoon());
      }
    });
  }

  #reconnectSoon(): void {
    if (this.#resting) return;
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
    return !this.boot.inBrowser && !this.recorded;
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
  #bootBytes(bytes: number, total?: number) {
    const now = performance.now();
    const s = this.#byteSamples;
    s.push([now, bytes]);
    while (s.length > 2 && now - s[0][0] > 4000) s.shift();
    this.boot.bytes = bytes;
    if (total) this.boot.total = total;
    this.boot.rate = s.length > 1 && now > s[0][0] ? ((bytes - s[0][1]) * 1000) / (now - s[0][0]) : undefined;
    this.#emitBoot();
  }

  /** A step began: the one under way is over, any between were passed without a word (a build without them). */
  #bootStep(id: string, label?: string) {
    const b = this.boot;
    const at = b.steps.findIndex((s) => s.id === id);
    // A label says more about a step, under way or over (the snapshot restored, and how much).
    if (at >= 0 && label) (b.steps[at] as { label: string }).label = label;
    if (at <= b.current) {
      if (at >= 0 && label) this.#emitBoot();
      return;
    }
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

  /**
   * Resolves once the renderer answers (true), or could not be reached (false). A request's values are
   * read when it is MADE: one made while the renderer boots carries what the page held then, and the
   * values the page settles on meanwhile follow as another request (another render). Wait here first.
   */
  whenOpen(): Promise<boolean> {
    return this.#connect().then(() => true, () => false);
  }

  request(msg: Record<string, unknown>): Promise<Terminal> {
    return this.#connect().then(
      (ws) =>
        new Promise<Terminal>((resolve) => {
          const seq = ++this.#seq;
          this.#waiting.set(seq, resolve);
          this.#ask(seq, msg);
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
    this.#ask(seq, { type: 'display' });
    ws.send(JSON.stringify({ type: 'display', ...pageDisplay(), seq }));
    // Open again after a connection that went away: the renderer may be a new one (restarted, a tunnel
    // re-made) that knows none of this page's islands. They mount again, in order, before anything else.
    if (this.#opened) for (const listener of [...this.#reopenListeners]) listener();
    this.#opened = true;
    this.#retryMs = 1000;
    this.#setHealth({ state: 'ok' });
    if (this.boot.inBrowser) this.#watchBrowser(ws);
    if (this.canStream) this.#watchSilence(ws, () => { ws.onclose?.(); ws.onclose = null; });
    resolve(ws);
  }

  /**
   * Moves this page's connection to another address: a page's app RELAUNCHED on a renderer of its own
   * (withSession), as a phone's app is killed and opened again — never put back in a process where it
   * already ran. The old socket is let go (its renderer idles out); what the page held there mounts again
   * on the new one (onReopen). False when it cannot move now (still connecting): relaunch where it is.
   */
  moveTo(url: string): Promise<NrpSocket> | false {
    if (url === this.url) return false;
    if (this.#open && !this.#ws) return false;
    clients.delete(this.url);
    clients.set(url, this);
    this.url = url;
    const ws = this.#ws;
    this.#ws = undefined;
    this.#open = undefined;
    clearInterval(this.#watch);
    if (ws) {
      ws.onclose = null;
      ws.close?.();
    }
    this.#onStreamEnd?.();
    for (const [seq, done] of this.#waiting) done({ type: 'error', seq, code: 2, message: 'the page moved to another renderer' });
    this.#waiting.clear();
    return this.#connect();
  }

  #connect(): Promise<NrpSocket> {
    if (this.#refused) return Promise.reject(new Error(this.#refused));
    if (this.#ws?.readyState === OPEN) return Promise.resolve(this.#ws);
    if (this.#open) return this.#open;
    this.#open = new Promise<NrpSocket>((resolve, reject) => {
      const ws = openSocket(this.url);
      ws.onprogress = (step, label) => this.#bootStep(step, label);
      ws.onbytes = (bytes, total) => this.#bootBytes(bytes, total);
      ws.onfetched = () => { this.#fetchedAt = performance.now(); };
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
          // A screen asking for a starting state holds the renderer to it: the app from another state (or
          // from none) is not this page's, whatever it shows.
          const wanted = this.#snapshotWanted();
          const from = (m as { snapshot?: string | null }).snapshot ?? null;
          if (m.type === 'ready' && wanted && from !== wanted && (runs === app || runs === undefined)) {
            this.#refused = `The renderer at ${this.url} started ${from ? `from snapshot "${from}"` : 'from no snapshot'}, not "${wanted}". `
              + 'A renderer hub starts one per snapshot (motu renderer hub); one renderer alone serves only the state it started in.';
            console.error(`motu: ${this.#refused}`);
            this.boot.ready = false;
            this.boot.failed = this.#refused;
            this.#emitBoot();
            ws.onclose = null;
            ws.close?.();
            this.#ws = undefined;
            return reject(new Error(this.#refused));
          }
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
        if (this.#opened && this.canStream && !this.#resting) this.#setHealth({ state: 'lost' });
        if (this.#opened && this.boot.inBrowser) this.#setHealth({ state: 'stopped', busy: ws.failure });
        clearInterval(this.#watch);
        this.#open = undefined;
        this.#ws = undefined;
        this.#onStreamEnd?.();
        // A renderer PROCESS that went away is looked for again, so the page is back before the next tap.
        if (this.#opened && this.canStream) this.#reconnectSoon();
        // Anything still waiting will never be answered: could not run, retry.
        for (const [seq, done] of this.#waiting) {
          const gone: Terminal = { type: 'error', seq, code: 2, message: ws.failure ?? 'the native renderer closed the connection' };
          this.#answered(gone);
          done(gone);
        }
        this.#waiting.clear();
      };
      const framed: FrameSocket | null = ws instanceof FrameSocket ? ws : null;
      if (framed) framed.onpicture = (p) => { if (this.#onPicture) this.#onPicture(p); else p.bitmap.close(); };
      if (framed) framed.onlayer = (l) => { if (this.#onLayer) this.#onLayer(l); else l.bitmap.close(); };
      ws.onmessage = (e) => {
        this.#heard = Date.now();
        if (e.data instanceof ArrayBuffer) {
          const a = parseAudioChunk(e.data);
          if (a) { this.#onAudio?.(a); return; }
          const f = parseStreamFrame(e.data);
          if (f) this.#onStreamFrame?.(f);
          return;
        }
        const m = JSON.parse(String(e.data)) as Terminal | NrpEvent | StreamNotice | AliveNotice | BootingNotice;
        if (m.type === 'booting') {
          // The hub starting this page's renderer: where it is, before the renderer answers.
          if (m.failed) {
            this.boot.failed = m.failed;
            this.#emitBoot();
          } else if (m.step) this.#bootStep(m.step, m.label);
          return;
        }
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
        // A page renderer's picture, decoded already (FrameSocket): it goes with the answer, as its png would.
        const bitmap = (e as { bitmap?: ImageBitmap }).bitmap;
        if (bitmap) (m as { bitmap?: ImageBitmap }).bitmap = bitmap;
        // A renderer from before `ready` carried its request's number answers the app question with none.
        if (m.type === 'ready' && m.seq === undefined) (m as { seq: number }).seq = helloSeq;
        this.#answered(m);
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
export function clientFor(url: string): NrpClient {
  let c = clients.get(url);
  if (!c) clients.set(url, (c = new NrpClient(url)));
  return c;
}

export function changed(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) out[k] = k in after ? after[k] : null;
  }
  return out;
}
