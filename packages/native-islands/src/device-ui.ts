/**
 * The PHONE around the app, as the page draws it: what the SYSTEM shows over the app (the share sheet, a
 * permission dialog, the camera, a file picker, "Open with", another app that was opened) and the DEVICE
 * panel — the knobs a person turns (permissions, location, how the phone is held, network, battery,
 * clipboard, which other apps are installed) and the witnesses of what the app does with each.
 *
 * Nothing here decides anything about the app. The renderer's `Device` reads what the app asked for and
 * sends it as a request (`pending`); the page draws it from that request alone and sends the person's
 * answer back (`app answer`), which reaches the app as the system delivers it. The frames stay exactly what
 * the app draws: all of this is drawn by the page, OVER the screen, never into it.
 */

/** A request the system is showing over the app (see the renderer's `Device.Pending`). */
export interface DevicePending {
  id: number;
  kind: 'permission' | 'share' | 'resolver' | 'camera' | 'pick' | string;
  [k: string]: unknown;
}

/** Another app the person opened, in front of this one: what it received. */
export interface DeviceOutside {
  app: string;
  id: string;
  intent: IntentJson;
}

interface IntentJson {
  action: string | null;
  data: string | null;
  type: string | null;
  extras: Record<string, unknown>;
  flags: string[];
}

interface ShareStream { uri: string; type: string | null; readable: boolean; size?: number; thumbnail?: string; name: string; error?: string }

/** The phone's state and what the app listens to (the renderer's `Device.state()`). */
export interface DeviceState {
  app?: string;
  permissions?: { name: string; short: string; group: string; state: string }[];
  location?: { lat: number | null; lng: number | null; accuracy: number; on: boolean; providers: Record<string, boolean>;
    listening: { provider: string; listeners: number; intervalMs: number | null }[]; precise: boolean; granted: boolean };
  sensors?: { list: { name: string; present: boolean; listeners: number; values: number[] }[]; pitch: number; roll: number;
    lux: number; near: boolean; spin: number[] };
  network?: { kind: 'wifi' | 'mobile' | 'none'; metered: boolean; callbacks: number; receivers: number };
  battery?: { level: number; plugged: string; saver: boolean; receivers: number };
  clipboard?: string | null;
  apps?: { id: string; label: string; installed: boolean }[];
  notifications?: DeviceNotification[];
  channels?: { id: string; name: string; importance: number }[];
}

export interface DeviceNotification { key: string; title: string | null; text: string | null; channel: string | null; tappable: boolean; actions: string[] }

/** Answers what is on screen. A picked file goes as itself (`{ name, type, size, blob }` in `files`): the page sends
 * it to the renderer in pieces before the answer (see MotuScreen), telling `progress` how far it is. */
export type DeviceAnswer = (m: Record<string, unknown>, progress?: (sent: number, total: number) => void) => void;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const button = (cls: string, text: string, on: () => void): HTMLButtonElement => {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', (ev) => { ev.stopPropagation(); on(); });
  return b;
};

/** A stand-in app's icon: its initial on a colour of its own (generic apps, no brand marks). */
function avatar(id: string, label: string): HTMLElement {
  const hues: Record<string, number> = { mail: 4, messages: 200, files: 45, photos: 280, camera: 220, maps: 140, browser: 190, phone: 120, calendar: 30, settings: 0 };
  const a = el('span', 'sys-avatar', label.slice(0, 1));
  const h = hues[id] ?? [...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 360;
  a.style.background = id === 'settings' ? '#5f6368' : `hsl(${h} 62% 42%)`;
  a.setAttribute('aria-hidden', 'true');
  return a;
}

/** Android's group icons, drawn simply. */
const ICONS: Record<string, string> = {
  location: 'M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z',
  camera: 'M9 3 7.2 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.2L15 3H9zm3 15a5 5 0 1 1 0-10 5 5 0 0 1 0 10z',
  notifications: 'M12 22a2.5 2.5 0 0 0 2.5-2.5h-5A2.5 2.5 0 0 0 12 22zm7-6V11a7 7 0 0 0-5.5-6.8V3a1.5 1.5 0 0 0-3 0v1.2A7 7 0 0 0 5 11v5l-2 2v1h18v-1l-2-2z',
  microphone: 'M12 15a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v7a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V22h2v-3.1A7 7 0 0 0 19 12h-2z',
  other: 'M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5l-8-3z',
};
function icon(group: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'sys-icon');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[group] ?? ICONS.other);
  svg.append(p);
  return svg;
}

