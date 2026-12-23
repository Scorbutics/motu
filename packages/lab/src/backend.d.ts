import type { Lab, LabFlow, LabStep, LabType } from './index';

export type Outcome = 'unreachable' | 'reply-lost' | 'killed' | { status: number };
export const OUTCOMES: string[];
/** Opt-in: the process dies while it waits for this call's answer. No `finally` runs. */
export const KILLED: 'killed';

/** What a state opens: the product's own database and stand-ins, under the lab's control. */
export interface BackendEnvironment {
  /** Requests waiting to be delivered, oldest first. Nothing may run until `deliver`. */
  queued(): Promise<Array<{ operation: string }>>;
  /** Deliver the oldest, `copies` times AT ONCE. */
  deliver(o: { copies: number }): Promise<void>;
  /** Make the next `times` calls matching `target` (on `METHOD host/path`) go wrong. */
  fail(target: RegExp, outcome: Outcome, times: number): void;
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

export interface BackendLab<E extends BackendEnvironment> {
  state(name: string, params: Record<string, LabType>, open: (params: any) => Promise<E> | E): BackendLab<E>;
  action(name: string, params: Record<string, LabType>, fire: (params: any, env: E) => unknown): BackendLab<E>;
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
  seam?: AssaySeam | null;
  rpcWrites?: Record<string, string[]>;
  corpus?: string | null;
  settleDeadlineMs?: number;
}): BackendLab<E>;
export function faultSweep(o: {
  calls: string[];
  outcomes?: string[];
  enter: LabFlow['enter'];
  steps: LabStep[];
  expect: Record<string, unknown>;
  skip?: Record<string, string>;
  known?: Record<string, { why: string; expect: Record<string, unknown> }>;
}): Record<string, LabFlow>;
