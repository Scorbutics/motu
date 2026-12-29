import type { Lab, LabEndpoints, LabFlow, LabStep, LabType, LabWorld } from './index';

export type Outcome = 'unreachable' | 'reply-lost' | 'killed' | { status: number };
export const OUTCOMES: string[];
/** Opt-in: the process dies while it waits for this call's answer. No `finally` runs. */
export const KILLED: 'killed';

/** What a state opens: the product's own database and stand-ins, under the lab's control. */
export interface BackendEnvironment {
  /** Requests waiting to be delivered, oldest first. Nothing may run until `deliver`. */
  queued(): Promise<Array<{ operation: string }>>;
  /** Deliver the oldest, `copies` times AT ONCE. Resolves when it is over; with `holds` motu does not wait for it. */
  deliver(o: { copies: number }): Promise<void>;
  /** Make `times` calls matching `target` (on `METHOD host/path`) go wrong, once `after` of them went through (0 unless the lab declares `after`). */
  fail(target: RegExp, outcome: Outcome, times: number, after?: number): void;
  /** With `holds`: once `after` matching calls went through, every further one waits, unanswered. */
  hold?(target: RegExp, after: number): void | Promise<void>;
  /** With `holds`: answer the `times` oldest held calls, the next ones still wait; null: answer them all and hold no more. */
  release?(times: number | null): void | Promise<void>;
  /** With `holds`: the calls waiting now, oldest first, as `METHOD host/path`. */
  held?(): string[];
  /** With `holds`: is anything started still moving, neither over nor waiting on a held call? Write it when one
   *  delivery makes several calls at once: by default motu counts one held call per delivery. */
  busy?(): boolean;
  /** With `served`: each call that arrived, oldest first. `answer`: a status, or "unanswered" for one nothing here answers. */
  received?(): Array<{ call: string; answer: string }>;
  /** Faults no call has met yet. */
  unmetFaults(): string[];
  /** Calls nothing in this environment could answer. */
  undeclared?(): string[];
  tick?(job: string): Promise<void>;
  elapse?(minutes: number): Promise<void>;
  close(): Promise<void>;
}

/** The parts of assay's `.assay/operations.json` read here. */
export interface AssayDeclaration { operations: Record<string, { calls?: string[] }> }
/** The parts of `@scorbutics/assay-seam` used here. */
export interface AssaySeam { LEDGER_TAG: string; setLedgerSink(sink: (entry: any) => void): unknown }

/** `settled(fn)`: the answer waits until `fn` holds. For work that goes on by itself after the handler. */
export interface SettleContext { settled(until: () => boolean | Promise<boolean>): void }

export interface BackendLab<E extends BackendEnvironment> {
  state(name: string, params: Record<string, LabType>, open: (params: any, ctx: SettleContext) => Promise<E> | E, about?: { note?: string }): BackendLab<E>;
  action(name: string, params: Record<string, LabType>, fire: (params: any, env: E, ctx: SettleContext) => unknown, about?: { note?: string }): BackendLab<E>;
  fact(name: string, type: LabType, read: (env: E) => unknown): BackendLab<E>;
  lab: Lab;
  close(): Promise<void>;
}

export function declaredCalls(declaration: AssayDeclaration, operations?: string[]): string[];
export function callPattern(call: string): RegExp;
export function createBackendLab<E extends BackendEnvironment>(o: {
  product: string;
  declaration: AssayDeclaration;
  operations?: string[];
  jobs?: string[];
  clock?: boolean;
  /** `OUTCOMES` by default. */
  outcomes?: string[];
  /** `fail` takes `after`. */
  after?: boolean;
  /** The environments can keep a call waiting: `hold`, `release`, `held`. */
  holds?: boolean;
  /** The product is up for a person to use: its operations start by themselves. The environments then have `busy`
   *  and `received`; `queued` and `deliver` are never called. */
  served?: boolean;
  /** What is real here. Every declared call must be under one entry's `calls`. */
  world?: LabWorld;
  endpoints?: LabEndpoints | (() => LabEndpoints);
  seam?: AssaySeam | null;
  rpcWrites?: Record<string, string[]>;
  corpus?: string | null;
  /** How long a handler's `settled` may take. 30000 by default. */
  settleDeadlineMs?: number;
}): BackendLab<E>;
export function faultSweep(o: {
  calls: string[];
  outcomes?: string[];
  /** Which of a call's matches to break, by how many go through first. `[0]` by default. */
  after?: number[] | Record<string, number[]>;
  enter: LabFlow['enter'];
  steps: LabStep[];
  expect: Record<string, unknown>;
  skip?: Record<string, string>;
  known?: Record<string, { why: string; expect: Record<string, unknown> }>;
}): Record<string, LabFlow>;