function bytes(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** What an Intent carries, as a definition list: every field a person could read, and the flags that matter. */
function intentDetails(i: IntentJson, extra: [string, string][] = []): HTMLElement {
  const dl = el('dl', 'sys-intent');
  const row = (k: string, v: string) => { dl.append(el('dt', '', k), el('dd', '', v)); };
  if (i.action) row('Action', i.action.replace('android.intent.action.', ''));
  if (i.type) row('Type', i.type);
  if (i.data) row('Data', i.data);
  for (const [k, v] of Object.entries(i.extras ?? {})) row(k, Array.isArray(v) ? v.join(', ') : String(v));
  if (i.flags?.length) row('Flags', i.flags.join(', '));
  for (const [k, v] of extra) row(k, v);
  return dl;
}

/**
 * Draws what the system shows over the app into [layer] (inside the screen, over the frames), or clears
 * it. Redrawn only when the request changes: a camera keeps its viewfinder while the app's frames move.
 */
/** The header of Android's sharesheet for a share with no preview title: what kind of thing is shared. */
function sharingLabel(streams: ShareStream[]): string {
  if (!streams.length) return 'Sharing text';
  const images = streams.every((x) => (x.type ?? '').startsWith('image/'));
  const n = streams.length;
  if (images) return n === 1 ? 'Sharing image' : `Sharing ${n} images`;
  return n === 1 ? 'Sharing file' : `Sharing ${n} files`;
}

/** What the system shows over the app, as one key: a request first, then another app, then the home screen. */
export function systemKey(pending: DevicePending | null | undefined, outside: DeviceOutside | null | undefined, left: boolean): string {
  if (pending) return `p${pending.id}`;
  if (outside) return `o${outside.id}:${JSON.stringify(outside.intent).length}`;
  return left ? 'home' : '';
}

export class SystemUi {
  #shown = '';
  #stop: (() => void) | null = null;
  constructor(private layer: HTMLElement, private answer: DeviceAnswer, private back: () => void, private open: () => void) {
    // The system's UI takes every touch: none reaches the app under it.
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'touchstart', 'contextmenu'] as const) {
      layer.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    }
  }

  get covering(): boolean {
    return this.#shown !== '';
  }

  /** The person left the app (Back on its first screen): the phone's home screen is in front. */
  get home(): boolean {
    return this.#shown === 'home';
  }

  show(pending: DevicePending | null | undefined, outside: DeviceOutside | null | undefined, appLabel: string, left = false) {
    const key = systemKey(pending, outside, left);
    if (key === this.#shown) return;
    this.#shown = key;
    this.#stop?.();
    this.#stop = null;
    this.layer.replaceChildren();
    this.layer.hidden = !key;
    if (!key) return;
    if (pending) {
      const a: DeviceAnswer = (m, progress) => this.answer({ id: pending.id, ...m }, progress);
      if (pending.kind === 'permission') this.#permission(pending, a);
      else if (pending.kind === 'share') this.#share(pending, a);
      else if (pending.kind === 'resolver') this.#resolver(pending, a);
      else if (pending.kind === 'camera') this.#camera(pending, a);
      else if (pending.kind === 'pick') this.#pick(pending, a);
      else this.#unknown(pending, a);
    } else if (outside) this.#outside(outside, appLabel);
    else this.#home(appLabel);
  }

  #scrim(dismiss: () => void) {
    const s = el('div', 'sys-scrim');
    s.addEventListener('click', (e) => { e.stopPropagation(); dismiss(); });
    this.layer.append(s);
  }

  // ---- a runtime permission: Android's dialog, one group at a time

  #permission(p: DevicePending, answer: DeviceAnswer) {
    this.#scrim(() => {}); // a touch beside the dialog is no answer, as on a device
    const d = el('section', 'sys-dialog');
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-modal', 'true');
    const q = String(p.question ?? 'Allow?');
    d.setAttribute('aria-label', q);
    d.append(icon(String(p.group)));
    const title = el('h2', 'sys-title');
    // The app's name in bold, as Android writes it.
    const app = String(p.app ?? '');
    const at = app ? q.indexOf(app) : -1;
    if (at >= 0) title.append(q.slice(0, at), el('b', '', app), q.slice(at + app.length));
    else title.textContent = q;
    d.append(title);
    if (Number(p.of) > 1) d.append(el('p', 'sys-step', `${p.step} of ${p.of}`));
    let precision = 'Precise';
    const choices = p.precision as string[] | undefined;
    if (choices) {
      const row = el('div', 'sys-precision');
      row.setAttribute('role', 'radiogroup');
      row.setAttribute('aria-label', 'Location accuracy');
      for (const c of choices) {
        const b = button('sys-precise', c, () => {
          precision = c;
          for (const o of row.children) o.setAttribute('aria-checked', String(o === b));
        });
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(c === precision));
        b.prepend(el('span', `sys-map sys-map-${c.toLowerCase()}`));
        row.append(b);
      }
      d.append(row);
    }
    const opts = el('div', 'sys-options');
    for (const o of (p.options as string[]) ?? ['Allow', "Don't allow"]) {
      opts.append(button('sys-option', o, () => answer({ choice: o, ...(choices ? { precision } : {}) })));
    }
    d.append(opts);
    this.layer.append(d);
  }

  // ---- the share sheet

  #share(p: DevicePending, answer: DeviceAnswer) {
    this.#scrim(() => answer({ choice: 'dismiss' }));
    const s = el('section', 'sys-sheet');
    s.setAttribute('role', 'dialog');
    s.setAttribute('aria-modal', 'true');
    const streams = (p.streams as ShareStream[]) ?? [];
    // What the sheet is headed with. For a SHARE (ACTION_SEND / SEND_MULTIPLE) Android 10+ shows no title
    // of the app's — the chooser's EXTRA_TITLE and the subject are not drawn — but what is shared: the
    // preview title the app set on the shared Intent, else "Sharing text" / "Sharing image" / "Sharing
    // 3 files". Seen against a real phone: the lagoon showed the chooser's title, which no phone does.
    const sharing = p.action === 'android.intent.action.SEND' || p.action === 'android.intent.action.SEND_MULTIPLE';
    const appTitle = typeof p.title === 'string' && p.title ? p.title : null;
    const title = sharing ? (typeof p.previewTitle === 'string' && p.previewTitle ? p.previewTitle : sharingLabel(streams)) : appTitle ?? 'Share';
    s.setAttribute('aria-label', title);
    s.append(el('div', 'sys-handle'), el('h2', 'sys-sheet-title', title));
    // The preview: what is shared, as Android's sharesheet shows it (pictures, else the text).
    const preview = el('div', 'sys-preview');
    const pics = streams.filter((x) => x.thumbnail);
    if (pics.length) {
      const row = el('div', 'sys-thumbs');
      for (const x of pics.slice(0, 4)) {
        const img = el('img', 'sys-thumb');
        img.src = x.thumbnail!;
        img.alt = x.name;
        row.append(img);
      }
      preview.append(row);
    }
    const files = streams.filter((x) => !x.thumbnail);
    for (const f of files) preview.append(el('p', 'sys-file', `${f.name}${f.size != null ? ` · ${bytes(f.size)}` : ''}`));
    const text = typeof p.text === 'string' ? p.text : null;
    const subject = typeof p.subject === 'string' ? p.subject : null;
    if (subject && !sharing) preview.append(el('p', 'sys-subject', subject));
    if (text) {
      const t = el('p', 'sys-text', text);
      preview.append(t);
    }
    if (streams.length > 1) preview.append(el('p', 'sys-count', `${streams.length} items`));
    if (text && p.copy) preview.append(button('sys-copy', 'Copy text', () => answer({ choice: 'copy' })));
    s.append(preview);
    const issues = (p.issues as string[]) ?? [];
    for (const i of issues) s.append(el('p', 'sys-issue', i));
    const actions = [...((p.actions as string[]) ?? []), ...((p.initial as string[]) ?? [])];
    if (actions.length) {
      const row = el('div', 'sys-chips');
      for (const a of actions) {
        const c = el('span', 'sys-chip', a);
        c.title = 'The app’s own action in the sheet';
        row.append(c);
      }
      s.append(row);
    }
    const targets = (p.targets as { id: string; label: string }[]) ?? [];
    const grid = el('div', 'sys-targets');
    grid.setAttribute('role', 'list');
    for (const t of targets) {
      const b = button('sys-target', t.label, () => answer({ choice: t.id }));
      b.setAttribute('role', 'listitem');
      b.prepend(avatar(t.id, t.label));
      grid.append(b);
    }
    if (!targets.length) grid.append(el('p', 'sys-none', 'No apps on this phone can take this. (Device panel → Apps)'));
    s.append(grid);
    // What the app handed over, in full: a person checking the share reads it here.
    const more = el('details', 'sys-details');
    more.append(el('summary', '', 'What the app handed over'));
    const extra: [string, string][] = [];
    if (p.chooser) extra.push(['Chooser', `yes${p.callback ? ', with a callback (the app is told which app was picked)' : ''}`]);
    if (sharing && appTitle) extra.push(['Chooser title', `${appTitle} — not shown: Android 10+ draws no title on a share`]);
    if (sharing && subject) extra.push(['Subject', `${subject} — not shown in the sheet; the app that takes it may use it`]);
    else extra.push(['Chooser', 'no — Android’s “Share with” resolver']);
    for (const x of streams) extra.push(['Attachment', `${x.uri} — ${x.type ?? 'no type'}${x.size != null ? `, ${bytes(x.size)}` : ''}, ${x.readable ? 'readable by the target' : 'NOT readable by the target'}${x.error ? ` (${x.error})` : ''}`]);
    if (typeof p.bytes === 'number') extra.push(['Size', `${bytes(p.bytes)} through Binder (limit 1 MB)`]);
    if (Array.isArray(p.excluded) && p.excluded.length) extra.push(['Excluded', (p.excluded as string[]).join(', ')]);
    if (Array.isArray(p.chooserExtras)) extra.push(['Chooser extras', (p.chooserExtras as string[]).join(', ')]);
    more.append(intentDetails(p.intent as IntentJson, extra));
    s.append(more);
    this.layer.append(s);
  }

  // ---- "Open with"

  #resolver(p: DevicePending, answer: DeviceAnswer) {
    this.#scrim(() => answer({ choice: 'dismiss' }));
    const s = el('section', 'sys-sheet');
    s.setAttribute('role', 'dialog');
    s.setAttribute('aria-modal', 'true');
    s.setAttribute('aria-label', 'Open with');
    s.append(el('div', 'sys-handle'), el('h2', 'sys-sheet-title', 'Open with'));
    const list = el('div', 'sys-resolve');
    for (const t of (p.targets as { id: string; label: string }[]) ?? []) {
      const b = button('sys-resolve-row', t.label, () => answer({ choice: t.id }));
      b.prepend(avatar(t.id, t.label));
      list.append(b);
    }
    s.append(list);
    const more = el('details', 'sys-details');
    more.append(el('summary', '', 'What the app handed over'), intentDetails(p.intent as IntentJson));
    s.append(more, button('sys-text-button', 'Cancel', () => answer({ choice: 'dismiss' })));
    this.layer.append(s);
  }

  // ---- the camera app

  #camera(p: DevicePending, answer: DeviceAnswer) {
    const c = el('section', 'sys-camera');
    c.setAttribute('role', 'dialog');
    c.setAttribute('aria-label', `${p.app ?? 'Camera'}: take a photo for the app`);
    const top = el('div', 'sys-cam-top');
    top.append(button('sys-cam-close', '✕', () => answer({ choice: 'cancel' })), el('span', 'sys-cam-app', String(p.app ?? 'Camera')));
    c.append(top);
    const view = el('canvas', 'sys-cam-view');
    view.width = 960;
    view.height = 1280;
    c.append(view);
    const ctx = view.getContext('2d')!;
    let source: CanvasImageSource | null = null;
    let video: HTMLVideoElement | null = null;
    let stream: MediaStream | null = null;
    let raf = 0;
    let frozen = false;
    const testCard = () => {
      // A neutral test card: the camera's own picture when the person brings none.
      const g = ctx.createLinearGradient(0, 0, view.width, view.height);
      g.addColorStop(0, '#2b4c7e'); g.addColorStop(1, '#567ebb');
      ctx.fillStyle = g; ctx.fillRect(0, 0, view.width, view.height);
      ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 2;
      for (let x = 0; x <= view.width; x += 80) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, view.height); ctx.stroke(); }
      for (let y = 0; y <= view.height; y += 80) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(view.width, y); ctx.stroke(); }
      ctx.fillStyle = '#fff'; ctx.font = '600 44px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Test card', view.width / 2, view.height / 2);
      ctx.font = '32px system-ui, sans-serif';
      ctx.fillText(new Date().toLocaleString(), view.width / 2, view.height / 2 + 56);
    };
    const draw = () => {
      if (frozen) return;
      if (source) {
        const w = (source as HTMLVideoElement).videoWidth || (source as HTMLImageElement).naturalWidth || view.width;
        const h = (source as HTMLVideoElement).videoHeight || (source as HTMLImageElement).naturalHeight || view.height;
        const s = Math.max(view.width / w, view.height / h);
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, view.width, view.height);
        ctx.drawImage(source, (view.width - w * s) / 2, (view.height - h * s) / 2, w * s, h * s);
      } else testCard();
      if (video) raf = requestAnimationFrame(draw);
    };
    const stopVideo = () => { cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); stream = null; video = null; };
    this.#stop = stopVideo;
    draw();
    const sources = el('div', 'sys-cam-sources');
    const file = el('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.hidden = true;
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      if (!f) return;
      stopVideo();
      const img = new Image();
      img.onload = () => { source = img; frozen = false; draw(); };
      img.src = URL.createObjectURL(f);
    });
    sources.append(
      button('sys-cam-source', 'Test card', () => { stopVideo(); source = null; frozen = false; draw(); }),
      button('sys-cam-source', 'This computer’s camera', () => {
        if (!navigator.mediaDevices?.getUserMedia) { sources.append(el('span', 'sys-cam-note', 'No camera access in this browser')); return; }
        void navigator.mediaDevices.getUserMedia({ video: true }).then((s) => {
          stopVideo();
          stream = s;
          video = el('video');
          video.muted = true;
          video.playsInline = true;
          video.srcObject = s;
          void video.play();
          source = video;
          frozen = false;
          draw();
        }, (e) => sources.append(el('span', 'sys-cam-note', `Camera refused: ${e?.name ?? e}`)));
      }),
      button('sys-cam-source', 'A picture…', () => file.click()),
      file,
    );
    c.append(sources);
    const controls = el('div', 'sys-cam-controls');
    if (p.video) {
      controls.append(el('p', 'sys-cam-note', 'Video capture is not recorded here: closing answers the app RESULT_CANCELED.'));
    } else {
      // The capture intent's own flow: take, then confirm (✓) or retake.
      const shutter = button('sys-shutter', '', () => {
        frozen = true;
        stopVideoKeepFrame();
        controls.replaceChildren(
          button('sys-cam-retake', 'Retake', () => { frozen = false; controls.replaceChildren(shutter); draw(); }),
          button('sys-cam-ok', '✓', () => answer({ choice: 'capture', image: view.toDataURL('image/jpeg', 0.85) })),
        );
      });
      shutter.setAttribute('aria-label', 'Take photo');
      const stopVideoKeepFrame = () => { cancelAnimationFrame(raf); };
      controls.append(shutter);
    }
    c.append(controls);
    if (p.output) c.append(el('p', 'sys-cam-out', `Writes to ${p.output}`));
    this.layer.append(c);
  }

  // ---- a file or photo picker

  #pick(p: DevicePending, answer: DeviceAnswer) {
    const c = el('section', 'sys-picker');
    c.setAttribute('role', 'dialog');
    c.setAttribute('aria-label', `${p.app ?? 'Files'}: pick for the app`);
    const top = el('div', 'sys-pick-top');
    top.append(button('sys-cam-close', '✕', () => answer({ choice: 'cancel' })),
      el('span', 'sys-pick-title', p.multiple ? 'Select items' : 'Select an item'));
    c.append(top, el('p', 'sys-pick-types', `${p.app} · ${(p.types as string[] ?? []).join(', ')}`));
    const list = el('ul', 'sys-pick-list');
    const chosen: { name: string; type: string; size: number; blob: Blob }[] = [];
    const file = el('input');
    file.type = 'file';
    file.multiple = !!p.multiple;
    const accept = (p.types as string[] ?? []).filter((t) => t !== '*/*').join(',');
    if (accept) file.accept = accept;
    file.hidden = true;
    // The files themselves, not their contents: a game's archive is hundreds of MB, which no message can carry.
    const ok = button('sys-option', 'Select', () => {
      ok.disabled = true;
      const total = chosen.reduce((n, f) => n + f.size, 0);
      answer({ choice: 'pick', files: chosen }, (sent) => { ok.textContent = `Copying… ${total ? Math.floor((100 * sent) / total) : 100}%`; });
    });
    ok.disabled = true;
    file.addEventListener('change', () => {
      if (!p.multiple) { chosen.length = 0; list.replaceChildren(); }
      for (const f of file.files ?? []) {
        chosen.push({ name: f.name, type: f.type, size: f.size, blob: f });
        const li = el('li', '', `${f.name} · ${bytes(f.size)}`);
        if (f.type.startsWith('image/')) { const i = el('img', 'sys-thumb'); i.src = URL.createObjectURL(f); i.alt = ''; li.prepend(i); }
        list.append(li);
        ok.disabled = false;
      }
    });
    c.append(list, button('sys-cam-source', 'From this computer…', () => file.click()), file, ok);
    this.layer.append(c);
  }

  #unknown(p: DevicePending, answer: DeviceAnswer) {
    this.#scrim(() => answer({ choice: 'dismiss' }));
    const d = el('section', 'sys-dialog');
    d.append(el('h2', 'sys-title', `The system is showing “${p.kind}”`), button('sys-option', 'Dismiss', () => answer({ choice: 'dismiss' })));
    this.layer.append(d);
  }

  // ---- another app, opened by the person: what it received, and the way back

  // ---- no app in front: the home screen, with the app to open again (its data kept, as a phone does)

  #home(appLabel: string) {
    const name = appLabel || 'The app';
    const h = el('section', 'sys-home');
    h.setAttribute('role', 'region');
    h.setAttribute('aria-label', 'Home screen');
    const b = button('sys-target', name, () => { b.disabled = true; this.open(); });
    b.setAttribute('aria-label', `Open ${name}`);
    b.prepend(avatar(name, name));
    h.append(el('p', 'sys-home-note', `${name} is closed. Tap it to open it again: its data is kept.`), b);
    this.layer.append(h);
  }

  #outside(o: DeviceOutside, appLabel: string) {
    const c = el('section', 'sys-other');
    c.setAttribute('role', 'region');
    c.setAttribute('aria-label', `${o.app}, another app`);
    const top = el('div', 'sys-other-top');
    top.append(avatar(o.id, o.app), el('span', '', o.app));
    c.append(top);
    const body = el('div', 'sys-other-body');
    body.append(el('p', 'sys-other-from', `Opened from ${appLabel || 'the app'}, with:`));
    const x = o.intent?.extras ?? {};
    const field = (k: string, v: unknown) => {
      if (v == null || v === '') return;
      const row = el('div', 'sys-field');
      row.append(el('span', 'sys-field-k', k), el(k === 'Text' ? 'pre' : 'span', 'sys-field-v', Array.isArray(v) ? v.join(', ') : String(v)));
      body.append(row);
    };
    field('To', x.EMAIL); field('Cc', x.CC); field('Subject', x.SUBJECT); field('Text', x.TEXT);
    field('Attachment', x.STREAM); field('Address', o.intent?.data);
    const known = new Set(['EMAIL', 'CC', 'SUBJECT', 'TEXT', 'STREAM']);
    for (const [k, v] of Object.entries(x)) if (!known.has(k)) field(k, v);
    const more = el('details', 'sys-details');
    more.append(el('summary', '', 'The Intent'), intentDetails(o.intent));
    body.append(more);
    c.append(body, el('p', 'sys-other-note', `Another app on this phone: a stand-in. ${appLabel || 'The app'} is stopped until you come back.`),
      button('sys-option sys-back', `◁ Back to ${appLabel || 'the app'}`, () => this.back()));
    this.layer.append(c);
  }
}

