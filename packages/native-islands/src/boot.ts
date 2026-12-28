// @motujs/native-islands — The phone while it opens: three moments and the tide coming in, never the log of what happens.
import { MOTU_MARK_SVG, MOTU_WATER } from '@motujs/chrome';
import type { Drawing } from './drawing.js';
import type { AppIdentity } from './identity.js';
import { JAVA_KEPT_LABEL, type NativeBoot } from './protocol.js';

/**
 * What a person is told, in order: the phone being fetched, its system starting, then the app itself. The
 * renderer's own steps (nine for Android in a browser) stay in the details, which are offered only when
 * something is wrong.
 */
export type BootPhase = 'ready' | 'start' | 'open';

const READY = new Set(['opening', 'runtime', 'download', 'connecting', 'build']);
const OPEN = new Set(['application', 'activity', 'screen']);
export const phaseOf = (step: string): BootPhase => (READY.has(step) ? 'ready' : OPEN.has(step) ? 'open' : 'start');

/** Nothing came down and nothing worked for this long: said, with a way out. */
export const STALLED_MS = 20_000;
/** One step for this long, from a renderer that says nothing of its traffic: it may be a slow download, or stopped. */
export const QUIET_MS = 45_000;
/** A renderer process that has not answered for this long, before it said anything of its start. */
export const UNANSWERED_MS = 12_000;

export interface BootScene {
  phase: BootPhase;
  title: string;
  note: string;
  /** How far the tide is in, 0 to 1, over the first two moments; 1 once the app opens. */
  tide: number;
  /** Something is wrong: the title and the note say what, and the buttons come. */
  trouble?: 'failed' | 'stuck';
  /** Long, and nothing says it is wrong: the tide stays, and the way out is offered. */
  slow?: boolean;
}

export interface BootContext {
  platform: 'android' | 'ios';
  /** The whole app, or one screen of it. */
  app: boolean;
  /** Where a renderer process runs. */
  place: 'computer' | 'server';
  /** What starts a renderer on this computer, told when none answers. */
  command: string;
  online: boolean;
  /** Since when nothing has come down and nothing has worked (`performance.now()`), where that is known. */
  idleSince?: number;
}

const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;
const firstLine = (text: string) => text.split('\n')[0].slice(0, 240);

/** What to show now. [drawing]: what the screen waits for once the system runs. */
export function bootScene(b: NativeBoot, drawing: Drawing | undefined, now: number, c: BootContext): BootScene {
  const step = b.steps[b.current];
  const phase: BootPhase = drawing ? 'open' : phaseOf(step.id);
  const trouble = (level: 'failed' | 'stuck', title: string, note: string): BootScene => ({ phase, title, note, tide: 0, trouble: level });

  if (b.failed) return trouble('failed', 'The phone could not start', firstLine(b.failed));
  if (drawing?.trouble?.level === 'failed') return trouble('failed', c.app ? 'The app could not open' : 'This screen could not be drawn', firstLine(drawing.trouble.text));
  if (drawing?.trouble?.level === 'stuck') return trouble('stuck', 'This is taking longer than usual', 'The app has stopped answering. Try again to start it over.');
  if (!drawing) {
    if (step.id === 'connecting' && now - b.since > UNANSWERED_MS) {
      return trouble('stuck', 'Nothing answers yet', c.place === 'computer'
        ? `The app runs on this computer, and its renderer is not started. In the project: ${c.command}`
        : 'The server that runs the app is not answering. It may be starting.');
    }
    if (b.inBrowser && c.idleSince != null && now - c.idleSince > STALLED_MS) {
      return trouble('stuck', 'This is taking longer than usual', phase === 'ready' || !c.online
        ? `${c.online ? 'The download has stopped' : 'This device is offline'}. Check your connection, then try again.`
        : 'Nothing has moved for a while. Try again to start it over.');
    }
  }
  if (phase === 'open') {
    return { phase, tide: 1, title: c.app ? 'Opening the app' : 'Drawing the screen', note: drawing?.trouble?.level === 'slow' ? 'This is taking longer than usual' : '' };
  }

  // The tide: the steps over, and the one under way creeping toward its share, which it never claims.
  const mine = b.steps.map((s, i) => ({ s, i })).filter(({ s }) => phaseOf(s.id) === phase);
  const total = mine.reduce((n, { s }) => n + s.weight, 0);
  const over = mine.filter(({ i }) => i < b.current).reduce((n, { s }) => n + s.weight, 0);
  const part = step.weight * (1 - Math.exp(-(now - b.since) / (step.weight * 1000)));
  const within = total ? Math.min(1, (over + part) / total) : 0;
  const tide = phase === 'ready' ? within * 0.35 : 0.35 + within * 0.65;
  if (b.inBrowser && c.idleSince == null && now - b.since > QUIET_MS) {
    return { phase, tide, slow: true, title: phase === 'ready' ? 'Getting the phone ready' : c.platform === 'ios' ? 'Starting the app' : 'Starting Android',
      note: phase === 'ready' ? 'Still on its way. On a slow connection the first visit can take a few minutes.' : 'This is taking longer than usual.' };
  }

  if (phase === 'ready') {
    return { phase, tide, title: 'Getting the phone ready', note: b.inBrowser
      ? step.label === JAVA_KEPT_LABEL ? 'Most of it is already in this browser.' : 'The first visit takes longer. After that, it opens faster.'
      : step.id === 'build' ? 'The app is being built first.' : '' };
  }
  return { phase, tide, title: c.platform === 'ios' ? 'Starting the app' : 'Starting Android', note: b.inBrowser
    ? 'This part happens on your device.'
    : c.place === 'computer' ? 'This part happens on this computer.' : 'This part happens on the server.' };
}

