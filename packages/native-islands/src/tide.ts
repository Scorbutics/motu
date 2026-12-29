// @motujs/native-islands — THE TIDE: what covers the phone while its app is laid out for another screen.
//
// An app takes its time to be drawn at another size (seconds, in a browser), and its last picture has the old
// one. So water rises over that picture while the phone takes its new shape, rests with the boat on it for as
// long as the app needs, and falls to show the app's first picture of the new shape.
//
// Whole on the compositor once begun, and planned to its rest at the start: the app is laid out in this very
// thread when it runs in the page, and nothing here can be started until it is done.
import { BOAT, wave } from './boot.js';

/** The water comes in, and the phone changes shape under it. */
export const TIDE_IN_MS = 460;
/** Held there for an app that is quick about it: the water then goes straight out. */
const HOLD_MS = 650;
const REST_MS = 1100;
const OVER_MS = 240;
const OUT_MS = 680;
/** Where the water stands, down from the top of the screen: under it, over it, and with the boat in sight. */
const LOW = 110, HIGH = -10, REST = 44;
const level = (y: number | string, tilt = 0) => `translateY(${typeof y === 'number' ? `${y}%` : y}) rotate(${tilt}deg)`;

export class Tide {
  readonly el = document.createElement('div');
  readonly #water: HTMLElement;
  /** Settled once the water is over everything, and the phone may have its new shape. */
  readonly over: Promise<void>;

  /** [still]: what the screen showed. [tilt]: how the water leans as it comes, for a phone that turns. */
  constructor(still: HTMLCanvasElement, note: string, tilt = 0) {
    this.el.className = 'tide';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.innerHTML = '<div class="tide-sky"></div>'
      + `<div class="boot-water tide-water">${wave('boot-back', 'var(--m-water-shallow)')}<div class="boot-boat">${BOAT}</div>${wave('boot-front', 'var(--m-water-mid)')}<div class="boot-deep"></div></div>`
      + '<div class="tide-note"></div>';
    this.el.querySelector('.tide-note')!.textContent = note;
    still.className = 'tide-still';
    this.el.querySelector('.tide-sky')!.after(still);
    this.#water = this.el.querySelector('.tide-water')!;
    const all = TIDE_IN_MS + HOLD_MS + REST_MS;
    this.#water.animate([
      { transform: level(LOW, tilt), easing: 'cubic-bezier(.4, 0, .5, 1)' },
      { transform: level(HIGH), offset: TIDE_IN_MS / all },
      { transform: level(HIGH), offset: (TIDE_IN_MS + HOLD_MS) / all, easing: 'cubic-bezier(.45, 0, .2, 1)' },
      { transform: level(REST) },
    ], { duration: all, fill: 'both' });
    still.animate([{ opacity: 1 }, { opacity: 0 }], { delay: TIDE_IN_MS, duration: 1, fill: 'both' });
    this.over = new Promise((ok) => setTimeout(ok, TIDE_IN_MS + 20));
  }

  /** The picture is there: over it once more if the water had come to rest, then out. */
  async out(): Promise<void> {
    const h = this.#water.offsetHeight || 1;
    const now = new DOMMatrixReadOnly(getComputedStyle(this.#water).transform).m42;
    const high = (HIGH / 100) * h;
    if (now > high + 2) {
      await this.#water.animate([{ transform: level(`${now}px`) }, { transform: level(HIGH) }],
        { duration: Math.max(80, OVER_MS * Math.min(1, (now - high) / (h / 2))), easing: 'cubic-bezier(.4, 0, .6, 1)', fill: 'both' }).finished.catch(() => {});
    }
    this.el.toggleAttribute('data-out', true);
    await this.#water.animate([{ transform: level(HIGH) }, { transform: level(LOW) }],
      { duration: OUT_MS, easing: 'cubic-bezier(.45, 0, .3, 1)', fill: 'both' }).finished.catch(() => {});
    this.el.remove();
  }
}

export const TIDE_CSS = `
.tide { position: absolute; inset: 0; z-index: 3; overflow: hidden; --tide: .5; user-select: none; -webkit-user-select: none; }
.tide-sky { position: absolute; inset: 0; background: var(--m-sky); }
.tide-still { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }
/* Wider than the screen, so its ends stay out of sight while it leans. */
.tide .tide-water { left: -4%; right: -4%; transition: none; will-change: transform; }
.tide .boot-deep { height: 130%; }
/* Only a wait long enough to wonder about is explained. */
.tide-note { position: absolute; left: 20px; right: 20px; top: 12%; text-align: center; font: 600 17px/1.35 var(--m-font); color: color-mix(in srgb, var(--m-deep) 62%, #000); text-wrap: balance; opacity: 0; animation: tide-note .5s 2.2s ease-out forwards; }
.tide[data-out] :is(.tide-sky, .tide-still, .tide-note) { display: none; }
@keyframes tide-note { to { opacity: 1; } }
:host([data-motu-tide]) .screen { pointer-events: none; }
:host([data-motu-tide]) .working { display: none; }
`;