// ---- moments the system shows on its own

/** The phone vibrates: the bezel shakes for as long as the motor runs (reduced motion: its edge glows). */
export function vibrate(device: HTMLElement, steps: [number, boolean][]) {
  const on = steps.filter(([, v]) => v).reduce((n, [ms]) => n + ms, 0);
  const total = Math.min(2000, Math.max(120, steps.reduce((n, [ms]) => n + ms, 0)));
  if (!on) return;
  device.classList.remove('buzzing');
  void device.offsetWidth;
  device.classList.add('buzzing');
  device.style.setProperty('--buzz-ms', `${total}ms`);
  setTimeout(() => device.classList.remove('buzzing'), total);
}

/** A heads-up notification over the top of the screen, for a few seconds; tapping it is the shade's tap. */
/** The phone's bars as the renderer reports them (`SystemBars`): heights in base px, as the app's window is told. */
export interface SystemBarsState {
  status: { height: number; visible: boolean; light: boolean };
  navigation: { height: number; visible: boolean; light: boolean; mode: string };
}

const ICON = {
  wifi: '<path d="M12 18.5 2.2 8.7a14 14 0 0 1 19.6 0Z"/>',
  mobile: '<path d="M3 21h18V3Z"/>',
  none: '<path d="M21.6 15.6v-1.8L13.5 9V3.4a1.5 1.5 0 0 0-3 0V9l-8.1 4.8v1.8l8.1-2.4v5.1l-2 1.5V21l3.5-1 3.5 1v-1.2l-2-1.5v-5.1Z"/>',
};

