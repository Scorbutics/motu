// @motujs/native-islands — Where Android runs for this page: a renderer process, one on this computer, or this browser — and the display the page asks for.
import { defineIsland, elementRoot, ROOT_SLOT_ATTRIBUTE, type ElementRoot, type IslandInstance, type MotuTheme } from '@motujs/core';
import { copied, DEVICE_CSS, DevicePanel, headsUp, SystemUi, systemBars, vibrate, type DeviceNotification, type DeviceOutside, type DevicePending, type DeviceState, type SystemBarsState } from './device-ui.js';
import { type NativeCredit, type NativeDisplayRequest } from './protocol.js';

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

declare const __MOTU_RENDERER_PORT__: number | undefined;
/**
 * The port this computer's renderer listens on: 8787, or the `MOTU_RENDERER_PORT` the lagoon was built
 * with (baked in by the lagoon build), so one variable moves the renderer AND the pages that look for it.
 */
const DEFAULT_PORT = (typeof __MOTU_RENDERER_PORT__ === 'number' && __MOTU_RENDERER_PORT__) || 8787;

/**
 * Where the renderer listens. Set `window.__MOTU_NATIVE_URL__` (or `VITE_MOTU_NATIVE_URL` at build time)
 * to override; the default is port 8787 (or the build's `MOTU_RENDERER_PORT`) on the host that served the lagoon. A `ws:`/`wss:` address is a
 * renderer process; any other address is a PAGE that runs the renderer in the browser (the Android
 * renderer's web build, `?bridge`), opened in a hidden frame and spoken to with postMessage.
 */
export function rendererUrl(): string {
  // A RECORDING (`__MOTU_NATIVE_RECORDED__`, where the recording a publish carries is): no renderer at
  // all, the answers a renderer gave while the checks drove it (recorded.ts). It is the only one such a
  // lagoon has.
  const recorded = (globalThis as { __MOTU_NATIVE_RECORDED__?: string }).__MOTU_NATIVE_RECORDED__;
  if (recorded && !tethered()) return `recorded:${recorded}`;
  const r = renderers();
  const chosen = renderer();
  if (chosen === 'local' && r.local) return r.local;
  if (r.browser && (chosen === 'browser' || !r.server)) return gpu() ? r.browser : withoutGpu(r.browser);
  return r.server ?? SEALED;
}

/** The address of a renderer that is not there: a sealed page carrying nothing that runs its app. */
export const SEALED = 'sealed:';

/**
 * Where a TETHERED page's app is reached: a path on the lagoon host, which joins it to somebody's machine.
 * Said by that host as it serves `/<repo>/tethered/<slug>`, never by a published page itself.
 */
