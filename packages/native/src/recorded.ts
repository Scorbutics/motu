// A RECORDED renderer: a lagoon with no renderer behind it, answering from what one answered before.
//
// The iOS renderer runs only where Apple's frameworks do (the Simulator, on macOS CI). While CI drives
// it, it appends every request it answered, with its answers, to a recording (one JSON line each:
// swift/Sources/MotuProtocol/Nrp.swift `Recorder`). `buildRecording` turns those lines into a file a
// published lagoon carries; `RecordedSocket` plays it back in the viewer's browser. A page that asks
// for a state CI rendered gets what CI got, frame for frame. Anything else is answered with an error
// that says so: nothing is made up.
//
// THE KEY is what the renderer's answer depends on: the SLOT'S STATE, not the order things were asked
// in. A person opens one state per page; CI asked hundreds on one connection; both must meet. So each
// connection is MIRRORED (what is mounted, with which seed, which taps since), and a request is keyed by
// the state it leaves its slot in: the island (target), its seed as merged so far, the taps since it
// mounted, and in a screen the root, its place, and what every OTHER place of that screen holds (one
// island's answer is the whole screen). Seq numbers and slot names are the page's own and never keyed.

/** One answered request, as the renderer records it. */
export interface RecordedLine {
  conn: number;
  request: Record<string, unknown>;
  replies: Record<string, unknown>[];
}

export interface Recording {
  v: 1;
  /** The device the frames come from (the first `display` answer's `environment`). */
  environment?: unknown;
  /** State key → the answers (no seq, no slot name; `places` by place, `@param`), frames by hash. */
  answers: Record<string, Record<string, unknown>[]>;
  /** pngSha256 → the PNG, base64: a frame seen in many answers is stored once. */
  pngs: Record<string, string>;
}

/** JSON with object keys sorted: the same value always gives the same text. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** 64 bits of FNV-1a (two lanes), as hex. */
function hash(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

interface Mirrored {
  target: string;
  seed: Record<string, unknown>;
  taps: unknown[];
  screen: { root: string; param: string } | null;
}

/** One connection as the renderer holds it: each request keyed by the state it leaves its slot in. */
export class Conversation {
  #slots = new Map<string, Mirrored>();

  /** The place a slot fills in its screen (`@param`), or null in its own frame. */
  place(slot: string): string | null {
    const m = this.#slots.get(slot);
    return m?.screen ? `@${m.screen.param}` : null;
  }

  /** The page's slot filling place [place] (`@param`) of the screen [slot] is in. */
  slotAt(slot: string, place: string): string | undefined {
    const root = this.#slots.get(slot)?.screen?.root;
    for (const [name, m] of this.#slots) if (m.screen && m.screen.root === root && `@${m.screen.param}` === place) return name;
    return undefined;
  }

  #key(slot: string): string {
    const m = this.#slots.get(slot)!;
    const state = (x: Mirrored) => ({ target: x.target, seed: x.seed, taps: x.taps });
    const others = m.screen
      ? [...this.#slots.entries()]
        .filter(([n, x]) => n !== slot && x.screen?.root === m.screen!.root)
        .map(([, x]) => ({ place: x.screen!.param, ...state(x) }))
        .sort((a, b) => (a.place < b.place ? -1 : 1))
      : null;
    return hash(canonical({ ...state(m), screen: m.screen, others }));
  }

  /** The key of [request], once the mirror has taken it in. */
  ask(request: Record<string, unknown>): string {
    const type = request.type;
    const slot = typeof request.slot === 'string' ? request.slot : '';
    if (type === 'display') return 'display';
    if (type === 'mount') {
      const screen = request.screen as { root?: string; param?: string } | undefined;
      this.#slots.set(slot, {
        target: String(request.target ?? ''),
        seed: { ...((request.seed as Record<string, unknown>) ?? {}) },
        taps: [],
        screen: screen?.root && screen.param ? { root: screen.root, param: screen.param } : null,
      });
      return this.#key(slot);
    }
    if (type === 'unmount') {
      this.#slots.delete(slot);
      return 'unmount';
    }
    const m = this.#slots.get(slot);
    if (m && type === 'keys') {
      Object.assign(m.seed, (request.values as Record<string, unknown>) ?? {});
      return this.#key(slot);
    }
    if (m && type === 'input') {
      const { seq: _s, slot: _n, type: _t, ...tap } = request;
      m.taps.push(tap);
      return this.#key(slot);
    }
    const { seq: _seq, slot: _slot, ...rest } = request;
    return `other:${hash(canonical(rest))}`;
  }
}