/**
 * The status bar and the gesture bar, drawn over the frame where the system draws them on a phone. The
 * app's window was told they are there (its insets), so what is under them is the app's own doing:
 * Settle keeps clear of them; an app drawn edge to edge has its content under them, as on the phone.
 * Their look is what the phone decides:
 *  - the status icons are dark only if the app asked (`APPEARANCE_LIGHT_STATUS_BARS`), else white, even
 *    on a light app (seen on the emulator: Settle's clock is white on white);
 *  - the gesture handle contrasts with what is under it (the phone samples it);
 *  - the time is this computer's; network and battery are the Phone panel's.
 * Absent (`bars` null): islands shown alone, or the app hid them.
 */
export function systemBars(screen: HTMLElement, bars: SystemBarsState | null | undefined, device: DeviceState | null | undefined, density: number) {
  let top = screen.querySelector<HTMLElement>(':scope > .sys-statusbar');
  let bottom = screen.querySelector<HTMLElement>(':scope > .sys-gesturebar');
  const status = bars?.status.visible && bars.status.height > 0 ? bars.status : null;
  const nav = bars?.navigation.visible && bars.navigation.height > 0 ? bars.navigation : null;
  if (!status) top?.remove();
  if (!nav) bottom?.remove();
  if (status) {
    if (!top) {
      top = el('div', 'sys-statusbar');
      top.setAttribute('aria-hidden', 'true');
      top.append(el('span', 'sys-clock'), el('span', 'sys-status-icons'));
      screen.append(top);
      const bar = top;
      const tick = () => {
        if (!bar.isConnected) return clearInterval(timer);
        bar.querySelector('.sys-clock')!.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
      };
      const timer = setInterval(tick, 15000);
      tick();
    }
    top.style.height = `${status.height / density}px`;
    top.classList.toggle('sys-dark-icons', status.light);
    const net = device?.network?.kind ?? 'wifi';
    const battery = device?.battery;
    const level = Math.max(0, Math.min(100, battery?.level ?? 100));
    const charging = battery != null && battery.plugged !== 'none';
    top.querySelector('.sys-status-icons')!.innerHTML =
      `<svg viewBox="0 0 24 24" class="sys-ic" data-net="${net}">${ICON[net]}</svg>` +
      `<svg viewBox="0 0 12 22" class="sys-ic sys-battery"><rect x="1" y="2.5" width="10" height="18.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/>` +
      `<rect x="4" y="0.5" width="4" height="2" rx="0.5"/><rect x="2.6" y="${4.1 + 15.3 * (1 - level / 100)}" width="6.8" height="${15.3 * level / 100}"/>` +
      (charging ? '<path d="M7 6 3.5 12.5h2.6L5 17l3.5-6.5H5.9Z" class="sys-bolt"/>' : '') + '</svg>';
  }
  if (nav) {
    if (!bottom) {
      bottom = el('div', 'sys-gesturebar');
      bottom.setAttribute('aria-hidden', 'true');
      bottom.append(el('span', 'sys-handle-pill'));
      screen.append(bottom);
    }
    bottom.style.height = `${nav.height / density}px`;
  }
}