function tethered(): string | undefined {
  return (globalThis as { __MOTU_TETHERED__?: string }).__MOTU_TETHERED__ || undefined;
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

declare const __MOTU_NATIVE_HUB_APP__: string | undefined;
/** The name this project's app has at a renderer hub, for an app with no `applicationId` (an iOS app). */
function hubApp(): string | undefined {
  return expectedApp() ?? ((typeof __MOTU_NATIVE_HUB_APP__ === 'string' && __MOTU_NATIVE_HUB_APP__) || undefined);
}

/**
 * The renderers this page can use. Three kinds of page, and which one it is decides:
 *
 * - TETHERED (`__MOTU_TETHERED__`): the machine it is tethered to, and nothing else.
 * - SEALED (`__MOTU_SEALED__`, baked by every publish): the in-browser renderer it carries
 *   (`__MOTU_NATIVE_URL__`), and nothing else: no renderer process, and none on the viewer's computer,
 *   whatever else is on the page and whatever they chose on another.
 * - Served from the project, neither: a renderer process it is told of (`__MOTU_NATIVE_SERVER__`), or
 *   port 8787 on the host that served the page.
 */
export function renderers(): { server?: string; browser?: string; local?: string } {
  const g = globalThis as { __MOTU_NATIVE_URL__?: string; __MOTU_NATIVE_SERVER__?: string; location?: Location };
  const sealed = !!(g as { __MOTU_SEALED__?: boolean }).__MOTU_SEALED__;
  const absolute = (path: string) => (path.startsWith('/') && g.location ? `${g.location.protocol === 'https:' ? 'wss' : 'ws'}://${g.location.host}${path}` : path);
  const tether = tethered();
  if (tether) return { server: forApp(absolute(tether)) };
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const url = g.__MOTU_NATIVE_URL__ ?? env?.VITE_MOTU_NATIVE_URL;
  let server = !sealed && g.__MOTU_NATIVE_SERVER__ ? absolute(g.__MOTU_NATIVE_SERVER__) : undefined;
  if (!sealed && url && /^wss?:/i.test(url)) server ??= url;
  const browser = url && !/^wss?:/i.test(url) ? url : undefined;
  // A page served from the project that names a renderer is offered the one on the viewer's own computer
  // (`motu renderer`) beside it — never looked for unless chosen, because reaching localhost from another
  // origin makes a browser ask the person first. One naming none: its default (port 8787 on its own host)
  // already IS this computer's renderer.
  let local = !sealed && (server || browser) ? `ws://127.0.0.1:${DEFAULT_PORT}` : undefined;
  if (!sealed && !server && !browser) server = `ws://${g.location?.hostname || '127.0.0.1'}:${DEFAULT_PORT}`;
  server = forApp(server);
  local = local && forApp(local);
  return { server, browser, local };
}

/**
 * What a person should know of the app's native code when it runs in their browser, or null: a publish bakes which libraries its
 * renderer translates and which it does not run (`__MOTU_NATIVE_LIBRARIES__`). A renderer process loads the real ones.
 */
export function nativeCodeNotice(): string | null {
  if (renderer() !== 'browser') return null;
  const told = (globalThis as { __MOTU_NATIVE_LIBRARIES__?: { translated?: string[]; notRun?: string[] } }).__MOTU_NATIVE_LIBRARIES__;
  const said: string[] = [];
  if (told?.translated?.length) said.push(`Parts of this app are translated to run in the browser (${told.translated.join(', ')}): slower than on a phone, and they may behave differently.`);
  if (told?.notRun?.length) said.push(`Parts of this app do not run in the browser (${told.notRun.join(', ')}): what needs them may fail here and work on a phone.`);
  return said.join(' ') || null;
}

/**
 * A renderer address for an app started from [snapshot] (`?snapshot=<name>`): a renderer hub starts a
 * renderer from it. Not a renderer process (a recording, the in-browser renderer): unchanged.
 */
export function withSnapshot(url: string, snapshot: string | null | undefined): string {
  if (!snapshot || !/^wss?:/i.test(url)) return url;
  try {
    const u = new URL(url);
    u.searchParams.set('snapshot', snapshot);
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * A renderer address for ONE page's app (`&session=<id>`): an app's process is a phone, and a page that
 * opens the app gets one of its own — never one whose app another page (or this page before a reload)
 * already ran, which cannot be put back to its starting state in the same process (its statics, its
 * native libraries). The id lives as long as the page, so a reconnect (a hidden tab shown again) finds
 * the same renderer. Not a renderer process: unchanged.
 */
export function withSession(url: string, session: string): string {
  if (!/^wss?:/i.test(url)) return url;
  try {
    const u = new URL(url);
    u.searchParams.set('session', session);
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * A renderer address that says which app this page is (`?app=<id>`), so a renderer HUB — one port for
 * every app's renderer on a computer, `motu renderer hub` — sends the connection to that app's renderer.
 * A renderer of its own ignores it; an address that already names an app keeps its own.
 */
export function forApp(url: string | undefined): string | undefined {
  const app = hubApp();
  if (!url || !app || !/^wss?:/i.test(url)) return url;
  try {
    const u = new URL(url);
    if (!u.searchParams.has('app')) u.searchParams.set('app', app);
    return u.toString();
  } catch {
    return url;
  }
}

/** How long a renderer may take to answer before it counts as not there. */
const ANSWER_MS = 6000;

/**
 * Whether anything listens at a renderer's address. Asked in plain HTTP, never with a WebSocket: a hub
 * starts an app's renderer for a WebSocket, and a page that only wants to know must not start one. A
 * lagoon host with no renderer behind it says so itself (502 to 504: its proxy found nobody). From another
 * origin the status cannot be read, so any answer counts.
 */
export async function answers(url: string): Promise<boolean> {
  const g = globalThis as { location?: Location };
  const at = url.replace(/^ws/i, 'http');
  const own = new URL(at).origin === g.location?.origin;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER_MS);
  try {
    const r = await fetch(at, { cache: 'no-store', credentials: own ? 'same-origin' : 'omit', mode: own ? 'same-origin' : 'no-cors', signal: stop.signal });
    void r.body?.cancel();
    return !(own && r.status >= 502 && r.status <= 504);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether this page may look for a renderer on the viewer's own computer without the browser asking them
 * first: a page served from that computer, or one they already allowed. Not known is no.
 */
export async function mayLookLocally(): Promise<boolean> {
  const g = globalThis as { location?: Location; navigator?: Navigator };
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(g.location?.hostname ?? '')) return true;
  // The permission's name, newest first: a browser refuses a name it does not know.
  for (const name of ['loopback-network', 'local-network-access']) {
    try {
      return (await g.navigator!.permissions.query({ name: name as PermissionName })).state === 'granted';
    } catch { /* the next name */ }
  }
  return false;
}

const CHOICE = 'motu.native.renderer';

function store(kind: 'localStorage'): Storage | undefined {
  try {
    return (globalThis as unknown as Record<string, Storage | undefined>)[kind];
  } catch {
    return undefined; // storage refused (a sandboxed frame): no memory, the default applies
  }
}

/**
 * Which renderer runs this page's native islands, when both are on offer: the person's choice, kept per
 * browser; else this browser (anyone's own phone, with no machine behind it), or the server when the
 * lagoon carries no in-browser build.
 */
export function renderer(): RendererKind {
  const chosen = store('localStorage')?.getItem(CHOICE);
  const offered = renderers();
  if (chosen === 'server' && offered.server) return chosen;
  // A choice kept from another lagoon, for a renderer this one does not offer, falls back to the default.
  if (chosen === 'browser' && offered.browser) return chosen;
  if (chosen === 'local' && offered.local) return chosen;
  return offered.browser ? 'browser' : 'server';
}

/** The person's choice: kept per browser, and taken by reloading (every island moves to it at once). */
export function chooseRenderer(kind: RendererKind): void {
  store('localStorage')?.setItem(CHOICE, kind);
  (globalThis as { location?: Location }).location?.reload();
}

const GPU = 'motu.native.gpu';

/** Whether the in-browser renderer may draw on this device's GPU (WebGL2): yes, unless the person turned it off. */
export function gpu(): boolean {
  return store('localStorage')?.getItem(GPU) !== 'off';
}

/** The person's choice, kept per browser. Taken by reloading: a renderer settles how it draws at its first frame. */
export function chooseGpu(on: boolean): void {
  if (on) store('localStorage')?.removeItem(GPU);
  else store('localStorage')?.setItem(GPU, 'off');
  (globalThis as { location?: Location }).location?.reload();
}

/** The in-browser renderer's address, drawing on the CPU (`&cpu`, which its page reads). */
function withoutGpu(url: string): string {
  const [page, hash] = url.split('#', 2) as [string, string?];
  return `${page}${page.includes('?') ? '&' : '?'}cpu${hash === undefined ? '' : `#${hash}`}`;
}

/** A browser driven by a check (Playwright, WebDriver): it keeps the settled, deterministic screen. */
export function automated(): boolean {
  return !!(globalThis as { navigator?: { webdriver?: boolean } }).navigator?.webdriver;
}

/** A screen small enough that the phone should BE the page (immersive) rather than sit in it. */
export const SMALL_SCREEN = '(max-width: 600px)';

/** Looks for a renderer at [url] every 2 s and reloads the page once one answers (once per page). */
let watchingLocal = false;
export function watchForLocal(url: string, app?: string): void {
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

/** The little of a WebSocket NrpClient uses: a renderer process, or a renderer running in a frame. */
export interface NrpSocket {
  readonly readyState: number;
  /** Why it closed before it opened, when it can say. */
  readonly failure?: string;
  /** A boot step reported by an in-browser renderer. */
  onprogress?: ((step: string, label?: string) => void) | null;
  /** The bytes an in-browser renderer has downloaded so far. */
  onbytes?: ((bytes: number, total?: number) => void) | null;
  onfetched?: (() => void) | null;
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
