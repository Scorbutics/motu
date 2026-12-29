// @motujs/native-islands — The phone SCREEN: the app's own screens on a device bezel, its knobs and the system's UI over it.
import { defineIsland, elementRoot, ROOT_SLOT_ATTRIBUTE, type ElementRoot, type IslandInstance, type MotuTheme } from '@motujs/core';
import { keyboardAfterLift } from './keyboard.js';
import { LabPanel, type LabAnswer, type LabRecipe } from './lab-ui.js';
import { copied, DEVICE_CSS, DevicePanel, headsUp, SystemUi, systemBars, vibrate, type DeviceNotification, type DeviceOutside, type DevicePending, type DeviceState, type SystemBarsState } from './device-ui.js';
import { type NativeBoot, type NativePlatform, type NativeDisplay, type NativeDisplayRequest, type NrpError, type SemanticsNode, type Settled, type Terminal, witnessEntries } from './protocol.js';
import { LOCAL_RENDERER_COMMAND, type RendererKind, SMALL_SCREEN, answers, automated, chooseGpu, chooseRenderer, gpu, mayLookLocally, pageDisplay, renderer, rendererUrl, renderers, withSession, withSnapshot } from './renderers.js';
import { drawing as drawingOf } from './drawing.js';
import { BOOT_CSS, BootView, bootLog, bootScene, phaseOf } from './boot.js';
import { TIDE_CSS, TIDE_IN_MS, Tide } from './tide.js';
import { appIdentity } from './identity.js';
import { SHELL_CSS, reicon, shellButton } from './shell.js';
import { MOTU_MARK_SVG } from '@motujs/chrome';
import { type LayerPlace, type LiveLayer, type NativeHealth, NrpClient, SoundOut, type StreamFrame, VP9, clientFor, streamCodecs, vp9Why } from './client.js';


/**
 * Every composable this lagoon declares — an island's function (with its tag) or a region's root (null) —
 * so the APP screen can ask the renderer which of them the running app composed, and with what.
 */
export const observed = new Map<string, string | null>();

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

/** The app's icon, or motu's mark for an app that ships none. */
function appIcon(src?: string): HTMLElement {
  const box = document.createElement('span');
  box.className = 'who-icon';
  if (src) box.append(Object.assign(new Image(), { src, alt: '' }));
  else box.innerHTML = MOTU_MARK_SVG;
  return box;
}

export const SCREEN_TAG = 'motu-native-screen';