export function headsUp(screen: HTMLElement, n: DeviceNotification, app: string, onTap: (key: string) => void) {
  screen.querySelector('.sys-headsup')?.remove();
  const h = el('div', 'sys-headsup');
  h.setAttribute('role', 'status');
  const head = el('div', 'sys-headsup-app', `${app}${n.channel ? ` · ${n.channel}` : ''}`);
  h.append(head);
  if (n.title) h.append(el('div', 'sys-headsup-title', n.title));
  if (n.text) h.append(el('div', 'sys-headsup-text', n.text));
  if (n.tappable) {
    h.tabIndex = 0;
    h.addEventListener('click', (e) => { e.stopPropagation(); h.remove(); onTap(n.key); });
    h.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  screen.append(h);
  setTimeout(() => h.remove(), 5000);
}

/** Android 13+'s clipboard confirmation, bottom-left. */
export function copied(screen: HTMLElement, text: string | null) {
  screen.querySelector('.sys-copied')?.remove();
  const c = el('div', 'sys-copied', text == null ? 'Copied' : `Copied: ${text.replace(/^Copied to the clipboard: /, '').slice(0, 60)}`);
  c.setAttribute('aria-hidden', 'true');
  screen.append(c);
  setTimeout(() => c.remove(), 2500);
}

// ---- the Device panel: knobs and witnesses

type Set = (knobs: Record<string, unknown>) => void;

const STATES: [string, string][] = [
  ['not-asked', 'Not asked yet'], ['granted', 'Allowed'], ['one-time', 'Only this time'],
  ['denied', 'Denied (asks again)'], ['denied-forever', "Denied — don't ask again"],
];

export class DevicePanel {
  readonly el: HTMLElement;
  #parts: Record<string, HTMLElement> = {};
  #state: DeviceState = {};
  #inputs = new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>();

  /** [graphics]: how the in-browser renderer draws, and the person's choice. Absent: not a choice here. */
  constructor(private set: Set, private tapNotification: (key: string) => void, graphics?: { gpu: boolean; choose(on: boolean): void }) {
    const root = el('div', 'dev');
    this.el = root;
    const section = (id: string, title: string) => {
      const s = el('section', 'dev-sec');
      s.append(el('h3', 'dev-h', title));
      const body = el('div', 'dev-body');
      s.append(body);
      root.append(s);
      this.#parts[id] = body;
      return body;
    };
    section('permissions', 'Permissions');
    this.#location(section('location', 'Location'));
    this.#motion(section('motion', 'Motion & sensors'));
    this.#network(section('network', 'Network'));
    this.#battery(section('battery', 'Battery'));
    this.#clipboard(section('clipboard', 'Clipboard'));
    section('notifications', 'Notifications');
    section('apps', 'Other apps');
    if (graphics) this.#graphics(section('graphics', 'Graphics'), graphics);
  }

  #graphics(b: HTMLElement, g: { gpu: boolean; choose(on: boolean): void }) {
    const on = el('input') as HTMLInputElement;
    on.type = 'checkbox';
    on.checked = g.gpu;
    on.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    on.addEventListener('change', () => g.choose(on.checked));
    const l = el('label', 'dev-check');
    l.append(on, ' Draw on the GPU');
    b.append(l, el('p', 'dev-witness', 'Turn it off if the screen looks wrong: the processor draws instead, more slowly. Changing it restarts the app.'));
  }

  #input(key: string, e: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) {
    this.#inputs.set(key, e);
    e.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    return e;
  }

  #witness(body: HTMLElement, id: string) {
    const w = el('p', 'dev-witness');
    w.dataset.witness = id;
    body.append(w);
    this.#parts[`w:${id}`] = w;
  }

  #location(b: HTMLElement) {
    const on = this.#input('loc.on', el('input')) as HTMLInputElement;
    on.type = 'checkbox';
    on.addEventListener('change', () => this.set({ location: { on: on.checked } }));
    const onLabel = el('label', 'dev-check');
    onLabel.append(on, ' Location on');
    const provs = el('div', 'dev-row');
    for (const p of ['gps', 'network']) {
      const c = this.#input(`loc.${p}`, el('input')) as HTMLInputElement;
      c.type = 'checkbox';
      c.addEventListener('change', () => this.set({ location: { providers: { [p]: c.checked } } }));
      const l = el('label', 'dev-check');
      l.append(c, ` ${p === 'gps' ? 'GPS' : 'Network'}`);
      provs.append(l);
    }
    const lat = this.#input('loc.lat', el('input')) as HTMLInputElement;
    const lng = this.#input('loc.lng', el('input')) as HTMLInputElement;
    const acc = this.#input('loc.acc', el('input')) as HTMLInputElement;
    for (const [i, ph, label] of [[lat, 'latitude', 'Latitude'], [lng, 'longitude', 'Longitude'], [acc, '± m', 'Accuracy in metres']] as const) {
      i.type = 'number';
      i.step = 'any';
      i.placeholder = ph;
      i.setAttribute('aria-label', label);
      i.className = 'dev-num';
    }
    const pos = el('div', 'dev-row');
    pos.append(lat, lng, acc);
    const go = button('dev-btn', 'Move the phone here', () => {
      if (lat.value === '' || lng.value === '') return;
      this.set({ location: { lat: Number(lat.value), lng: Number(lng.value), ...(acc.value ? { accuracy: Number(acc.value) } : {}) } });
    });
    const mine = button('dev-btn', 'Where this computer is', () => {
      navigator.geolocation?.getCurrentPosition((p) => {
        this.set({ location: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) } });
      }, (e) => { this.#parts['w:location'].textContent = `This browser gave no position: ${e.message}`; });
    });
    const none = button('dev-btn', 'No fix', () => this.set({ location: { lat: null } }));
    const acts = el('div', 'dev-row');
    acts.append(go, mine, none);
    b.append(onLabel, provs, pos, acts);
    this.#witness(b, 'location');
  }

  #motion(b: HTMLElement) {
    const phone = el('div', 'dev-phone');
    phone.setAttribute('aria-hidden', 'true');
    this.#parts.phone = phone;
    const slider = (key: string, label: string, min: number, max: number, step: number, send: (v: number) => Record<string, unknown>) => {
      const i = this.#input(key, el('input')) as HTMLInputElement;
      i.type = 'range';
      i.min = String(min); i.max = String(max); i.step = String(step);
      i.setAttribute('aria-label', label);
      const out = el('output', 'dev-out');
      this.#parts[`o:${key}`] = out;
      let t = 0;
      i.addEventListener('input', () => {
        out.textContent = i.value;
        clearTimeout(t);
        t = window.setTimeout(() => this.set({ sensors: send(Number(i.value)) }), 120);
      });
      const l = el('label', 'dev-slider');
      l.append(el('span', '', label), i, out);
      return l;
    };
    b.append(phone,
      slider('s.pitch', 'Tilt (top up) °', -90, 90, 1, (v) => ({ pitch: v })),
      slider('s.roll', 'Roll (right down) °', -180, 180, 1, (v) => ({ roll: v })),
      slider('s.lux', 'Light (lux)', 0, 20000, 10, (v) => ({ lux: v })));
    const near = this.#input('s.near', el('input')) as HTMLInputElement;
    near.type = 'checkbox';
    near.addEventListener('change', () => this.set({ sensors: { near: near.checked } }));
    const nl = el('label', 'dev-check');
    nl.append(near, ' Something near the screen');
    const acts = el('div', 'dev-row');
    acts.append(button('dev-btn', 'Lay flat', () => this.set({ sensors: { pitch: 0, roll: 0 } })),
      button('dev-btn', 'Hold upright', () => this.set({ sensors: { pitch: 90, roll: 0 } })),
      button('dev-btn', 'Shake', () => this.set({ sensors: { shake: true } })));
    b.append(nl, acts);
    const present = el('div', 'dev-row dev-present');
    this.#parts.present = present;
    b.append(present);
    this.#witness(b, 'sensors');
  }

  #network(b: HTMLElement) {
    const seg = el('div', 'dev-seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Network');
    for (const [k, label] of [['wifi', 'Wi-Fi'], ['mobile', 'Mobile'], ['none', 'Offline']] as const) {
      const r = button('dev-seg-b', label, () => this.set({ network: { kind: k } }));
      r.setAttribute('role', 'radio');
      r.dataset.kind = k;
      seg.append(r);
    }
    this.#parts.netseg = seg;
    const metered = this.#input('net.metered', el('input')) as HTMLInputElement;
    metered.type = 'checkbox';
    metered.addEventListener('change', () => this.set({ network: { metered: metered.checked } }));
    const ml = el('label', 'dev-check');
    ml.append(metered, ' Metered');
    b.append(seg, ml);
    this.#witness(b, 'network');
  }

  #battery(b: HTMLElement) {
    const level = this.#input('bat.level', el('input')) as HTMLInputElement;
    level.type = 'range';
    level.min = '0'; level.max = '100';
    level.setAttribute('aria-label', 'Battery level %');
    const out = el('output', 'dev-out');
    this.#parts['o:bat.level'] = out;
    let t = 0;
    level.addEventListener('input', () => {
      out.textContent = `${level.value} %`;
      clearTimeout(t);
      t = window.setTimeout(() => this.set({ battery: { level: Number(level.value) } }), 150);
    });
    const l = el('label', 'dev-slider');
    l.append(el('span', '', 'Level'), level, out);
    const plug = this.#input('bat.plug', el('select')) as HTMLSelectElement;
    for (const [v, t2] of [['none', 'Unplugged'], ['ac', 'Charging (AC)'], ['usb', 'Charging (USB)'], ['wireless', 'Charging (wireless)']]) plug.append(new Option(t2, v));
    plug.setAttribute('aria-label', 'Power');
    plug.addEventListener('change', () => this.set({ battery: { plugged: plug.value } }));
    const saver = this.#input('bat.saver', el('input')) as HTMLInputElement;
    saver.type = 'checkbox';
    saver.addEventListener('change', () => this.set({ battery: { saver: saver.checked } }));
    const sl = el('label', 'dev-check');
    sl.append(saver, ' Battery saver');
    b.append(l, plug, sl);
    this.#witness(b, 'battery');
  }

  #clipboard(b: HTMLElement) {
    const t = this.#input('clip', el('textarea')) as HTMLTextAreaElement;
    t.rows = 2;
    t.className = 'dev-text';
    t.setAttribute('aria-label', 'What the clipboard holds');
    b.append(t, button('dev-btn', 'Copy this (as another app)', () => this.set({ clipboard: t.value })));
  }

  /** Every value from the phone; a control the person is editing keeps what they typed. */
  update(s: DeviceState) {
    this.#state = s;
    const val = (key: string, v: string | boolean) => {
      const i = this.#inputs.get(key);
      if (!i || document.activeElement === i || i.matches(':focus')) return;
      if (i instanceof HTMLInputElement && i.type === 'checkbox') i.checked = !!v;
      else i.value = String(v);
    };
    // Permissions: one row per runtime permission the manifest asks for.
    const pb = this.#parts.permissions;
    if (s.permissions) {
      if (pb.childElementCount !== s.permissions.length || !pb.querySelector('select')) {
        pb.replaceChildren();
        if (!s.permissions.length) pb.append(el('p', 'dev-witness', 'The app’s manifest asks for no runtime permission.'));
        for (const p of s.permissions) {
          const row = el('label', 'dev-perm');
          const sel = this.#input(`perm.${p.name}`, el('select')) as HTMLSelectElement;
          for (const [v, t] of STATES) sel.append(new Option(t, v));
          sel.addEventListener('change', () => this.set({ permissions: { [p.name]: sel.value } }));
          row.append(el('span', 'dev-perm-name', p.short), sel);
          row.title = p.name;
          pb.append(row);
        }
      }
      for (const p of s.permissions) val(`perm.${p.name}`, p.state);
    }
    if (s.location) {
      const l = s.location;
      val('loc.on', l.on);
      val('loc.gps', l.providers.gps ?? false);
      val('loc.network', l.providers.network ?? false);
      if (l.lat != null) { val('loc.lat', String(l.lat)); val('loc.lng', String(l.lng)); }
      val('loc.acc', String(l.accuracy));
      const listening = l.listening.map((x) => `${x.provider}${x.intervalMs != null ? ` every ${x.intervalMs} ms` : ''}`).join(', ');
      this.#parts['w:location'].textContent = [
        l.lat == null ? 'No position set: an app waiting for a fix waits.' : `At ${l.lat.toFixed(5)}, ${l.lng!.toFixed(5)} (±${l.accuracy} m).`,
        listening ? `The app listens: ${listening}.` : 'The app is not listening for locations.',
        l.granted ? (l.precise ? 'It may see the precise position.' : 'It sees an approximate position (≈2 km).') : 'It holds no location permission.',
      ].join(' ');
    }
    if (s.sensors) {
      const x = s.sensors;
      val('s.pitch', String(x.pitch)); this.#parts['o:s.pitch'].textContent = String(x.pitch);
      val('s.roll', String(x.roll)); this.#parts['o:s.roll'].textContent = String(x.roll);
      val('s.lux', String(x.lux)); this.#parts['o:s.lux'].textContent = String(x.lux);
      val('s.near', x.near);
      this.#parts.phone.style.transform = `perspective(300px) rotateX(${90 - x.pitch}deg) rotateY(${x.roll}deg)`;
      const present = this.#parts.present;
      if (present.childElementCount !== x.list.length) {
        present.replaceChildren();
        for (const sn of x.list) {
          const c = this.#input(`s.has.${sn.name}`, el('input')) as HTMLInputElement;
          c.type = 'checkbox';
          c.addEventListener('change', () => this.set({ sensors: { present: { [sn.name]: c.checked } } }));
          const l = el('label', 'dev-check');
          l.append(c, ` ${sn.name}`);
          present.append(l);
        }
      }
      for (const sn of x.list) val(`s.has.${sn.name}`, sn.present);
      const used = x.list.filter((sn) => sn.listeners > 0);
      this.#parts['w:sensors'].textContent = used.length
        ? `The app listens: ${used.map((sn) => `${sn.name} [${sn.values.join(', ')}]`).join('; ')}.`
        : 'The app listens to no sensor.';
    }
    if (s.network) {
      for (const b of this.#parts.netseg.children) b.setAttribute('aria-checked', String((b as HTMLElement).dataset.kind === s.network.kind));
      val('net.metered', s.network.metered);
      this.#parts['w:network'].textContent = `The app watches: ${s.network.callbacks} network callback(s), ${s.network.receivers} CONNECTIVITY_ACTION receiver(s).`;
    }
    if (s.battery) {
      val('bat.level', String(s.battery.level));
      this.#parts['o:bat.level'].textContent = `${s.battery.level} %`;
      val('bat.plug', s.battery.plugged);
      val('bat.saver', s.battery.saver);
      this.#parts['w:battery'].textContent = s.battery.receivers
        ? `The app listens to battery broadcasts (${s.battery.receivers} receiver(s)).`
        : 'The app registers no battery receiver (it may read the sticky BATTERY_CHANGED when a screen opens).';
    }
    if ('clipboard' in s) val('clip', s.clipboard ?? '');
    const nb = this.#parts.notifications;
    nb.replaceChildren();
    for (const n of s.notifications ?? []) {
      const card = el('div', 'dev-note');
      card.append(el('b', '', n.title ?? ''), el('span', '', n.text ?? ''), el('small', '', n.channel ? `Channel: ${n.channel}` : ''));
      if (n.tappable) card.append(button('dev-btn', 'Tap', () => this.tapNotification(n.key)));
      else card.append(el('small', '', 'Tapping it does nothing (no content intent)'));
      nb.append(card);
    }
    if (!s.notifications?.length) nb.append(el('p', 'dev-witness', 'No notification in the shade.'));
    if (s.channels?.length) nb.append(el('p', 'dev-witness', `Channels: ${s.channels.map((c) => `${c.name} (${c.importance})`).join(', ')}`));
    const ab = this.#parts.apps;
    if (s.apps && ab.childElementCount !== s.apps.length + 1) {
      ab.replaceChildren(el('p', 'dev-witness', 'Stand-ins: an Intent resolves to the ones installed, by Android’s own matching.'));
      for (const a of s.apps) {
        const c = this.#input(`app.${a.id}`, el('input')) as HTMLInputElement;
        c.type = 'checkbox';
        c.addEventListener('change', () => this.set({ apps: { [a.id]: c.checked } }));
        const l = el('label', 'dev-check');
        l.append(c, ` ${a.label}`);
        ab.append(l);
      }
    }
    for (const a of s.apps ?? []) val(`app.${a.id}`, a.installed);
  }

  get state(): DeviceState {
    return this.#state;
  }
}