/** A recording from the renderer's lines (JSON text, one per line, as appended while CI drove it). */
export function buildRecording(text: string): Recording {
  const out: Recording = { v: 1, answers: {}, pngs: {} };
  const conversations = new Map<number, Conversation>();
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    const line = JSON.parse(raw) as RecordedLine;
    let c = conversations.get(line.conn);
    if (!c) conversations.set(line.conn, (c = new Conversation()));
    const key = c.ask(line.request);
    // The first answer that settled stands: an error for the same state is not kept over it.
    const kept = out.answers[key];
    if (kept && (kept.some((r) => r.type === 'settled') || !line.replies.some((r) => r.type === 'settled'))) continue;
    out.answers[key] = line.replies.map((reply) => {
      const r: Record<string, unknown> = { ...reply };
      delete r.seq;
      delete r.slot;
      if (r.places && typeof r.places === 'object') {
        r.places = Object.fromEntries(Object.entries(r.places as Record<string, unknown>).map(([k, v]) => [c!.place(k) ?? k, v]));
      }
      if (typeof r.png === 'string' && typeof r.pngSha256 === 'string') {
        out.pngs[r.pngSha256] = r.png;
        delete r.png;
      }
      if (r.environment && !out.environment) out.environment = r.environment;
      return r;
    });
  }
  return out;
}

/** What a page asked that CI never did: said as a renderer that could not run would say it. */
export const NOT_RECORDED =
  'not recorded: this lagoon replays what the CI renderer answered, and this state was never rendered there. Open a declared state (or a flow) to see its frames';

/** The answers to [request] on [conversation], as the page should receive them; null when never recorded. */
export function replay(recording: Recording, conversation: Conversation, request: Record<string, unknown>): Record<string, unknown>[] | null {
  const key = conversation.ask(request);
  const slot = typeof request.slot === 'string' ? request.slot : '';
  // Unmounting needs nothing recorded: the renderer's answer is always the same.
  if (key === 'unmount') return [{ type: 'settled', seq: request.seq, slot, unmounted: true }];
  const answers = recording.answers[key];
  if (!answers) return null;
  return answers.map((a) => {
    const r: Record<string, unknown> = { ...a, seq: request.seq, slot };
    if (r.places && typeof r.places === 'object') {
      r.places = Object.fromEntries(Object.entries(r.places as Record<string, unknown>).map(([k, v]) => [conversation.slotAt(slot, k) ?? k, v]));
    }
    if (typeof r.pngSha256 === 'string' && recording.pngs[r.pngSha256]) r.png = recording.pngs[r.pngSha256];
    return r;
  });
}

/** The socket a page's native islands talk to when the lagoon is a recording (`recorded:<url>`). */
export class RecordedSocket {
  readyState = 0;
  failure?: string;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  #recording?: Recording;
  #conversation = new Conversation();

  /** [url]: where the recording is; `#<id>` is a `<script type="application/json">` of this page (a published lagoon carries it so). */
  constructor(url: string) {
    void (async () => {
      // Never before the caller has set its handlers: a socket opens later than its constructor returns.
      await Promise.resolve();
      try {
        if (url.startsWith('#')) {
          const text = document.getElementById(url.slice(1))?.textContent;
          if (!text) throw new Error('not in this page');
          this.#recording = JSON.parse(text) as Recording;
        } else {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
          this.#recording = (await res.json()) as Recording;
        }
        this.readyState = 1;
        this.onopen?.();
      } catch (e) {
        this.failure = `the recording ${url} could not be read: ${(e as Error).message}`;
        this.readyState = 3;
        this.onerror?.();
        this.onclose?.();
      }
    })();
  }

  send(text: string): void {
    const request = JSON.parse(text) as Record<string, unknown>;
    if (request.type === 'ack') return; // a pushed frame drawn: nothing is pushed here
    const answers = this.#recording ? replay(this.#recording, this.#conversation, request) : null;
    if (!answers) console.debug('motu: not recorded:', canonical(request).slice(0, 400));
    const out = answers ?? [{ type: 'error', seq: request.seq, code: 2, message: NOT_RECORDED }];
    // At the PACE the renderer answered (its own `ms`, a miss as long as a typical answer). The page keeps
    // only the latest wanted seed while a request is in flight, so its next request batches what changed
    // meanwhile, as it did against the renderer: answered at once, it would ask for in-between states one
    // key at a time, and those were never rendered.
    const ms = Math.min(1000, Number(out.find((m) => typeof m.ms === 'number')?.ms ?? 200));
    setTimeout(() => {
      for (const m of out) this.onmessage?.({ data: JSON.stringify(m) });
    }, ms);
  }

  close(): void {
    this.readyState = 3;
    this.onclose?.();
  }
}