export interface NativeRootSpec {
  platform: NativePlatform;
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
  platform: NativePlatform;
  /**
   * Where the app starts. Android: an Activity of the app (`.SettingsActivity`, or its full class name);
   * the manifest's LAUNCHER by default. iOS: the island that IS the app (its `App`, whose `body` puts its
   * first window on the screen, e.g. `Game2048.Game`); the renderer's only such island by default.
   */
  activity?: string;
  /**
   * What a page that opens the app finds: `'fresh'` (default) a first launch, its stored data cleared, so
   * every page starts from the same place; `'kept'` the app as it was left, as when a person opens it
   * again. A fresh install ends the app's process, and the renderer's process lives on: an app that keeps
   * state in it (a database singleton, a native VM) finds that state pointing at data that is gone. Such
   * an app declares `'kept'`, and Relaunch then starts its Activities again with the data in place.
   */
  data?: 'fresh' | 'kept';
  /**
   * The app's STARTING STATE: a snapshot of its data (`motu renderer snapshot <name>`), restored when its
   * renderer starts — the app as installed with that data, so a state, a scenario or a flow can begin
   * with what took a person minutes to put there. A renderer hub runs one renderer per app and snapshot;
   * a renderer that did not start from this one is refused. Usually with `data: 'kept'`.
   */
  snapshot?: string;
  /**
   * iOS: a starting state the app's lagoon host MAKES at each launch, by its name there (`MotuIsland.states`):
   * the app's data written through the app's own code. A name the host does not have is refused. None: a
   * fresh install.
   */
  state?: string;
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
  return elementRoot(SCREEN_TAG, {
    platform: spec.platform, app: spec.activity ?? '', target: `app:${spec.activity ?? 'launcher'}`,
    ...(spec.data === 'kept' ? { 'app-data': 'kept' } : {}),
    ...(spec.snapshot ? { snapshot: spec.snapshot } : {}),
    ...(spec.state ? { 'app-state': spec.state } : {}),
  });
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

export interface NativeScreenElement extends HTMLElement {
  /** The frame: a PNG (base64), or a picture a renderer in this browser decoded already. */
  paintFrame(png: string | ImageBitmap, width: number, height: number, density: number): void;
  /**
   * Which element holds the island mounted as renderer slot [slot], so a reply can move it; and how to
   * read that island again (a settled reply: its frame and readable nodes) once live frames go still.
   */
  register(slot: string, holder: HTMLElement | null, refresh?: (pictured?: boolean) => void): void;
  place(places: Record<string, [number, number, number, number]>, density: number): void;
  /** LIVE: a person's pointer is the app's finger and frames are drawn as they happen (see below). */
  readonly live: boolean;
  /** A person has touched this screen, or typed into it, since it was shown. */
  readonly handled: boolean;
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
  /** A witness of what the app did (its log, a file, a database, the network), not the page's own word. */
  kind?: 'witness';
  /** More than the line holds (a file's text): shown when the line is opened. */
  detail?: string;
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
const lastFrames = new Map<string, { png: string | ImageBitmap; width: number; height: number; density: number }>();

type Size = { width: number; height: number };
const sameSize = (a: Size | undefined, b: Size | undefined) => !!a && !!b && Math.abs(a.width - b.width) < 1.5 && Math.abs(a.height - b.height) < 1.5;
/** The phone changing shape: to what, the size of the last picture that came, and the shape asked for meanwhile. */
interface Reshaping { tide: Tide; to: Size; shown: Size; answered: boolean; next?: Size; timer: number }

/** Back to the shape it had, under the water going out. */
const OUT_MORPH_MS = 240;

/** The sizes offered (portrait, dp); rotating swaps them. */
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
/** A picked file's piece in one `app upload` request: 2 MB, some 2.7 MB of base64. */
const UPLOAD_PIECE = 2 << 20;
async function base64Of(blob: Blob): Promise<string> {
  const url = await new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(',') + 1);
}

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
      /** Shown only while someone else holds the live phone: asks for it again (see #lostLive). */
      #retakeButton?: HTMLButtonElement;
      #soundButton?: HTMLButtonElement;
      #showSound(on: boolean) {
        if (!this.#soundButton) return;
        reicon(this.#soundButton, on ? 'sound' : 'muted');
        this.#soundButton.setAttribute('aria-pressed', String(on));
      }
      /** The places this app can run at that answered (#whereItRuns). */
      #places = new Set<RendererKind>();
      /** This page hears the app (see #setSound). */
      #sound?: { out: SoundOut; reopenOff: () => void };
      /** The bezel's progress bar: the RENDERER at work on an input (a new Activity opening), never the app. */
      #working?: HTMLElement;
      #workingCount = 0;
      #health?: HTMLElement;
      #healthOff?: () => void;
      #workingTimer?: ReturnType<typeof setTimeout>;

      // ---- THE BOOT. Until the first frame, the screen shows the phone opening (boot.ts) instead of black: an
      // in-browser renderer boots a JVM and Android, which takes a while and longer on a first visit.
      #boot?: BootView;
      #bootTimer?: ReturnType<typeof setInterval>;
      #bootOff?: () => void;
      /** When this screen began to wait for a picture (`performance.now()`). */
      #bootSince = 0;
      /** What had come down when something last moved, and when that was. */
      #bootMoved = { bytes: -1, step: -1, at: 0 };

      #showBoot(b: NativeBoot) {
        const view = this.#boot;
        if (!view) return;
        const now = performance.now();
        const moved = this.#bootMoved;
        if ((b.bytes ?? 0) !== moved.bytes || b.current !== moved.step || (b.cpu ?? 0) > 0.2) this.#bootMoved = { bytes: b.bytes ?? 0, step: b.current, at: now };
        // Android already running (this screen was mounted again, for another state): only the drawing is left.
        const drawing = b.ready && !b.failed
          ? drawingOf(clientFor(this.#rendererUrl()).requests, Math.max(this.#bootSince, b.since), now) : undefined;
        const url = this.#rendererUrl();
        const scene = bootScene(b, drawing, now, {
          platform: this.getAttribute('platform') === 'ios' ? 'ios' : 'android',
          app: this.#isApp(),
          place: /^wss?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/i.test(url) ? 'computer' : 'server',
          command: LOCAL_RENDERER_COMMAND,
          online: navigator.onLine !== false,
          // Known only from a renderer that says how busy it is, or while its download is under way: one that is over
          // moves no more, however hard the phone works.
          ...(b.cpu != null || (b.bytes != null && phaseOf(b.steps[b.current].id) === 'ready' && b.bytes < (b.total ?? Infinity)) || navigator.onLine === false ? { idleSince: this.#bootMoved.at } : {}),
        });
        view.show(scene, () => bootLog(b, drawing, now));
      }

      disconnectedCallback() {
        if (this.#sound) void this.#setSound(false);
        clearTimeout(this.#reshaping?.timer);
        this.#reshaping?.tide.el.remove();
        this.#reshaping = undefined;
        this.toggleAttribute('data-motu-tide', false);
        this.#appReopenOff?.();
        this.#appReopenOff = undefined;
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
        this.#boot?.end(automated() || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
        this.#boot = undefined;
        this.removeAttribute('data-motu-booting');
        // LIVE IS THE DEFAULT for a person, on every renderer: it is what scrolls, flings and animates,
        // and a streamed phone is now quick enough that the settled frames have nothing left to offer
        // them. A check keeps the settled screen (deterministic: a flow's `click` is a settled tap). On a
        // renderer process the live phone is one person's: when someone else holds it, this page says so
        // and stays settled — it never takes it from them.
        const client = clientFor(this.#rendererUrl());
        if (!client.recorded && (!client.canStream || !automated())) this.#setLive(true);
      }

      get live() {
        return this.#live;
      }

      #handled = false;
      get handled() {
        return this.#handled;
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
      #events: Array<{ at: Date; text: string; kind: string; action?: NativeNote['action']; detail?: string }> = [];

      note(n: NativeNote) {
        this.#say(n.text, n.kind ?? 'note', n.action, n.detail);
      }
      #eventsList?: HTMLOListElement;
      #eventsCount?: HTMLElement;
      /** What happened since the sheet was last open: the menu's number. */
      #unseen = 0;
      #sheetToggle?: HTMLButtonElement;

      /** The panel as a bottom sheet (immersive): up, with the way out in the hand; down, focus back where it came from. */
      #showSheet(up: boolean) {
        if (up === this.hasAttribute('data-motu-sheet')) return;
        this.toggleAttribute('data-motu-sheet', up);
        this.#sheetToggle?.setAttribute('aria-expanded', String(up));
        this.#eventsPanel?.style.removeProperty('--pulled');
        this.#renderEvents();
        if (up) this.#eventsPanel?.focus({ preventScroll: true });
        else if (this.#immersive) this.#sheetToggle?.focus({ preventScroll: true });
      }

      /** The sheet's top: whose app, the way out, and what a thumb pulls down. */
      #sheetGrip(sheet: HTMLElement, icon?: string, name?: string): HTMLElement {
        const grip = document.createElement('div');
        grip.className = 'sheet-grip';
        const title = document.createElement('div');
        title.className = 'sheet-title';
        title.textContent = name ?? 'The phone';
        const close = shellButton('sheet-close', 'close', 'Close');
        close.querySelector('.sh-word')!.remove();
        close.addEventListener('click', () => this.#showSheet(false));
        grip.append(appIcon(icon), title, close);
        let from: { id: number; y: number; t: number } | null = null;
        grip.addEventListener('pointerdown', (e) => {
          if ((e.target as Element).closest('button')) return;
          from = { id: e.pointerId, y: e.clientY, t: e.timeStamp };
          grip.setPointerCapture(e.pointerId);
          sheet.toggleAttribute('data-pulling', true);
        });
        grip.addEventListener('pointermove', (e) => {
          if (from?.id === e.pointerId) sheet.style.setProperty('--pulled', `${Math.max(0, e.clientY - from.y)}px`);
        });
        const lift = (e: PointerEvent) => {
          if (from?.id !== e.pointerId) return;
          const down = e.clientY - from.y, speed = down / Math.max(1, e.timeStamp - from.t);
          from = null;
          sheet.toggleAttribute('data-pulling', false);
          sheet.style.removeProperty('--pulled');
          if (e.type === 'pointerup' && (down > 120 || (down > 24 && speed > 0.5))) this.#showSheet(false);
        };
        grip.addEventListener('pointerup', lift);
        grip.addEventListener('pointercancel', lift);
        return grip;
      }

      #say(text: string, kind: 'toast' | 'share' | 'error' | 'warn' | 'device' | 'note' | 'witness' = 'note', action?: NativeNote['action'], detail?: string) {
        if (!text) return;
        this.#events.unshift({ at: new Date(), text, kind, ...(action ? { action } : {}), ...(detail != null ? { detail } : {}) });
        if (kind !== 'witness') this.#unseen++; // a log's lines are not news
        this.#events.length = Math.min(this.#events.length, 300); // witnesses (a log) can be many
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
          if (e.detail != null) {
            // The line opens on the whole of it: a file as it is now, a log line in full.
            const more = document.createElement('details');
            const line = document.createElement('summary');
            line.textContent = e.text;
            const body = document.createElement('pre');
            body.textContent = e.detail;
            more.append(line, body);
            li.append(time, more);
          } else {
            const what = document.createElement('span');
            what.textContent = e.text;
            li.append(time, what);
          }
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
        const clear = list.parentElement?.querySelector('.events-clear') as HTMLElement | null;
        if (clear) clear.hidden = !this.#events.length;
        if (this.hasAttribute('data-motu-sheet') || !this.#events.length) this.#unseen = 0;
        if (this.#eventsCount) this.#eventsCount.textContent = this.#unseen > 9 ? '9+' : this.#unseen ? String(this.#unseen) : '';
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
      // on top keeps Back, sound, what happened (with the device's setup), and the way out. Entered by itself on a small
      // screen (never under a check), and from the bezel's ⛶ on a larger one.
      #immersive = false;
      #displayBefore?: NativeDisplay;
      #overflowBefore = '';
      #fitTimer = 0;
      #onViewport = () => {
        clearTimeout(this.#fitTimer);
        this.#fitTimer = window.setTimeout(() => { this.#scaleToFit(); this.#fit(); }, 250);
      };

      get immersive() {
        return this.#immersive;
      }

      setImmersive(on: boolean) {
        if (on === this.#immersive) return;
        this.#immersive = on;
        this.toggleAttribute('data-motu-immersive', on);
        this.#showSheet(false);
        // The strip above the bezel has no room over a phone that fills the page: it goes in the sheet.
        if (this.#setup) { if (on) this.#eventsPanel?.querySelector('.sheet-grip')?.after(this.#setup); else this.#phone?.prepend(this.#setup); }
        const html = document.documentElement;
        const vv = window.visualViewport;
        if (on) {
          this.#displayBefore = this.#displayNow;
          this.#overflowBefore = html.style.overflow;
          html.style.overflow = 'hidden';
          (vv ?? window).addEventListener('resize', this.#onViewport);
          this.#scaleToFit();
          this.#fit();
        } else {
          html.style.overflow = this.#overflowBefore;
          (vv ?? window).removeEventListener('resize', this.#onViewport);
          this.#scaleToFit();
          // The display it had — or, entered before one was known (a small screen, at mount), the page's own.
          const d = this.#displayBefore;
          if (!d) void this.display(pageDisplay());
          else if (d.width !== this.#displayNow?.width || d.height !== this.#displayNow?.height) void this.display({ width: d.width, height: d.height });
        }
      }

      /**
       * A renderer may keep its own display whatever the page asks for (the iOS ones draw one iPhone). Larger
       * than the viewport, its screen is drawn smaller, whole and in its own proportions; one that took the
       * size asked for is not scaled.
       */
      #scale = 1;
      #scaleToFit() {
        const screen = this.#screen;
        if (!screen) return;
        let scale = 1;
        let left = 0;
        if (this.#immersive) {
          const bar = this.shadowRoot?.querySelector('.bar') as HTMLElement | null;
          const vv = window.visualViewport;
          const width = vv?.width ?? window.innerWidth;
          const height = (vv?.height ?? window.innerHeight) - (bar?.offsetHeight ?? 52);
          const w = parseFloat(screen.style.width);
          const h = parseFloat(screen.style.height);
          const fits = Math.min(width / w, height / h);
          // Within 2%, a viewport between two sizes: not worth resampling the picture for.
          if (fits > 0 && fits < 0.98) {
            scale = fits;
            left = Math.max(0, (width - w * scale) / 2);
          }
        }
        this.#scale = scale;
        screen.style.transformOrigin = scale === 1 ? '' : '0 0';
        screen.style.transform = scale === 1 ? '' : `scale(${scale})`;
        screen.style.marginLeft = scale === 1 ? '' : `${left}px`;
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
      /** The strip above the bezel, and its two homes: the phone's column, or the bottom sheet (immersive). */
      #setup?: HTMLElement;
      #phone?: HTMLElement;
      #eventsPanel?: HTMLElement;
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
        const r = await this.#whileWorking(this.#send({ type: 'display', ...size }));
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
        const d = this.#reshaping?.next ?? this.#reshaping?.to ?? this.#displayNow;
        return d ? this.#reshape({ width: d.height, height: d.width }) : Promise.resolve(undefined);
      }

      // ---- THE PHONE IN ANOTHER SHAPE (turned, or another size), under the tide (tide.ts). Never under a
      // check, whose pictures must not depend on time, nor for a person who asked for less motion: the screen
      // then changes when its picture comes.
      #reshaping?: Reshaping;

      async #reshape(to: Size): Promise<NativeDisplay | undefined> {
        const under = this.#reshaping;
        // One at a time: what is asked for meanwhile comes after, unless it is what is coming.
        if (under) { under.next = sameSize(to, under.to) ? undefined : to; return this.#displayNow; }
        const mine = this.#tideIn(to);
        // The app may keep this thread once asked: the phone has its shape first.
        if (mine) await mine.tide.over;
        if (mine && this.#reshaping !== mine) return this.#displayNow;
        const now = await this.display(to);
        if (mine && this.#reshaping === mine) {
          mine.answered = true;
          // Refused, or a renderer that keeps its own display: the last picture is already the right one.
          if (!now || sameSize(now, mine.shown)) this.#tideOut();
          else mine.timer = window.setTimeout(() => this.#tideOut(), 15000);
        }
        return now;
      }

      #tideIn(to: Size): Reshaping | undefined {
        const screen = this.#screen;
        if (!screen || this.#boot || automated() || sameSize(to, this.#displayNow)) return undefined;
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
        const w = screen.offsetWidth, h = screen.offsetHeight;
        // What the screen shows now, kept for when its canvases hold the next picture.
        const still = document.createElement('canvas');
        still.width = Math.round(w * this.#density);
        still.height = Math.round(h * this.#density);
        Object.assign(still.style, { width: `${w}px`, height: `${h}px` });
        const g = still.getContext('2d')!;
        g.scale(this.#density, this.#density);
        for (const f of screen.querySelectorAll<HTMLImageElement | HTMLCanvasElement>('.frame')) {
          if (f.hidden || !(f instanceof HTMLImageElement ? f.naturalWidth : f.width)) continue;
          g.drawImage(f, f.offsetLeft, f.offsetTop, f.offsetWidth, f.offsetHeight);
        }
        const turns = (w < h) !== (to.width < to.height);
        const say = `Fitting the app to ${to.width}×${to.height}`;
        const tide = new Tide(still, say, turns ? (w < h ? 5 : -5) : 0);
        screen.append(tide.el);
        if (this.#said) this.#said.textContent = say;
        this.toggleAttribute('data-motu-tide', true);
        this.#morph(to, TIDE_IN_MS);
        return (this.#reshaping = { tide, to, shown: { width: w, height: h }, answered: false, timer: 0 });
      }

      /** The screen from the shape it has to [to], the bezel and what is beside it following. */
      #morph(to: Size, ms: number) {
        const screen = this.#screen!;
        const shape = () => ({ width: `${screen.offsetWidth}px`, height: `${screen.offsetHeight}px`, marginLeft: screen.style.marginLeft || '0px', transform: `scale(${this.#scale})`, transformOrigin: '0 0' });
        const from = shape();
        screen.style.width = `${to.width}px`;
        screen.style.height = `${to.height}px`;
        this.#scaleToFit();
        screen.animate([from, shape()], { duration: ms, easing: 'cubic-bezier(.4, 0, .2, 1)' });
      }

      /** The app's picture of the new shape is there, or none will come. */
      #tideOut() {
        const r = this.#reshaping;
        if (!r) return;
        this.#reshaping = undefined;
        clearTimeout(r.timer);
        const screen = this.#screen!;
        if (!sameSize(r.shown, { width: screen.offsetWidth, height: screen.offsetHeight })) this.#morph(r.shown, OUT_MORPH_MS);
        void r.tide.out().then(() => {
          if (!this.#reshaping) this.toggleAttribute('data-motu-tide', false);
          if (r.next && this.isConnected && !this.#reshaping) void this.#reshape(r.next);
        });
      }

      /** The screen's size in CSS pixels, from the picture just shown. */
      #sized(width: number, height: number) {
        const r = this.#reshaping, size = { width, height };
        if (r) {
          r.shown = size;
          // A last picture of the shape it leaves: the phone does not go back for it.
          if (!sameSize(size, r.to) && !(r.answered && sameSize(size, this.#displayNow))) return;
        }
        this.#screen!.style.width = `${width}px`;
        this.#screen!.style.height = `${height}px`;
        this.#scaleToFit();
        if (r) this.#tideOut();
      }

      register(slot: string, holder: HTMLElement | null, refresh?: () => void) {
        if (holder) this.#holders.set(slot, holder);
        else this.#holders.delete(slot);
        if (holder && refresh) this.#refresh.set(slot, refresh);
        else this.#refresh.delete(slot);
      }

      // ---- LIVE. On for a person from the first frame, with no switch: off, almost nothing of the app
      // answers. Off for the region's checks, which drive this screen through its readable nodes (a flow's
      // `click` is a settled tap), deterministic; and while someone else holds a renderer process's one
      // live phone (#lostLive). Live, the pointer on the screen is the app's FINGER — touchscreen MotionEvents,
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
      #appReopenOff?: () => void;
      /** This screen's renderer: the page's, started from the snapshot this screen names (nativeApp({ snapshot })). */
      #rendererUrl(): string {
        const url = withSnapshot(rendererUrl(), this.getAttribute('snapshot'));
        return this.#isApp() ? withSession(url, this.#session) : url;
      }
      /** This page's own app process, for as long as the page lives (withSession). */
      #session = Math.random().toString(36).slice(2, 10);
      #canvas?: HTMLCanvasElement;
      /**
       * A live picture from a renderer in this browser (see `#showPicture`): the GPU's own bitmap, handed
       * to this canvas as it is — no copy, and nothing drawn on the thread the renderer also needs.
       */
      #picture?: HTMLCanvasElement;
      #pictureSize = '';
      #drawn: Promise<void> = Promise.resolve();
      /**
       * The SurfaceView layers this page composites (a renderer in this browser that hands them over: see
       * `LiveLayer`), by id: each its own canvas, under the window's picture (seen through its hole) or over it,
       * placed where the last tick put it. A game's frames reach them as its GL thread posts them, without a tick.
       */
      #layers = new Map<number, { canvas: HTMLCanvasElement; place?: LayerPlace }>();

      #layerCanvas(id: number, above: boolean): HTMLCanvasElement {
        const had = this.#layers.get(id);
        if (had) return had.canvas;
        const canvas = document.createElement('canvas');
        canvas.className = 'frame layer';
        canvas.setAttribute('aria-hidden', 'true');
        canvas.hidden = true;
        this.#layers.set(id, { canvas });
        this.#stackLayer(canvas, above);
        return canvas;
      }

      /** Under: between the settled picture and the window's live pictures. Over: above them all. */
      #stackLayer(canvas: HTMLCanvasElement, above: boolean) {
        if (above) (this.#picture ?? this.#canvas ?? this.#lastUnder() ?? this.#img!).after(canvas);
        else (this.#lastUnder() ?? this.#img!).after(canvas);
        canvas.dataset.above = String(above);
      }

      #lastUnder(): HTMLCanvasElement | undefined {
        let last: HTMLCanvasElement | undefined;
        for (const { canvas } of this.#layers.values()) if (canvas.dataset.above === 'false' && canvas.isConnected) last = canvas;
        return last;
      }

      #showLayer(l: LiveLayer) {
        if (!this.#live || !this.#screen) { l.bitmap.close(); return; }
        const canvas = this.#layerCanvas(l.id, this.#layers.get(l.id)?.place?.above ?? false);
        const shown = canvas.getContext('bitmaprenderer');
        if (!shown) { l.bitmap.close(); return; }
        shown.transferFromImageBitmap(l.bitmap);
        canvas.hidden = !this.#layers.get(l.id)?.place;
      }

      /** Where the tick put each layer (none: the window has none any more, or composites them itself). */
      #placeLayers(places: LayerPlace[] | undefined) {
        const seen = new Set<number>();
        for (const p of places ?? []) {
          seen.add(p.id);
          const canvas = this.#layerCanvas(p.id, p.above);
          const entry = this.#layers.get(p.id)!;
          if (entry.place?.above !== p.above) this.#stackLayer(canvas, p.above);
          entry.place = p;
          const d = this.#density || 1;
          Object.assign(canvas.style, { left: `${p.x / d}px`, top: `${p.y / d}px`, width: `${p.width / d}px`, height: `${p.height / d}px` });
        }
        for (const [id, { canvas }] of this.#layers) if (!seen.has(id)) { canvas.remove(); this.#layers.delete(id); }
      }

      #hideLayers() {
        for (const { canvas } of this.#layers.values()) canvas.remove();
        this.#layers.clear();
      }

      #setLive(on: boolean) {
        this.#live = on;
        if (!on) this.#hideLayers();
        this.toggleAttribute('data-motu-live', on);
        if (on) {
          if (this.#retakeButton) this.#retakeButton.hidden = true;
          this.#say('');
          this.#client ??= clientFor(this.#rendererUrl());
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

      /** Someone else has the renderer's one live phone: settled frames here, and a button to ask for it again. */
      #lostLive(why: string) {
        this.#setLive(false);
        if (this.#retakeButton) this.#retakeButton.hidden = false;
        this.#say(why, 'error');
      }

      #anySlot(): string | undefined {
        return this.#holders.keys().next().value;
      }

      /**
       * One request after the last, in order. A function is called when its turn comes, so what was
       * coalesced while it waited (moves, wheel turns) goes in it; null sends nothing.
       */
      #send(msg: Record<string, unknown> | (() => Record<string, unknown> | null), unanswered = false): Promise<Terminal | null> {
        this.#client ??= clientFor(this.#rendererUrl());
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
          // in-browser renderer is ticked from this page, one request at a time, as before — but for a
          // request the caller lets go `unanswered` (a move ahead of its tick): the renderer still takes
          // them in order, and the next need not wait a round trip.
          if (!client.canStream && !unanswered) return answer;
        });
        this.#chain = turn.catch(() => null);
        return turn.then(() => answer);
      }

      #toWindow(e: PointerEvent | WheelEvent) {
        const b = this.#screen!.getBoundingClientRect();
        // Screen pixels a CSS px: the density, less what #scaleToFit drew the screen smaller by.
        const d = this.#density / this.#scale;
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

      /** The system the screen's app is written for. */
      #systemName() {
        return this.getAttribute('platform') === 'ios' ? 'iOS' : 'Android';
      }

      #showHealth(h: NativeHealth) {
        const el = this.#health;
        if (!el) return;
        const was = el.dataset.state ?? 'ok';
        el.dataset.state = h.state;
        // Before the first picture, the screen's own view says it, step by step (#showBoot).
        el.hidden = h.state === 'ok' || (!!this.#boot && (h.state === 'stuck' || h.state === 'stopped'));
        if (h.state === 'resting') {
          el.textContent = 'This page was hidden: it let go of the renderer, and takes it back when shown.';
        } else if (h.state === 'lost') {
          el.textContent = 'Lost the connection to the renderer — reconnecting…';
          if (was !== 'lost') this.#say('Lost the connection to the renderer; reconnecting', 'error');
        } else if (h.state === 'stopped') {
          el.textContent = `${this.#systemName()} stopped in this browser${h.busy ? `: ${h.busy.slice(0, 200)}` : ''}. Reload the page to start it again.`;
          if (was !== 'stopped') this.#say(`${this.#systemName()} stopped in this browser`, 'error');
        } else if (h.state === 'loading') {
          el.textContent = 'Loading a part of the app this page did not have yet…';
        } else if (h.state === 'stuck') {
          el.textContent = `The renderer has been on “${h.busy}” for ${Math.round((h.ms ?? 0) / 1000)} s without answering: it is stuck. `
            + ((this.shadowRoot?.querySelectorAll('.where option:enabled').length ?? 0) > 1 ? 'Restart it, or choose another place for it to run.' : 'It needs restarting.');
          if (was !== 'stuck') this.#say(`The renderer is stuck on “${h.busy}”`, 'error');
        } else if (was !== 'ok' && was !== 'loading') {
          this.#say('The renderer answers again');
        }
      }

      #finger(phase: string, at: Record<string, unknown>) {
        this.#handled = true;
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
        // A renderer this page ticks (in the browser, one request at a time) takes the move with the next
        // frame (#run): a move sent at once had another queued behind it while the first was handled, two
        // requests a frame where one does, and on a phone each costs as much as half a frame.
        if (waiting || (this.#looping && !this.#streaming)) return;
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
              this.#lostLive('Another page took the live phone after this one sat idle. “Take the phone back” asks for it again.');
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
            const other = [this.#places.has('local') && '"This computer"', renderers().browser && '"In this browser"'].filter(Boolean);
            this.#lostLive(other.length
              ? `Someone else is using the live phone on the server, so this one shows settled frames (taps work, scrolling does not). Switch to ${other.join(' or ')} to use your own.`
              : 'Someone else is using the live phone on this renderer, so this one shows settled frames (taps work, scrolling does not). “Take the phone back” asks for it again.');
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
       * Where Android runs, when the lagoon offers a choice: a renderer process (fast, one person at a time),
       * one on this computer (`motu renderer`: fast, yours), or this browser (anyone, a long first start).
       * Kept per browser; taking it reloads the page.
       *
       * Only the places that ANSWER are listed. With no renderer process to choose, a note says so instead. This
       * computer is looked at when the browser would not ask the person about it, else when they press the
       * note's button. The place this page is already using stays listed, said to be unavailable: a list
       * that shows another one would lie, and it is where the person picks another.
       */
      #whereItRuns(setup: HTMLElement, field: (label: string, control: HTMLElement) => HTMLElement): void {
        const offered = renderers();
        const { server, local } = offered;
        if (!local) return; // one place only: sealed (this browser), tethered (that machine), or the project's renderer
        const now = renderer();
        const up = new Map<RendererKind, boolean>(offered.browser ? [['browser', true]] : []);
        const where = document.createElement('select');
        where.className = 'where';
        where.setAttribute('part', 'renderer');
        where.setAttribute('aria-label', `Where ${this.#systemName()} runs`);
        where.addEventListener('change', () => chooseRenderer(where.value as RendererKind));
        const runs = field('Runs', where);
        const note = document.createElement('span');
        note.className = 'note';
        note.setAttribute('part', 'renderer-note');
        note.setAttribute('role', 'status');
        const look = document.createElement('button');
        look.type = 'button';
        look.className = 'look';
        look.textContent = 'Look on this computer';
        look.title = `Use a renderer you start in the project (${LOCAL_RENDERER_COMMAND}). The browser may ask you to allow it.`;
        let known = false;
        let looked = false;
        // A row of its own: where it runs, apart from the screen's size and the app started again.
        const places = document.createElement('div');
        places.className = 'places';
        places.append(runs, note, look);
        const show = (): void => {
          this.#places = new Set([...up].filter(([, yes]) => yes).map(([k]) => k));
          const options: HTMLOptionElement[] = [];
          for (const [k, label] of [['server', 'Server'], ['local', 'This computer'], ['browser', 'In this browser']] as const) {
            if (k === 'browser' && offered.browserUnavailable) {
              // The in-browser renderer this app cannot have (it ships native libraries): greyed out with why.
              options.push(Object.assign(new Option(`${label} — not available`, k), { disabled: true, title: offered.browserUnavailable }));
            } else if (up.get(k) || k === now) {
              options.push(new Option(up.get(k) === false ? `${label} — not available` : label, k));
            }
          }
          where.replaceChildren(...options);
          where.value = now;
          where.title = [
            up.get('server') && `Server: ${this.#systemName()} runs on a machine and the frames are streamed.`,
            up.get('local') && `This computer: the renderer you started in the project (${LOCAL_RENDERER_COMMAND}).`,
            offered.browser && `In this browser: ${this.#systemName()} runs here (the first start downloads it).`,
            offered.browserUnavailable && `In this browser — not available: ${offered.browserUnavailable}.`,
          ].filter(Boolean).join(' ');
          runs.hidden = options.length < 2;
          const none = known && !up.get('server') && !up.get('local');
          note.textContent = !none ? ''
            : looked && !up.get('local') ? `Server rendering is not available, and no renderer runs on this computer. To start one, in the project: ${LOCAL_RENDERER_COMMAND}`
            : 'Server rendering is not available.';
          note.hidden = !none;
          look.textContent = looked ? 'Look again' : 'Look on this computer';
          look.hidden = !known || !!up.get('local');
          places.hidden = runs.hidden && note.hidden && look.hidden;
        };
        const lookLocally = async (): Promise<void> => { up.set('local', await answers(local)); };
        look.addEventListener('click', () => {
          look.disabled = true;
          void lookLocally().then(() => { looked = true; look.disabled = false; show(); });
        });
        show();
        setup.prepend(places);
        void Promise.all([
          server && answers(server).then((yes) => { up.set('server', yes); }),
          // Chosen already: this page is connecting there, so asking adds no question.
          now === 'local' ? lookLocally() : mayLookLocally().then((may) => (may ? lookLocally() : undefined)),
        ]).then(() => { known = true; show(); });
      }

      /**
       * Hear the app, or no longer. The AudioContext is made here, in the click: a browser plays sound only
       * once the person asked for it. A renderer process only (an in-browser one sends no binary).
       */
      async #setSound(on: boolean): Promise<void> {
        this.#client ??= clientFor(this.#rendererUrl());
        const client = this.#client;
        if (!on) {
          const was = this.#sound;
          this.#sound = undefined;
          client.onAudio(null);
          was?.reopenOff();
          was?.out.close();
          this.#showSound(false);
          void this.#send({ type: 'audio', on: false });
          return;
        }
        if (!client.canStream) {
          this.#say('Sound needs server rendering: this browser\'s renderer sends none.', 'error');
          return;
        }
        const out = new SoundOut();
        void out.ctx.resume();
        client.onAudio((c) => out.play(c));
        // A renderer that came back holds nobody's sound: ask again.
        const reopenOff = client.onReopen(() => { if (this.#sound?.out === out) void this.#send({ type: 'audio', on: true }); });
        this.#sound = { out, reopenOff };
        this.#showSound(true);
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
          this.#hidePicture();
          this.#pictureSize = '';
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
          this.#sized(f.width / this.#density, f.height / this.#density);
          canvas.hidden = false;
          if (f.keyboard != null && f.keyboard !== this.#keyboardWanted) this.#showKeyboard(f.keyboard);
          client.ack(f.frame);
        }).catch((e) => {
          console.error('motu: live frame', e);
          client.ack(f.frame);
        });
      }

      #showPicture(bitmap: ImageBitmap, width: number, height: number) {
        if (this.#boot) this.#endBoot();
        const canvas = (this.#picture ??= this.#makeCanvas('bitmaprenderer'));
        const shown = canvas.getContext('bitmaprenderer');
        if (!shown) { this.paintFrame(bitmap, width, height, this.#density); return; }
        // The canvas takes the bitmap's size: the element's own size is the screen's, in CSS pixels.
        shown.transferFromImageBitmap(bitmap);
        const size = `${width}x${height}@${this.#density}`;
        if (size !== this.#pictureSize) {
          this.#pictureSize = size;
          this.#sized(width / this.#density, height / this.#density);
        }
        this.removeAttribute('data-motu-redrawing');
        canvas.hidden = false;
      }

      /** Any other picture shown (a settled one, a pushed frame): the live picture is not the screen any more. */
      #hidePicture() {
        if (this.#picture) this.#picture.hidden = true;
      }

      #makeCanvas(kind = '2d') {
        const canvas = document.createElement('canvas');
        canvas.className = 'frame';
        // The live picture's canvas over the others; the 2D one between it and the settled picture.
        // SurfaceView layers composited here go under both (see #stackLayer).
        if (kind === 'bitmaprenderer') (this.#canvas ?? this.#lastUnder() ?? this.#img!).after(canvas);
        else (this.#lastUnder() ?? this.#img!).after(canvas);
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
          // The frames went still: every island reads its readable nodes again, WITHOUT a picture — this
          // screen's frames already show the pixels, and a picture is another capture per island.
          if (!this.#fingers.size) for (const refresh of this.#refresh.values()) refresh(false);
        }));
      }

      async #run(waking: boolean) {
        let last = waking && this.#lastTick ? this.#lastTick : performance.now();
        let wake = waking;
        let still = 0;
        // Ticks in a row the renderer said were IDLE (nothing to come without new input, see MotuRenderer's
        // liveFrame): two end the rest period. A renderer that never says so rests the whole ten, as before.
        let idle = 0;
        // The app has started a screen that a coming tick will make, in one long go (its press is shown first).
        let opening = false;
        // A tick's picture that comes after its answer (an in-browser renderer drawing it while this page
        // already sent the next): painted when it comes. A later frame's picture never comes first.
        this.#client ??= clientFor(this.#rendererUrl());
        this.#client.onPicture((p) => {
          if (!this.#live) { p.bitmap.close(); return; }
          this.#showPicture(p.bitmap, p.width, p.height);
        });
        this.#client.onLayer((l) => this.#showLayer(l));
        while (this.#live && (this.#fingers.size > 0 || (still < 10 && idle < 2))) {
          // In step with the display, unless this frame is late already: a tick answered in more than a
          // display frame (a renderer in this browser, on a phone) goes again at once, not one frame later.
          if (document.hidden || performance.now() - last < 16) await new Promise(requestAnimationFrame);
          // Where the fingers went since the last frame, in one move ahead of it (see #queueMove), sent
          // without waiting for its answer: the tick behind it is taken in order all the same.
          if (this.#moved.size) {
            const pointers = [...this.#moved.values()];
            this.#moved.clear();
            void this.#send({ type: 'input', action: 'pointer', phase: 'move', pointers, t: this.#moveT }, true);
          }
          const now = performance.now();
          const ticked = this.#send({ type: 'tick', ...(wake ? { dtMs: Math.round(now - last), wake: true } : { dtMs: Math.min(100, Math.round(now - last)) }) });
          const r = await (opening ? this.#whileWorking(ticked) : ticked);
          wake = false;
          last = this.#lastTick = now;
          if (!this.isConnected) break; // this screen went away (another state is shown): nothing to tick
          if (!r || r.type !== 'settled') { console.error(`motu: live tick: ${(r as NrpError | null)?.message}`); break; }
          const t = r as Settled & { animating?: boolean; idle?: boolean; opening?: boolean; wakeInMs?: number; keyboard?: boolean; app?: AppReply; layers?: LayerPlace[] };
          opening = !!t.opening;
          if (t.app) this.#showApp(t.app);
          // A tick that drew nothing (sync -1, a window not laid out yet) keeps the layers where they are.
          if ((t as { sync?: number }).sync !== -1 || t.layers) this.#placeLayers(t.layers);
          this.#wakeIn = t.wakeInMs ?? null;
          if (t.keyboard != null && t.keyboard !== this.#keyboardWanted) this.#showKeyboard(t.keyboard);
          const pic = t.bitmap ?? t.png;
          if (pic) this.paintFrame(pic, t.width ?? 0, t.height ?? 0, this.#density);
          still = t.animating ? 0 : still + 1;
          idle = t.idle && !t.animating ? idle + 1 : 0;
        }
      }

      #lift(id: number, at: Record<string, unknown>, phase: 'up' | 'cancel') {
        if (!this.#fingers.has(id)) return;
        this.#fingers.delete(id);
        if (phase === 'cancel') this.#fingers.clear();
        // A lift KEEPS the move still waiting to go: it is queued ahead of the lift, and it holds where the
        // finger went since the last move sent. Dropping it lost a drag on a renderer that takes one request
        // at a time (in the browser): a 150 px scroll arrived as one 15 px move and a release, and did not
        // scroll. A cancel drops it: nothing it moved should land.
        if (phase === 'cancel') this.#moved.delete(id);
        // A move held for the next frame (#queueMove) goes now, ahead of the lift.
        if (this.#moved.size && this.#looping && !this.#streaming) {
          const pointers = [...this.#moved.values()];
          this.#moved.clear();
          void this.#send({ type: 'input', action: 'pointer', phase: 'move', pointers, t: this.#moveT });
        }
        void this.#finger(phase, { id, ...at });
        this.frames();
      }

      // The KEYBOARD: a hidden text input inside the screen takes the person's typing while the app wants
      // a keyboard (a text field has focus — the tick says so). Text goes to the focused field through its
      // InputConnection, as an IME's would, composition included; Backspace, Enter, Tab, arrows, Escape
      // and shortcuts go as KeyEvents. Nothing here edits text: the app's field does.
      #typed(action: 'key' | 'text', extra: Record<string, unknown>) {
        this.#handled = true;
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
        const downAt = new Map<number, { x: number; y: number }>();
        screen.addEventListener('pointerdown', (e) => downAt.set(e.pointerId, { x: e.clientX, y: e.clientY }));
        screen.addEventListener('pointercancel', (e) => downAt.delete(e.pointerId));
        screen.addEventListener('pointerup', (e) => {
          const down = downAt.get(e.pointerId);
          downAt.delete(e.pointerId);
          if (!this.#live || !this.#keyboardWanted) return;
          const fields = [...this.querySelectorAll('.motu-native__node[data-motu-editable]')].map((n) => n.getBoundingClientRect());
          const then = keyboardAfterLift(e.pointerType, down, { x: e.clientX, y: e.clientY }, fields);
          if (then === 'show') kbd.focus({ preventScroll: true });
          else if (then === 'hide') kbd.blur();
        });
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
          if (this.#boot && !this.#bootTimer) this.#bootTimer = setInterval(() => this.#showBoot(clientFor(this.#rendererUrl()).boot), 500);
          return;
        }
        const root = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = SHELL_CSS + BOOT_CSS + TIDE_CSS + DEVICE_CSS;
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
        const who = appIdentity(this.getAttribute('app') || this.getAttribute('target'), this.getAttribute('platform'));
        const boot = new BootView(who, () => location.reload());
        screen.append(boot.el);
        this.#boot = boot;
        this.toggleAttribute('data-motu-booting', true);
        this.#bootMoved = { bytes: -1, step: -1, at: performance.now() };
        this.#bootSince = performance.now();
        this.#bezel = device;
        if (this.#isApp()) {
          // What the system shows over the app: drawn here, over the frames, never in them.
          const system = document.createElement('div');
          system.className = 'system';
          system.setAttribute('part', 'system');
          system.hidden = true;
          screen.append(system);
          this.#system = new SystemUi(system,
            (m, progress) => void this.#whileWorking(this.#answerWithFiles(m, progress)).then(() => this.frames()),
            () => void this.#whileWorking(this.#appRequest({ action: 'back' })).then(() => this.frames()),
            () => void this.#whileWorking(this.#launchApp(true)));
        }
        // Shown again (a remount for another state): the last frame until this state's own is drawn.
        const before = lastFrames.get(this.getAttribute('target') ?? '');
        if (before) queueMicrotask(() => {
          if (!this.#boot) return; // its own frame came first
          this.#paint(before);
          this.toggleAttribute('data-motu-redrawing', true);
        });
        const retake = shellButton('live retake', 'again', 'Take the phone back');
        retake.setAttribute('part', 'retake');
        retake.title = 'Someone else is using this renderer\'s live phone: ask for it again';
        retake.hidden = true;
        retake.addEventListener('click', () => this.#setLive(true));
        this.#retakeButton = retake;
        const rotate = shellButton('rotate sh-round', 'rotate', 'Rotate the device');
        rotate.setAttribute('part', 'rotate');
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
          void this.#reshape(land ? { width: h, height: w } : { width: w, height: h });
        });
        this.#sizeSelect = size;
        const bar = document.createElement('div');
        bar.className = 'bar';
        // What SETS UP the device — where it runs, its size, the app started again — is the lagoon's, not the
        // phone's: a strip above the bezel, whose own buttons are what a phone has (Back, sound, turning it).
        const setup = document.createElement('div');
        setup.className = 'setup';
        setup.setAttribute('part', 'setup');
        setup.setAttribute('role', 'group');
        setup.setAttribute('aria-label', 'Device setup');
        this.#setup = setup;
        const field = (label: string, control: HTMLElement) => {
          const l = document.createElement('label');
          const word = document.createElement('span');
          word.textContent = label;
          l.append(word, control);
          return l;
        };
        let relaunch: HTMLButtonElement | undefined;
        if (this.#isApp()) {
          // The app's own Back (the system's: the top Activity finishes, its result goes back), and a fresh
          // start in the running renderer — the app's data cleared, no new boot.
          const back = shellButton('live back', 'back', 'Back');
          back.title = 'The system Back: the app decides what it does';
          // On the home screen Back does nothing, as on a phone: there is no app to ask.
          back.addEventListener('click', () => { if (!this.#system?.home) void this.#appRequest({ action: 'back' }).then(() => this.frames()); });
          const again = shellButton('again', 'again', 'Relaunch');
          again.title = this.getAttribute('app-data') === 'kept'
            ? 'Start the app again: its Activities anew, its stored data kept'
            : 'Start the app again as on a fresh install: its stored data cleared';
          again.addEventListener('click', () => void this.#relaunch());
          bar.append(back);
          relaunch = again;
        }
        // Whose app this is, as a phone's own top bar says it (the bar over a phone that fills the page).
        const named = document.createElement('div');
        named.className = 'who';
        named.append(appIcon(who.icon), Object.assign(document.createElement('span'), { className: 'who-name', textContent: who.name ?? '' }));
        bar.append(named);
        const sound = shellButton('live sound', 'muted', 'Sound');
        sound.setAttribute('part', 'sound');
        sound.setAttribute('aria-pressed', 'false');
        // An in-browser renderer sends no sound: a button that can only refuse is not one.
        sound.hidden = !clientFor(this.#rendererUrl()).canStream;
        sound.title = "Hear the app: what it plays, through any of its AudioTracks (OpenSL ES and AAudio's included)";
        sound.addEventListener('click', () => void this.#setSound(!this.#sound));
        this.#soundButton = sound;
        // A recording has the frames a renderer answered: nothing live, no sound, no other display to turn to.
        if (!clientFor(this.#rendererUrl()).recorded) {
          bar.append(sound, retake);
          const sized = field('Screen', size);
          sized.className = 'sized';
          setup.append(sized, rotate);
        }
        this.#whereItRuns(setup, field);
        if (relaunch) setup.append(relaunch);
        // Immersive: in (⛶, on a smaller screen) and out (✕), and what happened, as a bottom sheet.
        const enter = shellButton('immersive-in sh-round', 'fill', 'Fill the screen with the phone');
        enter.title = 'Fill the screen with the phone';
        enter.addEventListener('click', () => this.setImmersive(true));
        const sheet = shellButton('sheet-toggle', 'menu', 'Menu', 'Menu: what happened, the phone, relaunch');
        sheet.setAttribute('aria-expanded', 'false');
        const count = document.createElement('span');
        count.className = 'count';
        sheet.append(count);
        sheet.addEventListener('click', () => this.#showSheet(!this.hasAttribute('data-motu-sheet')));
        this.#sheetToggle = sheet;
        this.#eventsCount = count;
        const out = shellButton('immersive-out', 'close', 'Leave full screen');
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
        events.tabIndex = -1;
        events.setAttribute('part', 'events');
        events.setAttribute('aria-label', 'What happened');
        events.innerHTML = '<div class="events-tabs" role="tablist"><button type="button" class="events-tab" role="tab" aria-selected="true">What happened</button></div>'
          + '<div class="events-pane"><p class="events-empty">Nothing yet. Messages, shares and errors from the app show here.</p><ol class="events-list"></ol><button type="button" class="events-clear" hidden>Clear the list</button></div>';
        events.prepend(this.#sheetGrip(events, who.icon, who.name));
        events.querySelector('.events-clear')!.addEventListener('click', () => { this.#events = []; this.#renderEvents(); });
        if (this.#isApp()) {
          // The PHONE: the knobs a person turns (permissions, location, motion, network, battery, clipboard,
          // other apps) and, beside each, what the app does with it.
          const panel = new DevicePanel(
            (knobs) => void this.#whileWorking(this.#appRequest({ action: 'device', set: knobs })).then(() => this.frames()),
            (key) => void this.#whileWorking(this.#appRequest({ action: 'device', notification: key })).then(() => this.frames()),
            // Only Android's in-browser renderer has the two ways of drawing.
            renderer() === 'browser' && !/[?&]platform=ios\b/.test(rendererUrl()) ? { gpu: gpu(), choose: chooseGpu } : undefined,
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
          // The LAB: the app's own states, actions and facts, live, and what the recipes rely on (lab-ui.ts).
          const labTab = document.createElement('button');
          labTab.type = 'button';
          labTab.className = 'events-tab';
          labTab.setAttribute('role', 'tab');
          labTab.setAttribute('aria-selected', 'false');
          labTab.textContent = 'Lab';
          labTab.title = 'The app\'s lab: its states, actions and facts, entered, fired and read live — and which verbs the recipes rely on';
          tabs.append(labTab);
          const lab = new LabPanel(
            (request) => this.#labRequest(request),
            () => this.#labRecipes(),
            () => void this.#appRequest({ action: 'state' }).then(() => this.frames()),
          );
          const labPane = document.createElement('div');
          labPane.className = 'events-pane';
          labPane.setAttribute('part', 'lab');
          labPane.hidden = true;
          labPane.append(lab.el);
          events.append(labPane);
          let labRead = false;
          const list = events.querySelector('.events-pane') as HTMLElement;
          const pick = (on: 'happened' | 'phone' | 'lab') => {
            happened.setAttribute('aria-selected', String(on === 'happened'));
            phone.setAttribute('aria-selected', String(on === 'phone'));
            labTab.setAttribute('aria-selected', String(on === 'lab'));
            list.hidden = on !== 'happened';
            pane.hidden = on !== 'phone';
            labPane.hidden = on !== 'lab';
            if (on === 'lab' && !labRead) { labRead = true; void lab.load(); }
          };
          happened.addEventListener('click', () => pick('happened'));
          phone.addEventListener('click', () => pick('phone'));
          labTab.addEventListener('click', () => pick('lab'));
        }
        this.#eventsList = events.querySelector('.events-list') as HTMLOListElement;
        this.#renderEvents();
        clientFor(this.#rendererUrl()).onDisplay((d) => this.#showDisplay(d));
        const client = clientFor(this.#rendererUrl());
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
        const phone = document.createElement('div');
        phone.className = 'phone';
        phone.append(setup, device);
        this.#phone = phone;
        this.#eventsPanel = events;
        // Behind the sheet: a tap on the phone closes it.
        const scrim = document.createElement('div');
        scrim.className = 'scrim';
        scrim.addEventListener('click', () => this.#showSheet(false));
        stage.append(phone, scrim, events);
        root.append(style, stage);
        this.#img = img;
        this.#screen = screen;
        this.dataset.motuNativeScreen = this.getAttribute('target') ?? '';
        this.#wire(screen);
        this.#setLive(false);
        if (!automated() && window.matchMedia?.(SMALL_SCREEN).matches && !document.querySelector('[data-motu-immersive]')) this.setImmersive(true);
        this.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !this.#immersive) return; if (this.hasAttribute('data-motu-sheet')) this.#showSheet(false); else this.setImmersive(false); });
        if (this.#isApp()) {
          ensureStyle();
          // Read again once live frames go still (its nodes), and after a display change (its picture too).
          this.#refresh.set('app', (pictured = true) => void this.#appRequest({ action: 'state' }, pictured));
          // Connected again (the page was hidden, or the renderer restarted): a NEW renderer runs no app
          // yet, and the screen launches it as it did when the page opened; the same renderer is read again.
          this.#appReopenOff?.();
          this.#appReopenOff = (this.#client ??= clientFor(this.#rendererUrl())).onReopen(() => {
            if (this.#relaunching) return; // moved on purpose: #relaunch launches it
            void this.#appRequest({ action: 'state' }).then((r) => { if (!r?.activity) void this.#launchApp(); });
          });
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

      /**
       * Relaunch: the app started again in a renderer of its OWN — a new session, so a hub gives this page
       * another process (the spare), as a phone's app killed and opened again; an app that ran cannot be
       * put back in the process it ran in (its statics, its native libraries). A renderer alone (no hub)
       * ignores the session: the app is launched again where it is, as before.
       */
      #relaunching = false;
      async #relaunch() {
        const client = this.#client ?? clientFor(this.#rendererUrl());
        const before = this.#session;
        this.#session = Math.random().toString(36).slice(2, 10);
        const moved = client.canStream ? client.moveTo(this.#rendererUrl()) : false;
        if (!moved) {
          this.#session = before;
          return this.#launchApp();
        }
        this.#relaunching = true;
        try {
          await this.#whileWorking(moved);
        } catch {
          // Not reachable now: the client keeps looking (its reconnect), and the launch below waits for it.
        } finally {
          this.#relaunching = false;
        }
        return this.#launchApp();
      }

      /** [reopen]: from the home screen, its data as it was left, whatever the page declares for a first launch. */
      #launchApp(reopen = false) {
        this.#say('');
        const activity = this.getAttribute('app') || undefined;
        const fresh = !reopen && this.getAttribute('app-data') !== 'kept';
        const state = reopen ? null : this.getAttribute('app-state');
        return this.#appRequest({ action: 'launch', fresh, ...(activity ? { activity } : {}), ...(state ? { state } : {}) }).then(() => this.frames());
      }

      /** A request to the app's own lab, through this page's renderer (NRP `lab`). */
      async #labRequest(request: Record<string, unknown>): Promise<LabAnswer> {
        const r = (await this.#send({ type: 'lab', request: { id: ++this.#labSeq, ...request } })) as unknown as
          { type: string; answer?: LabAnswer & { error?: { message: string } }; message?: string } | null;
        if (!r) return { ok: false, error: { message: 'the renderer did not answer' } };
        if (r.type === 'error') return { ok: false, error: { message: r.message ?? 'refused' } };
        const a = r.answer;
        if (!a) return { ok: false, error: { message: 'the lab answered nothing' } };
        return a.ok ? a : { ok: false, error: { message: a.error?.message ?? 'refused' } };
      }
      #labSeq = 0;

      /**
       * PLAY A RECIPE on this page's own app: the renderer hub runs it, params and all, through the app's
       * lab on this page's renderer (`/__hub/play`), and the screen shows the app walking there.
       */
      async playRecipe(name: string): Promise<{ ok: boolean; error?: string }> {
        const ws = this.#rendererUrl();
        if (!/^wss?:/i.test(ws)) return { ok: false, error: 'this screen has no renderer process to play a recipe on (a recording, or the in-browser renderer)' };
        const u = new URL(ws);
        u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
        u.pathname = '/__hub/play';
        u.searchParams.set('recipe', name);
        const played = (async () => {
          try {
            const r = await fetch(u.toString(), { method: 'POST' });
            const body = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
            return body.ok ? { ok: true } : { ok: false, error: body.error ?? `the hub answered ${r.status}` };
          } catch (e) {
            return { ok: false, error: `no renderer hub answers here: ${(e as Error).message}` };
          }
        })();
        const result = await this.#whileWorking(played);
        await this.#appRequest({ action: 'state' });
        this.frames();
        return result;
      }

      /** The project's recipes, from the renderer hub serving this app (null: no hub answers here). */
      async #labRecipes(): Promise<LabRecipe[] | { error: string } | null> {
        const ws = this.#rendererUrl();
        if (!/^wss?:/i.test(ws)) return null;
        const u = new URL(ws);
        const app = u.searchParams.get('app');
        u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
        u.pathname = '/__hub/recipes';
        u.search = app ? `?app=${encodeURIComponent(app)}` : '';
        try {
          const r = await fetch(u.toString());
          const body = (await r.json()) as { recipes?: LabRecipe[]; error?: string };
          return body.recipes ?? { error: body.error ?? `HTTP ${r.status}` };
        } catch {
          return null;
        }
      }

      /**
       * A device answer, its picked files (`blob`) first sent in pieces (`app upload`): the renderer writes each to a
       * file the app then reads as a stream, so neither side holds a whole file in one message (a game's archive of
       * hundreds of MB ran the in-browser renderer out of memory as one base64 string).
       */
      async #answerWithFiles(m: Record<string, unknown>, progress?: (sent: number, total: number) => void): Promise<AppReply | null> {
        const files = Array.isArray(m.files) ? (m.files as Record<string, unknown>[]) : [];
        if (!files.some((f) => f.blob instanceof Blob)) return this.#appRequest({ action: 'answer', ...m });
        const total = files.reduce((n, f) => n + (f.blob instanceof Blob ? f.blob.size : 0), 0);
        let sent = 0;
        const out: Record<string, unknown>[] = [];
        for (const f of files) {
          const blob = f.blob;
          if (!(blob instanceof Blob)) { out.push(f); continue; }
          const upload = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
          for (let offset = 0; offset === 0 || offset < blob.size; offset += UPLOAD_PIECE) {
            const data = await base64Of(blob.slice(offset, offset + UPLOAD_PIECE));
            const r = (await this.#send({ type: 'app', action: 'upload', upload, offset, data, last: offset + UPLOAD_PIECE >= blob.size })) as
              AppReply | NrpError | null;
            if (!r || r.type === 'error') {
              this.#showApp(r ?? ({ type: 'error', seq: -1, code: 2, message: `could not send ${String(f.name)}` } as NrpError));
              return null;
            }
            sent += Math.min(UPLOAD_PIECE, blob.size - offset);
            progress?.(sent, total);
          }
          out.push({ name: f.name, type: f.type, size: blob.size, upload });
        }
        return this.#appRequest({ action: 'answer', ...m, files: out });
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
          // Under the last state's dimmed picture the screen would wait for ever: say it over it.
          if (!this.#boot && this.hasAttribute('data-motu-redrawing') && this.#health) {
            this.#health.dataset.state = 'failed';
            this.#health.textContent = `This screen could not be drawn: ${r.message.slice(0, 240)}`;
            this.#health.hidden = false;
          }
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
        const pic = r.bitmap ?? r.png;
        if (pic) this.paintFrame(pic, r.width ?? 0, r.height ?? 0, density);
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
          this.#system.show(r.pending ?? null, r.outside ?? null, r.device?.app ?? this.#devicePanel?.state.app ?? '', r.stack?.length === 0);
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
        // Oldest first, so the newest line ends on top as the panel lists them.
        for (const e of witnessEntries(r.witness)) this.#say(e.text, 'witness', undefined, e.detail);
      }

      #appNode(n: SemanticsNode, density: number) {
        const el = document.createElement(n.clickable ? 'button' : 'span');
        el.className = 'motu-native__node';
        el.textContent = n.text;
        el.dataset.motuNode = String(n.id);
        if (n.role) el.dataset.motuRole = n.role;
        if (n.editable || n.role === 'TextField') el.dataset.motuEditable = '';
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

      paintFrame(png: string | ImageBitmap, width: number, height: number, density: number) {
        if (!this.#img || !this.#screen) this.connectedCallback();
        const key = this.getAttribute('target') ?? '';
        // The frame it replaces is drawn nowhere else any more: its pixels are given back now.
        const was = lastFrames.get(key)?.png;
        if (was && typeof was !== 'string' && was !== png) was.close();
        lastFrames.set(key, { png, width, height, density });
        if (this.#health?.dataset.state === 'failed') { this.#health.dataset.state = 'ok'; this.#health.hidden = true; }
        this.removeAttribute('data-motu-redrawing');
        this.#paint({ png, width, height, density });
      }

      #paint({ png, width, height, density }: { png: string | ImageBitmap; width: number; height: number; density: number }) {
        this.#density = density;
        this.#hidePicture();
        this.#pictureSize = '';
        if (this.#boot) this.#endBoot();
        this.#sized(width / density, height / density);
        if (typeof png !== 'string') {
          // Decoded pixels: drawn on the canvas, over the last PNG, with nothing to decode.
          const canvas = (this.#canvas ??= this.#makeCanvas());
          if (canvas.width !== png.width || canvas.height !== png.height) {
            canvas.width = png.width;
            canvas.height = png.height;
          }
          const g = canvas.getContext('2d')!;
          // A window with SurfaceView layers composited here has holes: what the last picture had there goes.
          if (this.#layers.size) g.clearRect(0, 0, canvas.width, canvas.height);
          g.drawImage(png, 0, 0);
          canvas.hidden = false;
          return;
        }
        this.#hideLayers(); // a settled frame is the whole screen, its layers drawn in it
        this.#img!.src = `data:image/png;base64,${png}`;
        // A settled frame is the whole screen; the live canvas keeps what was pushed, for the next push.
        if (this.#canvas) this.#canvas.hidden = true;
      }
    },
  );
}

const STYLE_ID = 'motu-native-style';
export function ensureStyle(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  // The overlay text is transparent: the picture is what a person sees, the text is what the DOM reads.
  style.textContent = `
.motu-native { position: relative; display: inline-block; line-height: 0; -webkit-tap-highlight-color: transparent; }
/* Only a wait a person would notice: a quick answer must not blink. */
.motu-native[data-motu-pending] .motu-native__frame { opacity: .85; transition: opacity .2s .4s; }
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
