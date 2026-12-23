// @motujs/native-islands — What a screen is waiting for once Android runs and before its first picture.

/** One request this page sent its renderer, kept from when it was sent to its answer (NrpClient.requests). */
export interface NativeRequest {
  seq: number;
  type: string;
  action?: string;
  slot?: string;
  /** A mount's composable or layout. */
  target?: string;
  /** `performance.now()` when it was sent; how long its answer took, once there. */
  at: number;
  ms?: number;
  error?: string;
}

export interface DrawingStep { label: string; state: 'done' | 'now' | 'todo' | 'failed'; ms?: number }
export interface Drawing {
  steps: DrawingStep[];
  /** Something to tell the person: it failed, it has not answered for long, or only for a while. */
  trouble?: { level: 'failed' | 'stuck' | 'slow'; text: string; detail: string };
}

/** One step for this long: said. A phone takes 10-15 s to open an app the first time. */
export const SLOW_STEP_MS = 20_000;
/** And for this long: most likely it never will. */
export const STUCK_STEP_MS = 45_000;
/** A renderer in the browser that fetched files this recently is loading, however long its request takes. */
const LOADING_MS = 5_000;
/** A request that has loaded files for this long says so. */
const LOADING_SHOWN_MS = 2_000;

/** What a renderer in this browser is at: `ms` on its request, files last fetched for it `sinceFetch` ms ago. */
export function browserHealth(ms: number, sinceFetch: number): 'ok' | 'stuck' | 'loading' {
  if (sinceFetch < Math.min(ms, LOADING_MS)) return ms > LOADING_SHOWN_MS ? 'loading' : 'ok';
  return ms > STUCK_STEP_MS ? 'stuck' : 'ok';
}

/** `dev.example.hello.BalanceListKt.BalanceList` -> `balance list`; `com.example:layout/row_item` -> `row item`. */
export function partName(target: string): string {
  return (target.split(/[./]/).pop() ?? target).replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
}

function labelOf(r: NativeRequest): string | null {
  if (r.type === 'display') return 'Set the screen size';
  if (r.type === 'app' && r.action === 'launch') return 'Open the app';
  if (r.type === 'mount') return `Draw the ${partName(r.target ?? r.slot ?? 'island')}`;
  return null;
}

const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;

/**
 * The steps between "Android runs" and the first picture, from the requests themselves: nothing here is
 * estimated. The renderer takes requests one at a time, so the oldest unanswered one is under way and
 * the ones behind it wait their turn. [start]: when this screen began to wait.
 */
export function drawing(requests: readonly NativeRequest[], start: number, now: number): Drawing {
  // A request made again (a display changed twice, an island mounted again) is the same step: the latest counts.
  const latest = new Map<string, { label: string; r: NativeRequest }>();
  for (const r of requests) {
    const label = r.at >= start ? labelOf(r) : null;
    if (label) latest.set(r.type === 'mount' ? `mount ${r.slot}` : label, { label, r });
  }
  const listed = [...latest.values()];
  const under = listed.filter(({ r }) => r.ms == null).sort((a, b) => a.r.at - b.r.at)[0]?.r;
  const steps: DrawingStep[] = listed.map(({ label, r }) => ({
    label,
    state: r.error != null ? 'failed' : r.ms != null ? 'done' : r === under ? 'now' : 'todo',
    ...(r.ms != null ? { ms: r.ms } : {}),
  }));
  const failed = listed.filter(({ r }) => r.error != null);
  // It is under way since the answer before it, not since it was sent.
  const lastAnswer = Math.max(start, ...listed.map(({ r }) => (r.ms != null ? r.at + r.ms : start)));
  const waited = now - Math.max(lastAnswer, under?.at ?? 0);
  const last: DrawingStep = { label: 'Show the first picture', state: under || failed.length || !listed.length ? 'todo' : 'now' };
  steps.push(last);
  const current = steps.find((s) => s.state === 'now');
  if (current) current.ms = waited;

  const detail = [
    ...failed.map(({ label, r }) => `${label}: ${r.error}`),
    ...steps.filter((s) => s.state !== 'failed').map((s) => `${s.label}: ${s.state === 'done' ? `done in ${seconds(s.ms ?? 0)}` : s.state === 'now' ? `no answer for ${seconds(waited)}` : 'not started'}`),
  ].join('\n');
  if (failed.length && !under) {
    const more = failed.length > 1 ? ` (and ${failed.length - 1} more)` : '';
    return { steps, trouble: { level: 'failed', text: `${failed[0].label}${more}: ${failed[0].r.error!.split('\n')[0].slice(0, 240)}`, detail } };
  }
  const what = current === last ? 'The app answered, but its first picture has not come' : current ? `“${current.label}” has not answered` : 'This screen has asked for nothing yet';
  if (waited >= STUCK_STEP_MS) return { steps, trouble: { level: 'stuck', text: `${what} for ${seconds(waited)}. It is probably stuck: reload to start again.`, detail } };
  if (waited >= SLOW_STEP_MS) return { steps, trouble: { level: 'slow', text: `${what} for ${seconds(waited)}. That is longer than usual, but it may still come.`, detail } };
  return { steps };
}
