// A RECORDED renderer: a lagoon with no renderer behind it, answering from what one answered before.
//
// The iOS renderer runs only where Apple's frameworks do (the Simulator, on macOS CI). While CI's checks
// drive it, it appends every request it answered, with its answers, to a recording (one JSON line each:
// swift/Sources/MotuProtocol/Nrp.swift `Recorder`). `buildRecording` turns those lines into a file a
// published lagoon carries; `RecordedSocket` plays it back in the viewer's browser. A page that asks
// what CI asked gets what CI got, frame for frame: every declared state and every flow step the checks
// went through. Anything else is answered with an error that says so; nothing is made up.
//
// THE KEY is the whole conversation on one connection so far: every request since the page connected,
// without its `seq`, its slots named by order of appearance, and the display's requested size left out
// (the renderer answers with its own). A region's screen is the reason: one island's answer is the whole
// screen, so it depends on what the OTHER islands mounted before it. A lagoon state opened twice asks the
// same things in the same order, so it finds the same answers.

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
  /** Conversation key → the answers, slots named by order of appearance (`#0`, `#1`, …), frames by hash. */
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

/** 64 bits of FNV-1a, as hex: a conversation's key. */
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

/** One connection's conversation as it goes: each request moves the key. */
export class Conversation {
  #slots = new Map<string, string>();
  #names = new Map<string, string>();
  #key = 'start';

  /** The request as it is keyed (no seq, slots by order of appearance, no requested display size). */
  #normal(request: Record<string, unknown>): Record<string, unknown> {
    const { seq: _seq, ...rest } = request;
    if (typeof rest.slot === 'string' && rest.slot) rest.slot = this.slot(rest.slot);
    if (rest.type === 'display') {
      delete rest.width;
      delete rest.height;
    }
    return rest;
  }

  /** The slot's name in the recording (`#n`), given on first sight. */
  slot(name: string): string {
    let n = this.#slots.get(name);
    if (n === undefined) {
      n = `#${this.#slots.size}`;
      this.#slots.set(name, n);
      this.#names.set(n, name);
    }
    return n;
  }

  /** The page's own name for a recorded slot. */
  name(recorded: string): string {
    return this.#names.get(recorded) ?? recorded;
  }

  /** The key of the conversation once [request] is asked. */
  ask(request: Record<string, unknown>): string {
    this.#key = hash(`${this.#key}\n${canonical(this.#normal(request))}`);
    return this.#key;
  }
}

/** A recording from the renderer's lines (JSON text, one per line, as appended during the checks). */
export function buildRecording(text: string): Recording {
  const out: Recording = { v: 1, answers: {}, pngs: {} };
  const conversations = new Map<number, Conversation>();
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    const line = JSON.parse(raw) as RecordedLine;
    let c = conversations.get(line.conn);
    if (!c) conversations.set(line.conn, (c = new Conversation()));
    const key = c.ask(line.request);
    out.answers[key] = line.replies.map((reply) => {
      const r: Record<string, unknown> = { ...reply };
      delete r.seq;
      if (typeof r.slot === 'string' && r.slot) r.slot = c!.slot(r.slot);
      if (r.places && typeof r.places === 'object') {
        r.places = Object.fromEntries(Object.entries(r.places as Record<string, unknown>).map(([k, v]) => [c!.slot(k), v]));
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
  'not recorded: this lagoon replays what the CI renderer answered, and this was never asked there. Open a declared state (or a flow) to see its frames';

/** The answers to [request] on [conversation], as the page should receive them; null when never recorded. */
export function replay(recording: Recording, conversation: Conversation, request: Record<string, unknown>): Record<string, unknown>[] | null {
  const answers = recording.answers[conversation.ask(request)];
  if (!answers) return null;
  return answers.map((a) => {
    const r: Record<string, unknown> = { ...a, seq: request.seq };
    if (typeof r.slot === 'string' && r.slot) r.slot = conversation.name(r.slot);
    if (r.places && typeof r.places === 'object') {
      r.places = Object.fromEntries(Object.entries(r.places as Record<string, unknown>).map(([k, v]) => [conversation.name(k), v]));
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
    const out = answers ?? [{ type: 'error', seq: request.seq, code: 2, message: NOT_RECORDED }];
    // Asynchronously, as a socket delivers: the page has registered its waiter by then.
    queueMicrotask(() => {
      for (const m of out) this.onmessage?.({ data: JSON.stringify(m) });
    });
  }

  close(): void {
    this.readyState = 3;
    this.onclose?.();
  }
}
