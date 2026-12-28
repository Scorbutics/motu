// @motujs/native-islands — Mounting a native island: one connection per element, parked between mounts, its inputs and outputs.
import { defineIsland, elementRoot, ROOT_SLOT_ATTRIBUTE, type ElementRoot, type IslandInstance, type MotuTheme } from '@motujs/core';
import { copied, DEVICE_CSS, DevicePanel, headsUp, SystemUi, systemBars, vibrate, type DeviceNotification, type DeviceOutside, type DevicePending, type DeviceState, type SystemBarsState } from './device-ui.js';
import { type NativeBoot, type NativeContract, type NativeElementSpec, type NrpError, type SemanticsNode, type Terminal, inputName, witnessEntries } from './protocol.js';
import { renderer, rendererUrl } from './renderers.js';
import { changed, clientFor } from './client.js';
import { SLOW_STEP_MS, partName } from './drawing.js';
import { NATIVE_OUTPUT_EVENT, type NativeNote, type NativeOutputDetail, type NativeScreenElement, SCREEN_TAG, ensureStyle } from './screen.js';

export const PAGE = Math.random().toString(36).slice(2, 8);
let pageSlots = 0;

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

export function mountNative(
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
  // a screen, the screen shows it.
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
        : `${b.inBrowser ? `Starting ${b.system} in this browser` : 'Waiting for the native renderer'} — ${step.label} (${n.indexOf(step) + 1} of ${n.length})`;
      if (!line.isConnected) frame.replaceChildren(line);
    };
    // Android runs: what is left is this island's own answer, said once it takes more than a moment.
    const asked = performance.now();
    const drawing = () => {
      const ms = performance.now() - Math.max(asked, client.boot.since);
      if (!client.boot.ready || client.boot.failed || ms < 400 || frame.dataset.motuNativeState) return;
      line.textContent = `Drawing the ${partName(spec.target)}… ${Math.round(ms / 1000)} s${ms > SLOW_STEP_MS ? ' — longer than usual: reload if nothing comes' : ''}`;
      if (!line.isConnected) frame.replaceChildren(line);
    };
    const timer = setInterval(drawing, 500);
    const off = client.onBoot((b) => { if (!b.ready || b.failed) show(b); });
    bootOff = () => { off(); clearInterval(timer); line.remove(); };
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
  // The wanted seed the renderer answered with an error (no such island, a seed it refused): answered,
  // so no longer pending, until another seed is wanted.
  let failed: Record<string, unknown> | null = null;
  // Seeds are compared by value: update() builds a new object each time, an equal one included.
  const same = (a: Record<string, unknown> | null, b: Record<string, unknown>) => a !== null && JSON.stringify(a) === JSON.stringify(b);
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
        else if (!same(sent, wanted) && !same(failed, wanted)) {
          // The values are read once the renderer can take them: a mount asked for while it boots (seconds,
          // a page opened on a state) then carries what the page settled on meanwhile, not its first seed.
          await client.whenOpen(); // unreachable: the request below answers with the error
          if (disposed) return;
          const values = wanted;
          // Live: the change goes in without a settled frame (that would end what is animating — a released
          // ripple); the screen's frames show it, and the island is read again once they go still.
          // Only once a person has used this screen: before, nothing of theirs is animating, and a flow (or
          // the next state being shown) needs the island read again before it looks for a node in it.
          const live = !!screenEl?.live && screenEl.handled;
          mounting = !sent;
          reply = sent
            ? await client.request({ type: 'keys', slot, values: changed(sent, values), ...(live ? { live: true } : {}) })
            : await client.request({ type: 'mount', slot, target: spec.target, seed: values, ...(place ? { screen: place } : {}) });
          mounting = false;
          if (reply.type === 'settled') sent = values;
          failed = reply.type === 'error' ? values : null;
          if (live && sent) screenEl?.frames();
        } else break;
        if (disposed) return;
        paint(reply);
        if (reply.type === 'error') {
          // Nothing is mounted, so nothing queued behind the mount can run: kept, it would ask for the
          // refused mount again at once, for ever. The next change, or a renderer come back, asks again.
          if (!sent) work.length = 0;
          break;
        }
      }
    } finally {
      busy = false;
      if (!disposed) {
        // Answered: settled on the wanted seed, or refused it. A seed that came while the request was
        // out goes now.
        const answered = same(sent, wanted) || same(failed, wanted);
        pending(work.length > 0 || !answered);
        if (work.length > 0 || !answered) void pump();
      }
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
    nodes = m.semantics.nodes;
    // What the app did for this answer (its log, files, databases, network): kept on the island for
    // whoever reads it, and said in the device's panel when the island is in a screen that has one.
    if (m.witness) {
      frame.dataset.motuWitness = JSON.stringify(m.witness);
      for (const e of witnessEntries(m.witness)) screenEl?.note({ ...e, kind: 'witness' });
    } else delete frame.dataset.motuWitness;
    const onScreen = !!(m.screen && m.at && screenEl && holder);
    // No picture is an answer only on a screen whose stream already shows the pixels (`frame: 'none'`).
    if (!m.png && !m.bitmap && !onScreen) return;
    frame.dataset.motuNativeState = 'settled';
    const density = m.density ?? 1;
    if (onScreen && m.at && screenEl) {
      // The frame is the screen's; this island is its slot's rectangle in it, holding the readable nodes.
      const pic = m.bitmap ?? m.png;
      if (pic) screenEl.paintFrame(pic, m.width ?? 0, m.height ?? 0, density);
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
    const img = m.bitmap ? bitmapCanvas(m.bitmap) : document.createElement('img');
    img.className = 'motu-native__frame';
    if (img instanceof HTMLImageElement) {
      img.src = `data:image/png;base64,${m.png!}`;
      img.alt = '';
      img.draggable = false;
    }
    img.style.width = `${(m.width ?? 0) / density}px`;
    img.style.height = `${(m.height ?? 0) / density}px`;
    const layer = document.createElement('div');
    layer.className = 'motu-native__nodes';
    for (const n of m.semantics.nodes) layer.append(nodeEl(n, density));
    frame.replaceChildren(img, layer);
  };

  let nodes: SemanticsNode[] = [];
  /**
   * A tap on one of the nodes this page shows. Live, they may be old ones: a key change goes in without an
   * answer that reads the island again (that waits for the frames to go still), and the platform numbers
   * its nodes anew when it recomposes them. So the island is read first, and the same node (its text, and
   * which of those with that text) is tapped under its number now.
   */
  const tap = async (n: SemanticsNode): Promise<Terminal> => {
    let node = n.id;
    if (screenEl?.live) {
      const same = (o: SemanticsNode) => o.clickable && o.text === n.text && o.role === n.role;
      const nth = nodes.filter(same).findIndex((o) => o.id === n.id);
      const now = await client.request({ type: 'keys', slot, values: {}, frame: 'none' });
      if (now.type === 'settled' && now.semantics) node = now.semantics.nodes.filter(same)[Math.max(0, nth)]?.id ?? node;
    }
    return client.request({ type: 'input', slot, action: 'tap', node });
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
        work.push(() => tap(n));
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

  // THE FIRST MOUNT WAITS A FRAME. An island a render connects gets its region's values a beat later (a
  // remounted region hands them over on its next commit): mounting at once sent an empty seed, then every
  // value again as `keys` — two renderer passes, each a settle and a picture, for one mount. A frame, or
  // 50 ms where frames do not run (a hidden tab), whichever comes first.
  let started = false;
  pending(true);
  const start = () => { if (!started) { started = true; void pump(); } };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(start, 0));
  setTimeout(start, 50);

  return {
    update(next) {
      props = next;
      wanted = seedOf(spec, next);
      if (!same(sent, wanted) && !same(failed, wanted)) {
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

/** An island's picture decoded already (a renderer in this browser): a canvas holding it, in place of an img. */
function bitmapCanvas(bitmap: ImageBitmap): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap);
  return canvas;
}
