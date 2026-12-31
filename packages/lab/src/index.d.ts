// Hand-written declarations for @motujs/lab (plain .mjs, read by node and by bundlers alike).

/** The manifest's type language: scalars, `T?`, enums, records, `{ list: T }`, `{ optional: T }`, `{ record: {…} }`. */
export type LabType =
  | 'int' | 'number' | 'string' | 'bool' | 'json'
  | 'int?' | 'number?' | 'string?' | 'bool?' | 'json?'
  | ReadonlyArray<string | number>
  | { list: LabType }
  | { optional: LabType }
  | { record: { [field: string]: LabType } }
  | { [field: string]: LabType };

export type Capability = 'reset' | 'advance' | 'frames';

/** `note`: what it is, in one line. `calls`: the outside calls it changes the answers of. `setting`: the fact that says what it was last set to. */
export interface LabActionAbout { note?: string; calls?: string[]; setting?: string }

export interface Manifest {
  protocol: number;
  product: string;
  states: Record<string, { params: Record<string, LabType>; note?: string }>;
  actions: Record<string, { params: Record<string, LabType> } & LabActionAbout>;
  facts: Record<string, { type: LabType; push?: boolean }>;
  capabilities: Capability[];
  /** The product's own addresses, asked before judging. */
  endpoints?: Record<string, { url: string; health?: string }>;
  world?: LabWorld;
}

/** What each part of a lab's surroundings is, next to production. `calls`: the outside calls it answers. */
export type LabWorld = Record<string, { is: 'real' | 'replaced' | 'mocked' | 'off'; note?: string; calls?: string[] }>;
export type LabEndpoints = Record<string, string | { url: string; health?: string }>;
export const WORLD_KINDS: string[];
export interface EndpointHealth { name: string; url: string; ok: boolean; why?: string }
export function checkHealth(manifest: Manifest, opts?: { timeoutMs?: number }): Promise<EndpointHealth[]>;
export function whyDown(manifest: Manifest, opts?: { timeoutMs?: number }): Promise<string | null>;

export interface LabStep {
  fire?: { action: string; params?: Record<string, unknown> };
  advance?: number;
  /** fact -> the value it must read after this step. motu judges; the product only reports. */
  expect?: Record<string, unknown>;
}

export interface LabFlow {
  enter: { state: string; params?: Record<string, unknown> };
  steps: LabStep[];
  /** Facts the report gives with the verdict, read when the flow ends: measures, say. Nothing is judged on them. */
  show?: string[];
  /** Environment variables without which `motu lab check` cannot run it: could-not-run, not a failure. */
  needs?: string[];
}

export type LabFlows = Record<string, LabFlow> | Array<LabFlow & { name?: string }>;

export interface Finding { level: 'error' | 'warning'; flow: string; step?: number; message: string }

export const PROTOCOL: number;
export const VERBS: readonly string[];
export const CAPABILITIES: readonly Capability[];
export const ERRORS: Record<string, string>;

export function parseType(type: LabType, path?: string): unknown;
export function check(type: LabType | object, value: unknown, path?: string): string[];
export function mutants(type: LabType | object, value: unknown): Array<{ path: Array<string | number>; label: string; kind?: string; of?: string; added?: true; value: unknown }>;
export function show(type: LabType | object): string;

export function readManifest(raw: unknown): Manifest;
export function plainManifest(m: Manifest): Manifest;
export function has(m: Manifest, capability: Capability): boolean;

export function defineLabFlows<F extends LabFlows>(flows: F): F;
export function flowList(flows: LabFlows): Array<LabFlow & { name: string }>;
export function checkFlows(flows: LabFlows, manifest: Manifest): Finding[];

export interface LineChannel {
  send(line: string): void;
  onLine(cb: (line: string) => void): void;
  onClose(cb: (why?: string) => void): void;
  close(): void;
}
export function channelPair(): [LineChannel, LineChannel];

export class LabRefusal extends Error { code: string; param?: string; verb: string }
export class LabUnreachable extends Error {}
export class LabClient {
  constructor(channel: LineChannel, opts?: { timeoutMs?: number });
  manifest: Manifest | null;
  request(verb: string, args?: object, opts?: { timeoutMs?: number }): Promise<Record<string, unknown>>;
  describe(): Promise<Manifest>;
  enter(state: string, params?: object): Promise<unknown>;
  fire(action: string, params?: object): Promise<unknown>;
  advance(n: number): Promise<unknown>;
  reset(): Promise<unknown>;
  read(fact: string): Promise<unknown>;
  subscribe(fact: string): Promise<unknown>;
  unsubscribe(fact: string): Promise<unknown>;
  onEvent(cb: (e: { event: 'fact'; fact: string; value: unknown; at?: number }) => void): () => void;
  close(): void;
}

/** Thrown by a product's handler: well-typed params this product still cannot honour. */
export class Refuse extends Error { constructor(message: string, param?: string) }

export interface Lab {
  state(name: string, params: Record<string, LabType>, enter: (params: any, ctx: { settled(until: () => boolean | Promise<boolean>): void }) => unknown, about?: { note?: string }): Lab;
  action(name: string, params: Record<string, LabType>, fire: (params: any, ctx: { settled(until: () => boolean | Promise<boolean>): void }) => unknown, about?: LabActionAbout): Lab;
  fact(name: string, type: LabType, read: () => unknown, opts?: { push?: boolean }): Lab;
  reset(fn: () => unknown): Lab;
  advance(fn: (n: number) => unknown): Lab;
  manifest(): Manifest;
  serve(channel: LineChannel): Lab;
  /** Frame-driven hosts call this once per frame, between updates. */
  frame(): void;
  close(): void;
}
export function createLab(opts: {
  product: string;
  frameDriven?: boolean;
  frame?: () => number;
  settleDeadlineMs?: number;
  pollMs?: number;
  /** Called before each `describe`: register what depends on what is loaded. */
  onDescribe?: () => void;
  /** An open family of facts (`render.<slot>`): asked for a name not registered. */
  resolveFact?: (name: string) => { type: LabType; read: () => unknown } | null;
  endpoints?: LabEndpoints | (() => LabEndpoints);
  world?: LabWorld;
}): Lab;