/** Everything known of the wait, for the details: each step and its time, the network, the processor, the memory. */
export function bootLog(b: NativeBoot, drawing: Drawing | undefined, now: number): string {
  const lines = b.steps.filter((s) => !s.skipped).map((s) => {
    const i = b.steps.indexOf(s);
    return `${s.label}: ${i < b.current || b.ready ? (s.ms != null ? `done in ${seconds(s.ms)}` : 'done') : i > b.current ? 'not started' : b.failed ? 'failed' : seconds(now - b.since)}`;
  });
  if (b.bytes != null) lines.push(`Network: ${(b.bytes / 1e6).toFixed(1)} MB loaded${b.rate != null ? `, ${(b.rate / 1e6).toFixed(1)} MB/s` : ''}`);
  if (b.cpu != null) lines.push(`Processor: ${Math.round(b.cpu * 100)}% busy`);
  if (b.heap != null) lines.push(`Memory: ${Math.round(b.heap / 1e6)} MB`);
  if (drawing) lines.push('', drawing.trouble?.detail || drawing.steps.map((s) => `${s.label}: ${s.state}`).join('\n'));
  if (b.failed) lines.push('', b.failed);
  return lines.join('\n');
}

const { deep, mid, shallow, accent, abyss } = MOTU_WATER.mock;
const wave = (cls: string, fill: string, depth = 48) => `<svg class="boot-wave ${cls}" viewBox="0 0 1600 ${depth}" width="1600" height="${depth}" aria-hidden="true"><path d="M0 10${' q25 -10 50 0 t50 0'.repeat(16)} V${depth} H0z" fill="${fill}"/></svg>`;
/** The dock's own boat. */
const BOAT = `<svg class="boot-boat-svg" viewBox="0 0 26 24" width="66" height="61" aria-hidden="true"><path d="M14 3l8 12h-8z" fill="${abyss}"/><path d="M12 6l-6 9h6z" fill="${abyss}" opacity=".65"/><path d="M2 17h22l-4 5H6z" fill="#e3c893"/></svg>`;

export class BootView {
  readonly el: HTMLDivElement;
  #said = '';
  #log = '';

