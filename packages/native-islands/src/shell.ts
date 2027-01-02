// @motujs/native-islands — What is AROUND the phone's screen: its bezel, its top bar, the strip above it and the panel (a bottom sheet on a phone), in motu's own look.
import { MOTU_INK, MOTU_SHADOW, MOTU_SURFACE, MOTU_TYPE, MOTU_WATER } from '@motujs/chrome';

const stroke = (d: string) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** The shell's icons, drawn on the lagoon's own 24 grid: a font's arrows and speakers differ on every device. */
export const ICONS = {
  back: stroke('<path d="M15 5l-7 7 7 7"/>'),
  muted: stroke('<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M17 10l4 4M21 10l-4 4"/>'),
  sound: stroke('<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>'),
  menu: stroke('<path d="M5 7h14M5 12h14M5 17h14"/>'),
  close: stroke('<path d="M6 6l12 12M18 6L6 18"/>'),
  fill: stroke('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  rotate: stroke('<rect x="9" y="3" width="9" height="14" rx="2"/><path d="M4 13a8 8 0 0 0 7 8M4 13l-2 2.5M4 13l2.6 1.8"/>'),
  again: stroke('<path d="M5 12a7 7 0 1 0 2.5-5.4"/><path d="M4 4v4h4"/>'),
} as const;

/** A button of the shell: an icon, and its word where there is room for one (its name in any case). */
export function shellButton(cls: string, icon: keyof typeof ICONS, label: string, name = label): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `sh-btn ${cls}`;
  b.setAttribute('aria-label', name);
  const word = document.createElement('span');
  word.className = 'sh-word';
  word.textContent = label;
  b.innerHTML = ICONS[icon];
  b.append(word);
  return b;
}
/** Another icon on a button made by [shellButton], its word kept. */
export const reicon = (b: HTMLElement, icon: keyof typeof ICONS): void => { b.querySelector('svg')!.outerHTML = ICONS[icon]; };