export const DEVICE_CSS = `
.system { position: absolute; inset: 0; z-index: 3; line-height: normal; font: 14px/1.4 system-ui, sans-serif; color: #1f1f1f; }
.system[hidden] { display: none; }
.sys-home { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 18px; padding: 24px 24px 56px;
  background: linear-gradient(160deg, #24405e, #4a5d92 55%, #8a6f9e); color: #fff; }
.sys-home .sys-target { color: #fff; }
.sys-home .sys-target:disabled { opacity: .5; }
.sys-home-note { margin: 0; text-align: center; font: 13px/1.4 system-ui, sans-serif; color: rgba(255,255,255,.85); }
.sys-scrim { position: absolute; inset: 0; background: rgba(0,0,0,.42); }
.sys-dialog { position: absolute; left: 24px; right: 24px; top: 50%; transform: translateY(-50%); padding: 24px 20px 18px;
  border-radius: 28px; background: #f3f1f8; display: grid; gap: 12px; justify-items: center; box-shadow: 0 8px 28px rgba(0,0,0,.3); }
.sys-icon { width: 26px; height: 26px; fill: #4a5d92; }
.sys-title { margin: 0; font: 400 19px/1.35 system-ui, sans-serif; text-align: center; }
.sys-title b { font-weight: 600; }
.sys-step { margin: -6px 0 0; font-size: 12px; color: #5f6368; }
.sys-precision { display: flex; gap: 10px; }
.sys-precise { display: grid; justify-items: center; gap: 4px; padding: 6px 10px; border-radius: 14px; border: 2px solid transparent;
  background: none; font: 13px system-ui, sans-serif; color: #1f1f1f; cursor: pointer; }
.sys-precise[aria-checked="true"] { border-color: #4a5d92; background: #dde3f8; }
.sys-map { width: 64px; height: 64px; border-radius: 50%; background: radial-gradient(circle, #7fa7e8 0 8%, #cfe0fa 9% 100%); }
.sys-map-approximate { background: radial-gradient(circle, rgba(74,93,146,.35) 0 60%, #cfe0fa 61% 100%); }
.sys-options { display: grid; gap: 8px; width: 100%; }
.sys-option { width: 100%; padding: 11px 14px; border: 0; border-radius: 999px; background: #dde3f8; color: #1a2b5c;
  font: 500 14px system-ui, sans-serif; cursor: pointer; }
.sys-option:disabled { opacity: .5; cursor: default; }
.sys-sheet { position: absolute; left: 0; right: 0; bottom: 0; max-height: 86%; overflow-y: auto; padding: 8px 16px 18px;
  border-radius: 28px 28px 0 0; background: #f3f1f8; display: grid; gap: 10px; box-shadow: 0 -6px 24px rgba(0,0,0,.25); }
.sys-handle { justify-self: center; width: 32px; height: 4px; border-radius: 2px; background: #8d8f98; margin-bottom: 4px; }
.sys-sheet-title { margin: 0; font: 400 18px system-ui, sans-serif; text-align: left; padding: 4px 4px 0; }
.sys-preview { display: grid; gap: 6px; padding: 10px 12px; border-radius: 16px; background: #fff; }
.sys-thumbs { display: flex; gap: 6px; }
.sys-thumb { width: 64px; height: 64px; object-fit: cover; border-radius: 10px; background: #ddd; }
.sys-subject { margin: 0; font-weight: 600; }
.sys-text { margin: 0; white-space: pre-wrap; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; color: #444; }
.sys-file, .sys-count { margin: 0; font-size: 13px; color: #444; }
.sys-copy { justify-self: start; padding: 4px 12px; border: 1px solid #757780; border-radius: 999px; background: none; font: 13px system-ui, sans-serif; cursor: pointer; }
.sys-issue { margin: 0; padding: 8px 10px; border-radius: 10px; background: #fde7e7; color: #8c1d18; font-size: 12px; }
.sys-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.sys-chip { padding: 4px 10px; border-radius: 8px; border: 1px solid #757780; font-size: 12px; }
.sys-targets { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px 4px; }
.sys-target { display: grid; justify-items: center; gap: 4px; border: 0; background: none; font: 12px system-ui, sans-serif; color: #1f1f1f; cursor: pointer; }
.sys-avatar { display: inline-grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; color: #fff; font: 600 18px system-ui, sans-serif; flex: none; }
.sys-none { grid-column: 1 / -1; margin: 0; color: #5f6368; font-size: 13px; text-align: center; }
.sys-details { font-size: 12px; color: #444; }
.sys-details summary { cursor: pointer; color: #4a5d92; }
.sys-intent { display: grid; grid-template-columns: max-content 1fr; gap: 2px 8px; margin: 6px 0 0; }
.sys-intent dt { color: #5f6368; }
.sys-intent dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.sys-resolve { display: grid; gap: 4px; }
.sys-resolve-row { display: flex; align-items: center; gap: 12px; padding: 6px; border: 0; border-radius: 12px; background: none; font: 15px system-ui, sans-serif; text-align: left; cursor: pointer; }
.sys-resolve-row:hover { background: #e6e3ee; }
.sys-text-button { justify-self: end; border: 0; background: none; color: #4a5d92; font: 500 14px system-ui, sans-serif; cursor: pointer; }
.sys-camera, .sys-picker, .sys-other { position: absolute; inset: 0; display: flex; flex-direction: column; background: #000; color: #fff; }
.sys-cam-top, .sys-pick-top { display: flex; align-items: center; gap: 12px; padding: 10px 12px; }
.sys-cam-close { border: 0; background: none; color: inherit; font-size: 20px; cursor: pointer; }
.sys-cam-view { flex: 1; min-height: 0; width: 100%; object-fit: cover; }
.sys-cam-sources { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; padding: 8px; }
.sys-cam-source { padding: 4px 10px; border: 1px solid rgba(255,255,255,.5); border-radius: 999px; background: none; color: inherit; font: 12px system-ui, sans-serif; cursor: pointer; }
.sys-cam-note { margin: 0; font-size: 12px; color: #ddd; text-align: center; }
.sys-cam-controls { display: flex; justify-content: center; align-items: center; gap: 28px; padding: 12px 0 18px; }
.sys-shutter { width: 64px; height: 64px; border-radius: 50%; border: 4px solid #fff; background: rgba(255,255,255,.85); cursor: pointer; }
.sys-cam-retake, .sys-cam-ok { padding: 8px 16px; border: 0; border-radius: 999px; background: #fff; color: #000; font: 600 15px system-ui, sans-serif; cursor: pointer; }
.sys-cam-out { margin: 0 0 8px; font-size: 10px; color: #aaa; text-align: center; overflow-wrap: anywhere; padding: 0 8px; }
.sys-picker { background: #f3f1f8; color: #1f1f1f; padding-bottom: 16px; gap: 8px; }
.sys-picker > :not(.sys-pick-top) { margin: 0 16px; }
.sys-pick-title { font: 500 17px system-ui, sans-serif; }
.sys-pick-types { font-size: 12px; color: #5f6368; }
.sys-pick-list { list-style: none; padding: 0; display: grid; gap: 6px; flex: 1; overflow-y: auto; }
.sys-pick-list li { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.sys-picker .sys-cam-source { border-color: #757780; color: #1f1f1f; align-self: start; }
.sys-other { background: #fff; color: #1f1f1f; }
.sys-other-top { display: flex; align-items: center; gap: 12px; padding: 12px 14px; background: #eceaf2; font: 500 18px system-ui, sans-serif; }
.sys-other-body { flex: 1; overflow-y: auto; padding: 12px 16px; display: grid; gap: 8px; align-content: start; }
.sys-other-from { margin: 0; color: #5f6368; font-size: 13px; }
.sys-field { display: grid; gap: 2px; padding-bottom: 6px; border-bottom: 1px solid #e3e1ea; }
.sys-field-k { font-size: 11px; color: #5f6368; text-transform: uppercase; letter-spacing: .04em; }
.sys-field-v { font-size: 14px; overflow-wrap: anywhere; margin: 0; font-family: inherit; white-space: pre-wrap; }
.sys-other-note { margin: 0 16px; font-size: 12px; color: #5f6368; }
.sys-back { margin: 10px 16px 16px; width: auto; }
.sys-statusbar { position: absolute; left: 0; right: 0; top: 0; z-index: 4; display: flex; align-items: center; justify-content: space-between;
  padding: 0 16px 0 18px; box-sizing: border-box; pointer-events: none; color: #fff; font: 500 13px/1 system-ui, sans-serif; letter-spacing: .2px; }
.sys-statusbar.sys-dark-icons { color: #1f1f1f; }
.sys-status-icons { display: flex; align-items: center; gap: 6px; }
.sys-ic { height: 13px; fill: currentColor; }
.sys-ic.sys-battery { height: 14px; }
.sys-statusbar .sys-bolt { fill: #888; }
.sys-gesturebar { position: absolute; left: 0; right: 0; bottom: 0; z-index: 4; display: flex; align-items: center; justify-content: center; pointer-events: none; }
.sys-handle-pill { width: 108px; height: 4px; border-radius: 2px; background: #b4b4b4; mix-blend-mode: difference; }
.sys-headsup { position: absolute; left: 8px; right: 8px; top: 8px; z-index: 5; padding: 10px 14px; border-radius: 20px; background: #f3f1f8;
  color: #1f1f1f; font: 13px/1.35 system-ui, sans-serif; box-shadow: 0 6px 20px rgba(0,0,0,.35); animation: headsup-in .25s ease-out; cursor: default; }
.sys-headsup[tabindex] { cursor: pointer; }
.sys-headsup-app { font-size: 11px; color: #5f6368; }
.sys-headsup-title { font-weight: 600; }
@keyframes headsup-in { from { transform: translateY(-120%); } }
.sys-copied { position: absolute; left: 12px; bottom: 24px; z-index: 5; padding: 8px 12px; border-radius: 12px; background: #e9e7ef; color: #1f1f1f;
  font: 12px system-ui, sans-serif; box-shadow: 0 4px 14px rgba(0,0,0,.3); pointer-events: none; }
.device.buzzing { animation: buzz 70ms linear infinite; }
@keyframes buzz { 0% { transform: translateX(0); } 25% { transform: translateX(-2px) rotate(-.3deg); } 75% { transform: translateX(2px) rotate(.3deg); } }
@media (prefers-reduced-motion: reduce) { .device.buzzing { animation: none; box-shadow: 0 0 0 3px #a78bfa; } }
.events-tabs { display: flex; gap: 4px; }
.events-tab { font: 600 13px system-ui, sans-serif; color: #8b949e; background: none; border: 0; border-bottom: 2px solid transparent; padding: 2px 4px; cursor: pointer; }
.events-tab[aria-selected="true"] { color: #e6e8eb; border-bottom-color: #58a6ff; }
.events-pane[hidden] { display: none; }
.events-pane { overflow-y: auto; min-height: 0; }
.events-list li[data-kind="device"] { border-left-color: #a78bfa; }
.events-list li[data-kind="warn"] { border-left-color: #f59e0b; }
.dev { display: grid; gap: 10px; }
.dev-sec { display: grid; gap: 6px; padding: 8px; border-radius: 10px; background: #0d1117; }
.dev-h { margin: 0; font: 600 12px system-ui, sans-serif; color: #c9d1d9; text-transform: uppercase; letter-spacing: .05em; }
.dev-body { display: grid; gap: 6px; }
.dev-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.dev-check { display: inline-flex; align-items: center; gap: 4px; }
.dev-num { width: 72px; font: 12px system-ui, sans-serif; background: #161b22; color: #e6e8eb; border: 1px solid #30363d; border-radius: 6px; padding: 2px 4px; }
.dev-btn { font: 11px/1.7 system-ui, sans-serif; color: #e6e8eb; background: #21262d; border: 1px solid #30363d; border-radius: 999px; padding: 0 8px; cursor: pointer; }
.dev-witness { margin: 0; color: #9aa4b2; font-size: 11px; }
.dev-slider { display: grid; grid-template-columns: 1fr; gap: 2px; }
.dev-slider span { color: #9aa4b2; font-size: 11px; }
.dev-slider input { width: 100%; }
.dev-out { font-size: 11px; color: #e6e8eb; }
.dev-phone { justify-self: center; width: 26px; height: 46px; border-radius: 5px; border: 2px solid #8b949e; background: linear-gradient(#30363d, #161b22);
  transition: transform .2s; margin: 4px 0; }
.dev-seg { display: inline-flex; border: 1px solid #30363d; border-radius: 999px; overflow: hidden; }
.dev-seg-b { font: 11px/1.8 system-ui, sans-serif; color: #c9d1d9; background: none; border: 0; padding: 0 10px; cursor: pointer; }
.dev-seg-b[aria-checked="true"] { background: #1f6feb; color: #fff; }
.dev-perm { display: grid; gap: 2px; font-size: 11px; }
.dev-perm-name { color: #c9d1d9; }
.dev-perm select { width: 100%; }
.dev select, .dev-text { font: 11px system-ui, sans-serif; background: #161b22; color: #e6e8eb; border: 1px solid #30363d; border-radius: 6px; }
.dev-text { width: 100%; box-sizing: border-box; resize: vertical; }
.dev-note { display: grid; gap: 2px; padding: 6px; border-radius: 8px; background: #161b22; }
.dev-note small { color: #8b949e; }
.dev-present { font-size: 11px; }
`;
