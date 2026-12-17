// THE JUDGE'S RULES — shared by every runner motu has: `motu lab` against a product, and the web
// lagoon's region flows (which is where most of these rules were learned, one bug at a time).
//
//   settle         an expectation may become true a little after its step; poll it within a budget
//   matchers       what "expected" may say beyond equality: `{ $contains }`, `{ $notContains }` (a string or a list)
//   judgeExpect    read facts until a step's expectations hold or the budget runs out, phase by phase
//   mutateJson     a value the product cannot mistake for the original (crude), or one of its type
//   mutantOutcome  did a mutant KILL the assertion, SURVIVE it, or BREAK the product?
//   mutationVerdict  a step's verdict from its crude mutant, and its typed one when the crude broke
//
// The runners keep their own wording; the decisions are made here, once.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Poll `check` every `pollMs` within `budgetMs`, then answer it once more.
 *
 * Polling keeps a check exactly as strict — it still fails if the claim never becomes true — while
 * removing the race a single fixed wait bakes in (a store subscriber, an effect, a render pass, a
 * frame that lands a tick later).
 */
export async function settle(check, budgetMs, pollMs = 50) {
  const until = Date.now() + budgetMs;
  for (;;) {
    if (await check()) return true;
    if (Date.now() >= until) return check();
    await sleep(pollMs);
  }
}

// ── Matchers ────────────────────────────────────────────────────────────────────────────────────

const MATCHERS = {
  // CASE-INSENSITIVE: what a person reads does not change when a stylesheet uppercases a caption
  // (`innerText` reports what `text-transform` produced). A wrong value still fails.
  // A LIST is every one of them (`$contains`) or none of them (`$notContains`): several lines of one
  // screen in one step, instead of one step each.
  $contains: (actual, needle) => typeof actual === 'string' && [needle].flat().every((n) => actual.toLowerCase().includes(String(n).toLowerCase())),
  $notContains: (actual, needle) => typeof actual === 'string' && [needle].flat().every((n) => !actual.toLowerCase().includes(String(n).toLowerCase())),
};

/** An expectation that is a matcher, not a value: an object whose keys are all known `$` matchers. */
export function isMatcher(expected) {
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)) return false;
  const keys = Object.keys(expected);
  return keys.length > 0 && keys.every((k) => k in MATCHERS);
}

/** The `$` keys of an object that are not matchers — for the static check to name. */
export function unknownMatchers(expected) {
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)) return [];
  const keys = Object.keys(expected);
  if (!keys.some((k) => k.startsWith('$'))) return [];
  return keys.filter((k) => !(k in MATCHERS));
}

/**
 * Does `actual` satisfy `expected`? Equality (by JSON) unless `expected` is a matcher, whose clauses
 * must ALL hold. A string matcher on something that is not a string fails — "nothing rendered" is not
 * "a render without that text".
 */
export function matches(expected, actual) {
  if (isMatcher(expected)) return Object.entries(expected).every(([m, arg]) => MATCHERS[m](actual, arg));
  return JSON.stringify(expected) === JSON.stringify(actual);
}

/**
 * Read facts until every expectation of a step holds, or each phase's budget runs out.
 *
 * PHASES run in order, each with the full budget — the web lane settles a step's keys before its
 * renders, and a later phase must not eat an earlier one's time.
 *
 * @param {object} o
 * @param {(names: string[]) => Promise<Record<string, unknown>>} o.readFacts  one poll's reading of
 *   the facts named — a runner may batch (the web reads every key from one snapshot)
 * @param {Array<Record<string, unknown>>} o.phases  fact -> expected (a value or a matcher)
 * @param {number} o.budgetMs
 * @returns {Promise<{ mismatches: Array<{ fact: string, expected: unknown, actual: unknown }>, last: Record<string, unknown> }>}
 */
export async function judgeExpect({ readFacts, phases, budgetMs, pollMs = 50 }) {
  const mismatches = [];
  const last = {};
  for (const expect of phases) {
    const entries = Object.entries(expect ?? {});
    if (!entries.length) continue;
    const names = entries.map(([fact]) => fact);
    let seen = {};
    await settle(async () => {
      seen = await readFacts(names);
      return entries.every(([fact, expected]) => matches(expected, seen[fact]));
    }, budgetMs, pollMs);
    Object.assign(last, seen);
    for (const [fact, expected] of entries) if (!matches(expected, seen[fact])) mismatches.push({ fact, expected, actual: seen[fact] });
  }
  return { mismatches, last };
}

// ── Mutation ────────────────────────────────────────────────────────────────────────────────────

export const MUTANT_STRING = '__motu_mutant__';

/**
 * A mutant of a JSON value whose type motu cannot see.
 *
 * CRUDE (the default): a value the product cannot mistake for the original — `null`, or a sentinel
 * string when the original was already null. Deliberately crude: subtlety would only let a mutant
 * reproduce the original behaviour by accident, which turns a tautology into a pass.
 *
 * TYPED: another value of the same type, for when the crude one BREAKS the product (an app that throws
 * on `null`). Scalars only — an object or array has no "other value" that is not a guess about its
 * shape — so `undefined` means there is no typed mutant.
 */
export function mutateJson(value, kind = 'crude') {
  if (kind === 'crude') return value === null || value === undefined ? MUTANT_STRING : null;
  if (typeof value === 'string') return value === MUTANT_STRING ? `${MUTANT_STRING.slice(0, -2)}_2__` : MUTANT_STRING;
  if (typeof value === 'number' && Number.isFinite(value)) return value + 7919;
  if (typeof value === 'boolean') return !value;
  return undefined;
}

/**
 * What one mutant run proves.
 *
 *   held    — every assertion still held: the assertion did not depend on what was mutated
 *   killed  — an assertion failed on what it read, and nothing broke
 *   broke   — the product crashed, refused or errored: the assertion was never fairly evaluated, so
 *             the run proves NOTHING either way. Counting it as a kill is how a step asserting a
 *             constant was once credited with discriminating (a crash that empties a slot is a
 *             mismatch too).
 *
 * @param {{ held: boolean, crashed?: string|null, error?: string|null, mismatches?: number }} run
 */
export function mutantOutcome(run) {
  if (run.held) return { kind: 'held' };
  if (run.crashed) return { kind: 'broke', why: run.crashed };
  if (run.error && !run.mismatches) return { kind: 'broke', why: run.error };
  return { kind: 'killed' };
}

/**
 * A step's mutation verdict, from its crude mutant's outcome and — consulted only when the crude one
 * broke — its typed mutant's.
 *
 *   killed    — the assertion depends on the input
 *   constant  — it held under a changed input: it asserts a constant (`via` says which mutant showed it)
 *   unproven  — every mutant broke the product; nothing was evaluated (`why`, and `typedBroke`)
 */
export function mutationVerdict(crude, typed = null) {
  if (crude.kind === 'held') return { verdict: 'constant', via: 'crude' };
  if (crude.kind === 'killed') return { verdict: 'killed' };
  if (typed && typed.kind !== 'broke') {
    return typed.kind === 'killed' ? { verdict: 'killed' } : { verdict: 'constant', via: 'typed', crudeWhy: crude.why };
  }
  return { verdict: 'unproven', why: crude.why, typedBroke: Boolean(typed) };
}