const { deep, mid, shallow, accent, foam } = MOTU_WATER.mock;
export const SHELL_CSS = `
:host { display: inline-block; line-height: 0; -webkit-tap-highlight-color: transparent;
  --m-font: ${MOTU_TYPE.family}; --m-mono: ${MOTU_TYPE.mono}; --m-primary: var(--motu-primary, ${accent}); --m-deep: var(--motu-primary-deep, #0b5b55);
  --m-water-deep: var(--motu-water-deep, ${deep}); --m-water-mid: var(--motu-water-mid, ${mid}); --m-water-shallow: var(--motu-water-shallow, ${shallow}); --m-sky: color-mix(in srgb, var(--m-water-mid) 12%, #fff);
  --m-ink: ${MOTU_INK.body}; --m-muted: ${MOTU_INK.muted}; --m-line: color-mix(in srgb, var(--m-water-deep) 18%, transparent); --m-card: ${MOTU_SURFACE.card}; --m-pale: color-mix(in srgb, var(--m-water-mid) 6%, #fff);
  --m-ok: #15803d; --m-warn: #b45309; --m-bad: #b42318; }
.stage { display: flex; flex-wrap: wrap; align-items: flex-start; line-height: normal; }
.phone { width: min-content; }
.device { position: relative; display: inline-block; width: min-content; margin: 16px; padding: 14px 14px 0; border-radius: 36px; background: var(--m-deep); box-shadow: ${MOTU_SHADOW.panel}; }
.screen { position: relative; overflow: hidden; border-radius: 24px; background: #000; width: 360px; height: 640px; }
.frame { position: absolute; inset: 0; width: 100%; height: 100%; user-select: none; }
/* Nothing is drawn over the picture while the page waits (data-motu-pending): it also reads the app again after
   every tap, once the frames are still, and the whole phone blinked. The bezel's bar says what takes time. */
:host([data-motu-redrawing]) img.frame { opacity: .45; filter: grayscale(.4); transition: opacity .2s; }
:host([data-motu-live]) .screen { touch-action: none; user-select: none; -webkit-user-select: none; }
.kbd { position: absolute; left: 0; top: 0; width: 1px; height: 1px; opacity: 0; border: 0; padding: 0; resize: none; pointer-events: none; }

/* THE BUTTONS: a word beside the icon under the bezel, the icon alone in the top bar. */
.sh-btn { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 40px; height: 40px; padding: 0 14px;
  border: 1px solid rgba(255,255,255,.4); border-radius: 999px; background: transparent; color: #fff; font: 550 14px/1 var(--m-font); white-space: nowrap; cursor: pointer; transition: background-color .15s; }
.sh-btn[hidden] { display: none; }
.sh-btn svg { flex: none; display: block; }
.sh-btn:hover { background: rgba(255,255,255,.12); }
.sh-btn:active { background: rgba(255,255,255,.22); }
.sh-btn:focus-visible { outline: 3px solid ${foam}; outline-offset: 2px; }
.sh-btn[aria-pressed="true"] { background: #fff; border-color: #fff; color: var(--m-deep); }
.sh-round { padding: 0; width: 40px; }
.sh-round .sh-word { display: none; }

.bar { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; align-items: center; min-height: 64px; transition: opacity .15s; }
.who, .immersive-out, .sheet-toggle, .scrim, .sheet-grip { display: none; }
@media (min-width: 901px) { .immersive-in { display: none; } }

/* THE STRIP: what sets the device up, above the phone; in the bottom sheet on a phone. */
.setup { box-sizing: border-box; display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; margin: 16px 16px 0; padding: 8px 10px 8px 14px; border-radius: 18px;
  background: linear-gradient(100deg, var(--m-deep), var(--m-primary)); color: #fff; font: 14px/1.45 var(--m-font); }
.setup:empty { display: none; }
.setup label { display: inline-flex; gap: 8px; align-items: center; white-space: nowrap; }
.setup [hidden] { display: none; }
.places { flex: 1 1 100%; display: flex; flex-wrap: wrap; gap: 0 14px; align-items: center; }
.setup .sized { flex: 1 1 0; min-width: 0; }
.setup .sized > span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.setup .note { flex: 1 1 auto; white-space: normal; font-size: 13px; }
.setup .native-code { flex: 1 1 100%; order: 1; margin: 0; padding: 2px 0 4px; font-size: 13px; line-height: 1.4; overflow-wrap: anywhere; }
.setup .look { flex: none; font: inherit; font-size: 13px; color: inherit; background: none; border: 0; padding: 4px 0; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.size, .where { box-sizing: border-box; min-width: 0; max-width: 100%; height: 40px; padding: 0 28px 0 0; border: 0; border-radius: 8px; appearance: none; color: inherit; font: 600 14px/1 var(--m-font); cursor: pointer;
  background: transparent url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23fff' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 10l5 5 5-5'/%3E%3C/svg%3E") no-repeat right 4px center / 18px; }
.size:focus-visible, .where:focus-visible, .setup .look:focus-visible { outline: 3px solid ${foam}; outline-offset: 2px; }
.size option, .where option { color: #111; }

.said { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* THE PANEL beside the phone: what happened, the phone around the app, the app's lab. */
.events { box-sizing: border-box; width: 300px; max-height: 760px; margin: 16px 16px 16px 0; padding: 12px; border: 1px solid var(--m-line); border-radius: 18px;
  background: var(--m-pale); color: var(--m-ink); font: 14px/1.45 var(--m-font); display: flex; flex-direction: column; gap: 12px; overflow: hidden; }
.events:focus { outline: none; }
.events-tabs { flex: none; display: flex; padding: 3px; gap: 2px; border-radius: 999px; background: color-mix(in srgb, var(--m-water-deep) 10%, transparent); }
.events-tab { flex: 1 1 auto; height: 34px; padding: 0 10px; border: 0; border-radius: 999px; background: none; color: var(--m-deep); font: 550 13px/1 var(--m-font); white-space: nowrap; cursor: pointer; }
.events-tab[aria-selected="true"] { background: var(--m-card); font-weight: 650; box-shadow: 0 1px 3px rgba(11,60,64,.2); }
/* One tab alone (an island, not an app) is a heading. */
.events-tabs:has(> :only-child) { background: none; }
.events-tab:only-child { flex: none; padding: 0 3px; background: none; box-shadow: none; }
.events-tab:focus-visible, .events-clear:focus-visible, .events-action:focus-visible { outline: 3px solid var(--m-primary); outline-offset: 1px; }
.events-pane { overflow-y: auto; min-height: 0; overscroll-behavior: contain; }
.events-pane[hidden] { display: none; }
.events-empty { margin: 0; padding: 4px 6px 8px; color: var(--m-muted); }
.events-empty[hidden], .events-clear[hidden] { display: none; }
.events-clear { display: block; margin: 10px auto 2px; padding: 8px 14px; border: 0; background: none; color: var(--m-deep); font: 600 13px/1 var(--m-font); cursor: pointer; }
.events-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.events-list:empty { display: none; }
.events-list li { --dot: #8aa09a; position: relative; display: grid; gap: 2px; padding: 10px 12px 10px 28px; border: 1px solid var(--m-line); border-radius: 12px; background: var(--m-card); overflow-wrap: anywhere; }
.events-list li::before { content: ''; position: absolute; left: 12px; top: 15px; width: 8px; height: 8px; border-radius: 50%; background: var(--dot); }
.events-list li[data-kind="toast"] { --dot: var(--m-primary); }
.events-list li[data-kind="share"] { --dot: ${foam}; }
.events-list li[data-kind="device"] { --dot: #c79a45; }
.events-list li[data-kind="warn"] { --dot: var(--m-warn); }
.events-list li[data-kind="error"] { --dot: var(--m-bad); }
.events-list li[data-kind="witness"] { font: 12px/1.5 var(--m-mono); white-space: pre-wrap; color: var(--m-muted); }
.events-list li summary { cursor: pointer; }
.events-list li details pre { margin: 6px 0 0; max-height: 240px; overflow: auto; font: 12px/1.5 var(--m-mono); white-space: pre-wrap; }
.events-list time { order: 2; color: var(--m-muted); font: 12px/1.4 var(--m-font); font-variant-numeric: tabular-nums; }
.events-action { order: 3; justify-self: start; margin-top: 6px; height: 34px; padding: 0 14px; border: 0; border-radius: 999px; background: var(--m-primary); color: #fff; font: 600 13px/1 var(--m-font); cursor: pointer; }

.toast { position: absolute; left: 50%; bottom: 56px; transform: translateX(-50%); z-index: 3; max-width: 80%;
  padding: 8px 14px; border-radius: 18px; background: rgba(50,50,50,.92); color: #fff; font: 14px/1.4 system-ui, sans-serif;
  text-align: center; pointer-events: none; animation: toast-in .2s ease-out; }
@keyframes toast-in { from { opacity: 0; transform: translate(-50%, 8px); } }
.working { position: absolute; left: 40px; right: 40px; top: 5px; height: 3px; border-radius: 2px; overflow: hidden; background: rgba(255,255,255,.16); pointer-events: none; }
.working[hidden], :host([data-motu-booting]) .working { display: none; }
.working::before { content: ''; position: absolute; inset: 0; width: 35%; border-radius: 2px; background: #e3c893; animation: working-slide 1.1s ease-in-out infinite; }
@keyframes working-slide { from { transform: translateX(-100%); } to { transform: translateX(290%); } }
@media (prefers-reduced-motion: reduce) { .working::before { animation: none; width: 100%; opacity: .7; } }
.health { position: absolute; left: 12px; right: 12px; top: 12px; z-index: 4; padding: 12px 14px; border-radius: 14px; border: 1px solid var(--m-line);
  background: var(--m-card); color: var(--m-ink); font: 14px/1.45 var(--m-font); box-shadow: ${MOTU_SHADOW.panel}; }
.health[hidden] { display: none; }
.health:is([data-state="stuck"], [data-state="stopped"], [data-state="failed"]) { border-color: var(--m-bad); }
.credit { padding: 0 0 14px; font: 12px/1.4 var(--m-font); text-align: center; color: #c4e3de; }
.credit:empty { display: none; }
.credit a { color: inherit; }

/* IMMERSIVE: the phone is the page. A top bar as an app's own, and the panel as a bottom sheet. */
:host([data-motu-immersive]) .device { position: fixed; inset: 0; z-index: 2147483645; margin: 0; padding: 0; border-radius: 0; width: auto; display: flex; flex-direction: column; box-shadow: none; }
:host([data-motu-immersive]) .screen { border-radius: 0; margin: 0 auto; flex: none; }
/* While it opens, the tide fills the whole page: the app's own size, and the margins it may leave, come with it. */
:host([data-motu-immersive][data-motu-booting]) .screen { flex: 1 1 0; min-height: 0; width: 100% !important; height: auto !important; margin: 0 !important; transform: none !important; }
:host([data-motu-immersive]) .bar { order: -1; flex: none; flex-wrap: nowrap; justify-content: flex-start; gap: 2px; box-sizing: border-box; height: 52px; min-height: 0; padding: 0 6px; }
:host([data-motu-immersive]) .sh-btn:not(.retake) { flex: none; width: 44px; height: 44px; padding: 0; border-color: transparent; }
:host([data-motu-immersive]) .bar .sh-btn:not(.retake) .sh-word { display: none; }
:host([data-motu-immersive]) .retake { height: 34px; padding: 0 12px; flex: none; }
:host([data-motu-immersive]) .retake svg { display: none; }
:host([data-motu-immersive]) .who { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: 10px; padding-left: 4px; color: #fff; font: 650 16px/1.2 var(--m-font); }
.who-icon { flex: none; width: 28px; height: 28px; border-radius: 8px; overflow: hidden; }
.who-icon > * { display: block; width: 100%; height: 100%; object-fit: cover; }
.who-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
:host([data-motu-immersive]) .immersive-in, :host([data-motu-immersive]) .setup :is(.rotate, .sized), :host([data-motu-immersive]) .credit { display: none; }
:host([data-motu-immersive]) :is(.immersive-out, .sheet-toggle) { display: inline-flex; }
.sheet-toggle { position: relative; }
.sheet-toggle .count:not(:empty) { position: absolute; right: 1px; top: 3px; min-width: 18px; height: 18px; box-sizing: border-box; padding: 0 5px; border-radius: 999px; background: #e3c893; color: #0b3d5c; font: 700 11px/18px var(--m-font); text-align: center; }
:host([data-motu-immersive]) .working { left: 0; right: 0; top: 49px; border-radius: 0; z-index: 1; background: none; }

:host([data-motu-immersive]) .scrim { position: fixed; inset: 0; z-index: 2147483646; display: block; padding: 0; border: 0; background: rgba(6,42,46,.5); opacity: 0; visibility: hidden; transition: opacity .25s, visibility 0s .25s; }
:host([data-motu-immersive][data-motu-sheet]) .scrim { opacity: 1; visibility: visible; transition: opacity .25s; }
/* One height whatever its tab holds, so nothing jumps under the thumb. */
:host([data-motu-immersive]) .events { position: fixed; left: 0; right: 0; bottom: 0; z-index: 2147483647; width: auto; max-width: 640px; height: min(620px, 76%); max-height: none; margin: 0 auto; padding: 0 16px;
  border: 0; border-radius: 24px 24px 0 0; transform: translateY(102%); visibility: hidden; transition: transform .28s cubic-bezier(.2,.8,.3,1), visibility 0s .28s; }
:host([data-motu-immersive][data-motu-sheet]) .events { transform: translateY(var(--pulled, 0)); visibility: visible; transition: transform .28s cubic-bezier(.2,.8,.3,1); box-shadow: 0 -12px 40px rgba(6,42,46,.3); }
:host([data-motu-immersive]) .events[data-pulling] { transition: none !important; }
:host([data-motu-immersive]) .events-pane { flex: 1 1 0; padding-bottom: max(20px, env(safe-area-inset-bottom)); }
:host([data-motu-immersive]) .events-tab { height: 40px; font-size: 14px; }
:host([data-motu-immersive]) .sheet-grip { flex: none; display: flex; align-items: center; gap: 12px; margin: 0 -16px -4px; padding: 20px 8px 4px 16px; position: relative; touch-action: none; }
.sheet-grip::before { content: ''; position: absolute; left: 50%; top: 8px; width: 40px; height: 4px; margin-left: -20px; border-radius: 2px; background: rgba(11,91,85,.28); }
.sheet-grip .who-icon { width: 36px; height: 36px; border-radius: 10px; }
.sheet-title { flex: 1 1 0; min-width: 0; font: 650 17px/1.25 var(--m-font); }
:host([data-motu-immersive]) .events .sh-btn { color: var(--m-deep); }
.events .sh-btn:hover { background: rgba(11,111,104,.08); }
.events .sh-btn:active { background: rgba(11,111,104,.16); }
:host([data-motu-immersive]) .setup { flex: none; margin: 0; padding: 0; border-radius: 0; background: none; color: var(--m-ink); }
:host([data-motu-immersive]) .places > label { flex: 1 1 auto; justify-content: space-between; }
:host([data-motu-immersive]) .setup .note { color: var(--m-muted); }
:host([data-motu-immersive]) .setup .where { padding-left: 14px; padding-right: 34px; border: 1px solid var(--m-line); border-radius: 999px; background-color: var(--m-card); background-position: right 10px center;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23555' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 10l5 5 5-5'/%3E%3C/svg%3E"); }
/* Relaunch says what it does: it is the sheet's one action. */
:host([data-motu-immersive]) .setup .again { order: -1; width: auto; flex: 1 1 100%; padding: 0 16px; border: 1px solid var(--m-line); background: var(--m-card); font-weight: 600; font-size: 15px; }
/* A phone in the hand is not where a project's renderer runs. */
@media (pointer: coarse) { :host([data-motu-immersive]) .setup .look { display: none; } }
@media (prefers-reduced-motion: reduce) { :host([data-motu-immersive]) :is(.events, .scrim) { transition: none !important; } }

/* THE KNOBS (device-ui.ts) and THE LAB (lab-ui.ts), both in the panel. */
.dev, .lab, .lab-body { display: grid; gap: 10px; }
.dev-sec { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 14px; border: 1px solid var(--m-line); border-radius: 14px; background: var(--m-card); }
.dev-h { margin: 0; display: flex; align-items: center; justify-content: space-between; font: 650 15px/1.3 var(--m-font); }
.dev-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.dev-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
/* A yes or no is a switch, its name first, across the card. */
.dev-check { display: flex; flex-direction: row-reverse; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; width: 100%; cursor: pointer; }
.dev-check input { flex: none; box-sizing: border-box; width: 44px; height: 26px; margin: 0; padding: 3px; border-radius: 999px; appearance: none; background: #8aa09a; cursor: pointer; transition: background-color .15s; }
.dev-check input::before { content: ''; display: block; width: 20px; height: 20px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform .15s; }
.dev-check input:checked { background: var(--m-primary); }
.dev-check input:checked::before { transform: translateX(18px); }
.dev-num, .dev-text, .dev select, .lab select, .lab input { box-sizing: border-box; min-width: 0; height: 40px; padding: 0 12px; border: 1px solid color-mix(in srgb, var(--m-deep) 35%, transparent); border-radius: 10px; background: #fff; color: var(--m-ink); font: 14px/1.4 var(--m-font); color-scheme: light; }
.dev-num { flex: 1 1 100px; width: 100px; }
.dev-text { width: 100%; }
:is(.dev, .lab) select { padding-right: 34px; appearance: none; background: #fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23555' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 10l5 5 5-5'/%3E%3C/svg%3E") no-repeat right 10px center / 18px; }
textarea.dev-text { height: auto; padding: 10px 12px; resize: vertical; }
/* iOS zooms the page into a field whose letters are smaller than this. */
@media (pointer: coarse) { .dev-num, .dev-text, .dev select, .lab select, .lab input { height: 44px; font-size: 16px; } .dev-btn { height: 40px !important; } }
.dev-btn { height: 34px; padding: 0 14px; border: 1px solid rgba(11,91,85,.35); border-radius: 999px; background: transparent; color: var(--m-deep); font: 600 13px/1 var(--m-font); cursor: pointer; }
.dev-btn:hover { background: rgba(11,111,104,.08); }
.dev-btn:disabled { opacity: .5; cursor: default; }
:is(.dev, .lab) :is(input, select, textarea, button):focus-visible { outline: 3px solid var(--m-primary); outline-offset: 1px; }
.dev-witness { margin: 0; color: var(--m-muted); font-size: 13px; overflow-wrap: anywhere; }
.dev-witness:empty, .dev-body:empty { display: none; }
.dev-slider { display: grid; grid-template-columns: 1fr auto; gap: 4px 10px; font-size: 14px; }
.dev-slider input { grid-column: 1 / -1; order: 1; width: 100%; height: 28px; margin: 0; accent-color: var(--m-primary); }
.dev-out { color: var(--m-muted); font-variant-numeric: tabular-nums; }
.dev-phone { justify-self: center; box-sizing: border-box; width: 34px; height: 60px; margin: 4px 0; border: 3px solid var(--m-deep); border-radius: 8px; background: linear-gradient(var(--m-water-shallow), var(--m-water-deep)); transition: transform .2s; }
.dev-seg { display: flex; padding: 3px; gap: 2px; border-radius: 999px; background: color-mix(in srgb, var(--m-water-deep) 10%, transparent); }
.dev-seg-b { flex: 1 1 0; height: 34px; padding: 0 8px; border: 0; border-radius: 999px; background: none; color: var(--m-deep); font: 550 13px/1 var(--m-font); cursor: pointer; }
.dev-seg-b[aria-checked="true"] { background: var(--m-primary); color: #fff; }
.dev-perm { display: grid; gap: 4px; }
.dev-perm-name { font-size: 13px; overflow-wrap: anywhere; }
.dev-perm select { width: 100%; }
.dev-note { display: grid; gap: 2px; padding: 10px 12px; border-radius: 10px; background: var(--m-pale); }
.dev-note .dev-btn { justify-self: start; margin-top: 6px; }
.dev-note small { color: var(--m-muted); font-size: 12px; }
.lab-head { display: flex; gap: 10px; align-items: center; justify-content: space-between; }
.lab-status { margin: 0; font-size: 13px; color: var(--m-muted); }
.lab-row { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; }
.lab-verb > .lab-row > .dev-btn { margin-left: auto; }
.lab .dev-btn { flex: none; white-space: nowrap; }
.lab-name { font: 13px/1.4 var(--m-mono); overflow-wrap: anywhere; }
.lab-type, .lab-used { color: var(--m-muted); font-size: 12px; }
.lab-mark { font-weight: 700; color: var(--m-warn); }
.lab-mark[data-ok="true"] { color: var(--m-ok); }
.lab-mark[data-ok="false"] { color: var(--m-bad); }
.dev-sec[data-kind="missing"] { border-color: var(--m-bad); }
.lab-verb { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; padding: 10px 0 0; border-top: 1px solid var(--m-line); }
.lab-params { display: grid; gap: 8px; }
.lab-out { margin: 0; padding: 10px 12px; border-radius: 10px; background: var(--m-pale); font: 12px/1.5 var(--m-mono); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 160px; overflow: auto; }
.lab-out[data-kind="refused"] { color: var(--m-warn); }
.lab-out[hidden] { display: none; }
`;