  constructor(who: AppIdentity, again: () => void) {
    const el = document.createElement('div');
    el.className = 'boot';
    el.setAttribute('part', 'boot');
    el.dataset.phase = 'ready';
    // The picture is decoration; what it says is in the words, and in the live region for who does not see it.
    el.innerHTML = '<div class="boot-sun"></div>'
      + `<div class="boot-water">${wave('boot-back', shallow)}<div class="boot-boat">${BOAT}</div>${wave('boot-front', mid)}<div class="boot-deep"></div></div>`
      + `<div class="boot-swell">${wave('boot-back', '#fff', 600)}${wave('boot-front', '#fff', 600)}</div>`
      + '<div class="boot-words"><div class="boot-title"></div><div class="boot-note"></div>'
      + '<div class="boot-acts" hidden><button type="button" class="boot-again">Try again</button><button type="button" class="boot-more" aria-expanded="false">Show details</button></div>'
      + '<pre class="boot-log" tabindex="0" hidden></pre></div>'
      + '<div class="boot-app"><div class="boot-icon"></div><div class="boot-name"></div><div class="boot-wait"></div></div>'
      + '<div class="boot-said" role="status" aria-live="polite"></div>';
    const icon = el.querySelector('.boot-icon')!;
    if (who.icon) icon.append(Object.assign(new Image(), { src: who.icon, alt: '' }));
    else icon.innerHTML = MOTU_MARK_SVG;
    el.querySelector('.boot-name')!.textContent = who.name ?? '';
    el.querySelector('.boot-again')!.addEventListener('click', again);
    const more = el.querySelector('.boot-more') as HTMLButtonElement;
    const log = el.querySelector('.boot-log') as HTMLElement;
    more.addEventListener('click', () => {
      log.hidden = !log.hidden;
      el.toggleAttribute('data-details', !log.hidden);
      more.textContent = log.hidden ? 'Show details' : 'Hide details';
      more.setAttribute('aria-expanded', String(!log.hidden));
    });
    this.el = el;
  }

  show(s: BootScene, log: () => string): void {
    const el = this.el;
    const put = (cls: string, text: string) => {
      const e = el.querySelector(cls)!;
      if (e.textContent !== text) e.textContent = text;
    };
    el.dataset.phase = s.phase;
    if (s.trouble) el.dataset.trouble = s.trouble;
    else delete el.dataset.trouble;
    const words = s.phase !== 'open' || !!s.trouble;
    el.toggleAttribute('data-app', !words);
    // The last words stay while they fade out: an app's name comes in their place.
    if (words) { put('.boot-title', s.title); put('.boot-note', s.note); }
    // With no name to show, what happens is said instead; and a long wait is always said.
    else put('.boot-wait', s.note || (el.querySelector('.boot-name')!.textContent ? '' : s.title));
    el.style.setProperty('--tide', String(s.trouble ? 0 : s.tide));
    const acts = !!s.trouble || !!s.slow;
    (el.querySelector('.boot-acts') as HTMLElement).hidden = !acts;
    if (!acts) {
      (el.querySelector('.boot-log') as HTMLElement).hidden = true;
      el.removeAttribute('data-details');
      put('.boot-more', 'Show details');
      el.querySelector('.boot-more')!.setAttribute('aria-expanded', 'false');
    } else {
      const text = log();
      if (text !== this.#log) { this.#log = text; put('.boot-log', text); }
    }
    // Said once per moment, not twice a second.
    const said = [s.title, s.trouble || s.slow || s.phase === 'open' ? s.note : ''].filter(Boolean).join('. ');
    if (said !== this.#said) { this.#said = said; put('.boot-said', said); }
  }

  /** The first picture came. [at once]: a check's screenshots must not catch the fade. */
  end(atOnce: boolean): void {
    if (atOnce || typeof this.el.animate !== 'function') return this.el.remove();
    this.el.style.pointerEvents = 'none';
    const fade = this.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: 'ease-out', fill: 'forwards' });
    fade.onfinish = fade.oncancel = () => this.el.remove();
  }
}

