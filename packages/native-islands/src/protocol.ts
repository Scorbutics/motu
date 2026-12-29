// @motujs/native-islands — The Native Renderer Protocol as the page reads it: what the renderer sends, what a page asks for.
import { defineIsland, elementRoot, ROOT_SLOT_ATTRIBUTE, type ElementRoot, type IslandInstance, type MotuTheme } from '@motujs/core';
import { copied, DEVICE_CSS, DevicePanel, headsUp, SystemUi, systemBars, vibrate, type DeviceNotification, type DeviceOutside, type DevicePending, type DeviceState, type SystemBarsState } from './device-ui.js';


/** NRP v0 messages the renderer sends (see packages/android/renderer/dev/motu/android/Protocol.kt). */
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
  /** A text field a person can type in, when the renderer says so (a View one has the role `TextField`). */
  editable?: boolean;
  /** [left, top, width, height] in device pixels, relative to the slot. */
  bounds: [number, number, number, number];
}
export interface Settled {
  type: 'settled';
  seq: number;
  slot: string;
  png?: string;
  pngSha256?: string;
  /**
   * The picture, decoded already, in place of `png`: what a renderer running in this browser sends when
   * asked (FrameSocket). Never on the wire, never in a recording.
   */
  bitmap?: ImageBitmap;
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
  /** What the app did since the last answer, beyond its frame (see [NativeWitness]). */
  witness?: NativeWitness;
}

/**
 * WITNESSES: what the app did while a request was answered, read where its platform puts it — never from
 * the app's own code. A renderer reports what it can see (the Android one: its `android.util.Log`, its
 * data folder, the SQLite files there, the addresses its connections asked for); a recording keeps them
 * with the answer, so a replayed lagoon shows them too.
 */
export interface NativeWitness {
  logs?: { level: string; tag: string; text: string }[];
  /** Lines past the ones carried. */
  logsMore?: number;
  /** Relative to the app's data folder; `text`: a small text file as it is now. */
  files?: { path: string; change: 'created' | 'changed' | 'removed'; bytes?: number; text?: string }[];
  /** A table whose row count moved, in a database that changed. */
  db?: { file: string; table: string; rows: number | null; was: number | null }[];
  network?: { url: string; method?: string }[];
}

/** One witness, as a line a person reads in the device's panel. */
export function witnessLines(w: NativeWitness | undefined): string[] {
  return witnessEntries(w).map((e) => e.text);
}

const LINE = 160;

/**
 * One witness as the panel lists it: a line, and `detail` when there is more to it than fits (a file's
 * text as it is now, a log line past [LINE] characters) — opened from the line.
 */
export function witnessEntries(w: NativeWitness | undefined): { text: string; detail?: string }[] {
  if (!w) return [];
  const out: { text: string; detail?: string }[] = [];
  for (const l of w.logs ?? []) {
    const text = `Log ${l.level}/${l.tag}: ${l.text}`;
    out.push(text.length > LINE ? { text: `${text.slice(0, LINE - 1)}…`, detail: l.text } : { text });
  }
  if (w.logsMore) out.push({ text: `Log: ${w.logsMore} more line(s)` });
  for (const f of w.files ?? []) {
    out.push({ text: `File ${f.change}: ${f.path}${f.bytes != null ? ` (${f.bytes} B)` : ''}`, ...(f.text != null ? { detail: f.text } : {}) });
  }
  for (const d of w.db ?? []) out.push({ text: `Database ${d.file}: ${d.table} ${d.was ?? '—'} → ${d.rows ?? '—'} row(s)` });
  for (const n of w.network ?? []) out.push({ text: `Network: ${n.method ? `${n.method} ` : ''}${n.url}` });
  return out;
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
export type Terminal = Settled | NrpError | { type: 'ready'; seq: number; platform: string; renderer: string; sdk: number; app?: string };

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
  /** What runs in the browser: 'iOS' for a renderer page that says `platform=ios`, else 'Android'. */
  readonly system: 'Android' | 'iOS';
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
  /** How much there is to load in all, when the renderer knows: a whole download, never a part of one. */
  total?: number;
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
export const BROWSER_BOOT: ReadonlyArray<readonly [string, string, number]> = [
  ['opening', 'Opening the renderer', 0.5],
  ['runtime', 'Downloading Java and the app', 1],
  ['jvm', 'Starting Java', 4],
  ['framework', 'Loading the Android framework', 5],
  ['setup', 'Setting up Android', 1],
  ['graphics', 'Loading the graphics runtime', 0.5],
  ['application', 'Creating the application', 8],
  ['activity', 'Launching the activity', 9],
  ['screen', 'Drawing the first screen', 2.5],
];
/** Said instead of the download's label once the page knows Java was kept from another app or visit. */
export const JAVA_KEPT_LABEL = 'Downloading the app (Java is already here)';
/** The same for iOS apps in the browser (a renderer page that says `platform=ios`): one WebAssembly module. */
export const IOS_BROWSER_BOOT: ReadonlyArray<readonly [string, string, number]> = [
  ['opening', 'Opening the renderer', 0.3],
  ['download', 'Downloading the apps', 4],
  ['start', 'Starting the engine', 1],
  ['screen', 'Drawing the first screen', 1],
];
/**
 * A renderer PROCESS's start. A renderer hub that starts one for a page says where it is (`booting`
 * messages, before the renderer answers); a renderer already running passes straight to the screen, the
 * steps between skipped. Weights: a cold PSDK start measured (s).
 */
export const PROCESS_BOOT: ReadonlyArray<readonly [string, string, number]> = [
  ['connecting', 'Connecting to the renderer', 0.3],
  ['build', 'Building the app (Gradle)', 4.6],
  ['android', 'Starting Android (Robolectric)', 5.2],
  ['snapshot', "Restoring the app's data", 0.7],
  ['host', 'Preparing the screen', 1.1],
  ['screen', 'Drawing the first screen', 2.3],
];

/**
 * What a renderer hub says while it starts a page's renderer, before the renderer itself answers: the
 * step under way ([PROCESS_BOOT]'s id), a label for it when there is more to say (which snapshot, how
 * much it restored), or why the start failed.
 */
export interface BootingNotice {
  type: 'booting';
  step?: string;
  label?: string;
  failed?: string;
}

// ---- a native island's contract: its inputs and outputs, as declared

export type NativeInput = string | { readonly name: string; readonly default?: unknown; readonly required?: boolean };
export const inputName = (i: NativeInput) => (typeof i === 'string' ? i : i.name);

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

/**
 * The platform whose renderer draws a native island: Android (a Robolectric sandbox, or the app in the
 * browser) or iOS (the iOS Simulator in CI, or OpenSwiftUI on Linux: swift/). The protocol is the same.
 */
export type NativePlatform = 'android' | 'ios';

export interface NativeElementSpec<C extends NativeContract> {
  tag: string;
  platform: NativePlatform;
  /** Fully qualified function: `<package>.<FileKt>.<function>`, e.g. `dev.example.hello.GroupSummaryKt.GroupSummary`. */
  target: string;
  contract: C;
}