export interface LabReport {
  exit: 0 | 1 | 2;
  error?: string;
  manifest: Manifest | null;
  static: Finding[];
  flows: Array<{
    name: string;
    status: 'held' | 'failed' | 'could-not-run';
    error?: string;
    steps: Array<{ step: number; settleMs?: number; error?: string; mismatches?: Array<{ fact: string; expected: unknown; actual: unknown }>; facts?: Record<string, unknown> }>;
    mutation?: { status: 'held' | 'partial' | 'constant' | 'unproven' | 'nothing-to-mutate' | 'could-not-run'; killed: string[]; survived: string[]; unproven: Array<{ label: string; why: string; added?: boolean }>; error?: string };
  }>;
}
export function runLabFlows(opts: {
  open: () => LabClient | Promise<LabClient>;
  restartable?: boolean;
  /** The first `open()` finds the product where the flows start: no `reset` before the first run. Default: `restartable`. */
  fresh?: boolean;
  flows: LabFlows;
  mutate?: boolean;
  trace?: boolean;
  budgetMs?: number;
  onFlow?: (flow: LabReport['flows'][number]) => void;
}): Promise<LabReport>;
/** The same on `jobs` products side by side, each started by `open` and kept from flow to flow. */
export function runLabFlowsBeside(opts: Omit<Parameters<typeof runLabFlows>[0], 'restartable' | 'fresh'> & { jobs?: number }): Promise<LabReport>;
/** One step of a flow, or its `enter`, on a connected client, judged as `runLabFlows` judges it. Throws `LabUnreachable`. */
export function runLabStep(
  client: LabClient,
  step: LabStep & { enter?: LabFlow['enter'] },
  opts?: { budgetMs?: number; timeoutMs?: number },
): Promise<{ refused?: string; settleMs?: number; mismatches: Array<{ fact: string; expected: unknown; actual: unknown }> }>;
export function formatReport(report: LabReport): string;

/** A text matcher, case-insensitive: every clause must hold, and a fact that is not a string fails it. */
export type Matcher = { $contains?: string; $notContains?: string };
export function settle(check: () => boolean | Promise<boolean>, budgetMs: number, pollMs?: number): Promise<boolean>;
export function matches(expected: unknown, actual: unknown): boolean;
export function isMatcher(expected: unknown): expected is Matcher;
export function unknownMatchers(expected: unknown): string[];
export function judgeExpect(o: {
  readFacts: (names: string[]) => Promise<Record<string, unknown>>;
  phases: Array<Record<string, unknown>>;
  budgetMs: number;
  pollMs?: number;
}): Promise<{ mismatches: Array<{ fact: string; expected: unknown; actual: unknown }>; last: Record<string, unknown> }>;
export const MUTANT_STRING: string;
export function mutateJson(value: unknown, kind?: 'crude' | 'typed'): unknown;
export type MutantOutcome = { kind: 'held' } | { kind: 'killed' } | { kind: 'broke'; why: string };
export function mutantOutcome(run: { held: boolean; crashed?: string | null; error?: string | null; mismatches?: number }): MutantOutcome;
export function mutationVerdict(crude: MutantOutcome, typed?: MutantOutcome | null):
  | { verdict: 'killed' }
  | { verdict: 'constant'; via: 'crude' | 'typed'; crudeWhy?: string }
  | { verdict: 'unproven'; why: string; typedBroke: boolean };

// ── probe: the channels of a running product, from its system calls (strace -f -ttt -yy) ──
export const PROBE_SYSCALLS: string[];
export function straceArgs(outFile: string): string[];
export interface ProbeReport {
  lines: number; seconds: number; cwd: string; launched: string[]; stacks: Record<string, string[]>; absent: string[]; systemOpens: number;
  lab: { port: number | null; stdio: boolean };
  reachIn: { stdin: { reads: number; bytes: number; from: string | null; lab?: boolean } | null; filesRead: { dir: string; where: string; files: number; opens: number; bytes: number; sample: string[] }[]; listed: { path: string; where: string; count: number }[]; watched: { path: string; where: string }[]; listening: object[]; input: string[] };
  witness: { stdout: object | null; stderr: object | null; filesWritten: { path: string; where: string; opens: number; created: boolean; bytes: number }[]; removed: { path: string; where: string; count: number }[]; gpu: string[]; audio: string[]; camera: string[]; terminal: string[] };
  both: { connections: { kind: string; endpoint: string; role?: string; connects: number; refused: number; accepts: number; bytesIn: number; bytesOut: number }[]; databases: { kind: string; endpoint: string; read?: number; written?: number }[] };
  runtime?: { root: string; files: number; opens: number; listed: number }[];
  caches?: string[];
  steps: { label: string; read: string[]; written: string[]; removed: string[]; connections: string[] }[];
}
export function createProbe(opts?: { cwd?: string; home?: string; labPort?: number | null; labStdio?: boolean; ignore?: RegExp[] }): {
  line(raw: string): void;
  setSteps(steps: { label: string; from: number; to: number }[]): void;
  report(): ProbeReport;
};
export function formatProbe(report: ProbeReport, opts?: { color?: { bold?(s: string): string; dim?(s: string): string; yellow?(s: string): string } }): string;