export const BOOT_CSS = `
.boot { position: absolute; inset: 0; z-index: 2; overflow: hidden; line-height: 1.45; background: #e4f5f2; color: #0b3d3a;
  font-family: var(--m-font); --tide: 0; --drop: calc(78% - 38% * var(--tide)); user-select: none; -webkit-user-select: none; }
.boot-sun { position: absolute; right: 34px; top: 47%; width: 104px; height: 104px; border-radius: 50%; background: #e3c893; }
/* As tall as the screen and moved by a transform, so the tide rises on the compositor while this thread is busy. */
.boot-water { position: absolute; left: 0; right: 0; top: 0; height: 100%; transform: translateY(var(--drop)); transition: transform 1.8s cubic-bezier(.3,.8,.4,1); }
.boot[data-app] { --drop: -8%; }
.boot[data-trouble] { --drop: 80%; }
.boot[data-details] { --drop: 112%; }
.boot[data-details] .boot-sun { opacity: 0; }
.boot-wave { position: absolute; left: 0; display: block; animation: boot-drift 7s linear infinite; }
.boot-water .boot-back { top: -12px; opacity: .6; animation-duration: 11s; animation-direction: reverse; }
.boot-water .boot-front { top: 0; }
.boot-deep { position: absolute; left: 0; right: 0; top: 20px; height: 120%; background: linear-gradient(180deg, ${mid}, ${deep} 45%, var(--m-deep) 80%); }
.boot-boat { position: absolute; left: 0; top: -53px; width: 100%; transform: translateX(calc(12% + 50% * var(--tide))); transition: transform 1.8s ease-in-out, opacity .4s; }
.boot[data-app] .boot-boat { opacity: 0; }
.boot-boat-svg { display: block; transform-origin: 50% 90%; animation: boot-bob 3.6s ease-in-out infinite; }
.boot-swell { position: absolute; left: 0; right: 0; bottom: 0; height: 26%; opacity: 0; transition: opacity 1s .6s; }
.boot-swell .boot-wave { opacity: .06; top: 0; }
.boot-swell .boot-front { top: 44px; animation-duration: 9s; }
.boot[data-app] .boot-swell { opacity: 1; }
.boot-words { position: absolute; left: 28px; right: 28px; top: 9%; max-height: 86%; display: flex; flex-direction: column; gap: 10px; max-width: 460px; transition: opacity .5s; }
.boot[data-app] .boot-words { opacity: 0; visibility: hidden; transition: opacity .4s, visibility 0s .4s; }
.boot-title { font-size: 30px; line-height: 1.12; font-weight: 700; letter-spacing: -.02em; text-wrap: balance; }
.boot-note { font-size: 16px; color: #33554f; text-wrap: pretty; overflow-wrap: anywhere; }
.boot-acts { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; }
.boot-acts[hidden], .boot-log[hidden] { display: none; }
.boot-acts button { height: 44px; padding: 0 20px; border-radius: 999px; font: 600 15px/1 var(--m-font); cursor: pointer; white-space: nowrap; }
.boot-again { border: 0; background: ${accent}; color: #fff; }
.boot-more { border: 1px solid ${accent}; background: transparent; color: inherit; }
.boot-acts button:focus-visible { outline: 3px solid ${abyss}; outline-offset: 2px; }
.boot-log { flex: 0 1 auto; min-height: 0; margin: 6px 0 0; padding: 12px 14px; overflow: auto; border-radius: 12px; background: #fff; color: var(--m-ink);
  font: 12px/1.6 var(--m-mono); white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
.boot-app { position: absolute; left: 24px; right: 24px; top: 46%; transform: translateY(-50%); display: flex; flex-direction: column; align-items: center; gap: 22px;
  color: #fff; text-align: center; opacity: 0; transition: opacity .4s; pointer-events: none; }
.boot[data-app] .boot-app { opacity: 1; transition: opacity .6s .5s; }
.boot-icon { width: 112px; height: 112px; border-radius: 26px; overflow: hidden; box-shadow: 0 8px 24px rgba(4,40,50,.28); }
.boot-icon > * { display: block; width: 100%; height: 100%; object-fit: cover; }
.boot-name { font-size: 24px; line-height: 1.2; font-weight: 650; letter-spacing: -.01em; }
.boot-name:empty, .boot-wait:empty { display: none; }
.boot-wait { margin-top: -10px; font-size: 15px; color: #d5f0eb; }
.boot-said { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
@keyframes boot-drift { to { transform: translateX(-200px); } }
@keyframes boot-bob { 0%, 100% { transform: rotate(-3deg); } 50% { transform: translateY(2px) rotate(3deg); } }
@media (max-height: 420px) { .boot-title { font-size: 24px; } .boot-sun { display: none; } .boot-icon { width: 80px; height: 80px; border-radius: 19px; } }
@media (prefers-reduced-motion: reduce) { .boot-wave, .boot-boat-svg { animation: none; } .boot * { transition-duration: 0s !important; transition-delay: 0s !important; } }
`;
