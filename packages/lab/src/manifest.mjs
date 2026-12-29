// The MANIFEST a product answers `describe` with, and the protocol's fixed vocabulary.
//
// motu never knows what `warp` means. It knows the product declared a state named `warp`, typed its
// params, and promised to say when it has settled. Everything here is about checking that promise is
// well-formed — never about what a state does, which is the product's alone.

import { parseType } from './types.mjs';

export const PROTOCOL = 1;

/** The verbs. Fixed; none of them names anything in a product's domain. */
export const VERBS = ['describe', 'enter', 'fire', 'advance', 'read', 'subscribe', 'unsubscribe', 'reset'];

/**
 * Optional abilities. A verb that needs one a product lacks is refused with `missing-capability`, and a
 * check that needs it reports COULD NOT RUN (exit 2) — a product without a reset is not wrong, and
 * must never read as if it were.
 *
 *   reset    — `reset` returns the product to its initial state in-process
 *   advance  — `advance(n)` runs n deterministic steps (frames, ticks) without real time
 *   frames   — every answer and pushed fact carries `at`, the step it was observed on
 */
export const CAPABILITIES = ['reset', 'advance', 'frames'];

/**
 * What a part of the world a lab runs in IS, next to production. "Mocked or real" is not enough: a real
 * SQLite where production has PostgreSQL is neither.
 *
 *   real      — what production runs
 *   replaced  — a real thing, not production's (another database, a local disk)
 *   mocked    — a stand-in answers
 *   off       — not there: nothing in this lab reaches it
 */
export const WORLD_KINDS = ['real', 'replaced', 'mocked', 'off'];

/** The refusal codes an answer may carry. */
export const ERRORS = {
  'unknown-verb': 'the verb is not one of the protocol\'s',
  'unknown-state': 'the product declares no such state',
  'unknown-action': 'the product declares no such action',
  'unknown-fact': 'the product declares no such fact',
  'bad-params': 'the params do not conform to the declared types',
  'missing-capability': 'the verb needs a capability the product did not declare',
  refused: 'the product cannot enter this state with these params (e.g. a map that does not exist)',
  unsettled: 'the state never settled within the product\'s own deadline',
  failed: 'the handler threw',
};

/**
 * Validate a manifest and return it with every type parsed (`$params` / `$type` beside the raw ones).
 * Throws an Error listing EVERY problem, not the first: a product author fixing a manifest wants the
 * whole list at once.
 */
export function readManifest(raw) {
  const problems = [];
  const fail = (m) => problems.push(m);
  if (!raw || typeof raw !== 'object') throw new Error('manifest: not an object');
  if (raw.protocol !== PROTOCOL) fail(`protocol: this motu speaks ${PROTOCOL}, the product answered ${JSON.stringify(raw.protocol)}`);
  if (typeof raw.product !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/i.test(raw.product)) fail(`product: wants a name made of letters, digits, ".", "_" or "-", got ${JSON.stringify(raw.product)}`);
  const out = { protocol: raw.protocol, product: raw.product, states: {}, actions: {}, facts: {}, capabilities: [] };

  const params = (where, def) => {
    const p = def?.params ?? {};
    if (!p || typeof p !== 'object' || Array.isArray(p)) { fail(`${where}.params: wants an object of named params`); return null; }
    try { return parseType({ record: p }, `${where}.params`); } catch (e) { fail(e.message); return null; }
  };
  for (const [kind, into] of [['states', out.states], ['actions', out.actions]]) {
    for (const [name, def] of Object.entries(raw[kind] ?? {})) {
      if (!/^[a-z0-9][\w.-]*$/i.test(name)) fail(`${kind}.${name}: not a usable name`);
      const $params = params(`${kind}.${name}`, def);
      if (def?.note !== undefined && typeof def.note !== 'string') fail(`${kind}.${name}.note: wants a string`);
      into[name] = { ...def, params: def?.params ?? {}, $params };
    }
  }
  for (const [name, def] of Object.entries(raw.facts ?? {})) {
    if (!/^[a-z0-9][\w.-]*$/i.test(name)) fail(`facts.${name}: not a usable name`);
    let $type = null;
    if (def?.type === undefined) fail(`facts.${name}: has no type`);
    else try { $type = parseType(def.type, `facts.${name}.type`); } catch (e) { fail(e.message); }
    out.facts[name] = { ...def, push: Boolean(def?.push), $type };
  }
  for (const [name, def] of Object.entries(out.actions)) {
    if (def.calls !== undefined && !(Array.isArray(def.calls) && def.calls.length && def.calls.every((c) => typeof c === 'string'))) fail(`actions.${name}.calls: wants a list of outside calls`);
    if (def.setting !== undefined && !Object.hasOwn(out.facts, def.setting)) fail(`actions.${name}.setting: wants a declared fact, got ${JSON.stringify(def.setting)}`);
  }
  for (const c of raw.capabilities ?? []) {
    if (!CAPABILITIES.includes(c)) fail(`capabilities: "${c}" is not one (${CAPABILITIES.join(', ')})`);
    else out.capabilities.push(c);
  }
  // Both optional, and absent from the result when absent: a game has neither.
  const table = (key) => {
    const t = raw[key];
    if (t === undefined || t === null) return [];
    if (typeof t !== 'object' || Array.isArray(t)) { fail(`${key}: wants an object keyed by name`); return []; }
    out[key] = {};
    return Object.entries(t);
  };
  for (const [name, def] of table('endpoints')) {
    const e = typeof def === 'string' ? { url: def } : def ?? {};
    for (const k of ['url', 'health']) {
      if (k === 'health' && e.health === undefined) continue;
      if (typeof e[k] !== 'string' || !/^https?:$/.test(URL.canParse(e[k]) ? new URL(e[k]).protocol : '')) fail(`endpoints.${name}.${k}: wants an http(s) address, got ${JSON.stringify(e[k])}`);
    }
    out.endpoints[name] = { url: e.url, ...(e.health === undefined ? {} : { health: e.health }) };
  }
  for (const [name, def] of table('world')) {
    if (!WORLD_KINDS.includes(def?.is)) fail(`world.${name}.is: wants one of ${WORLD_KINDS.join(', ')}, got ${JSON.stringify(def?.is)}`);
    if (def?.note !== undefined && typeof def.note !== 'string') fail(`world.${name}.note: wants a string`);
    if (def?.calls !== undefined && !(Array.isArray(def.calls) && def.calls.every((c) => typeof c === 'string'))) fail(`world.${name}.calls: wants a list of strings`);
    out.world[name] = { ...def };
  }
  if (!Object.keys(out.states).length) fail('states: a product with no state cannot be put anywhere — declare at least one');
  if (problems.length) {
    const err = new Error(`the product's manifest is not usable:\n  - ${problems.join('\n  - ')}`);
    err.problems = problems;
    throw err;
  }
  return out;
}

/** The manifest without the parsed types — what is written to the generated file. */
export function plainManifest(m) {
  const strip = (o) => Object.fromEntries(Object.entries(o).map(([k, { $params, $type, ...rest }]) => [k, rest]));
  return { protocol: m.protocol, product: m.product, states: strip(m.states), actions: strip(m.actions), facts: strip(m.facts), capabilities: [...m.capabilities], ...(m.endpoints ? { endpoints: m.endpoints } : {}), ...(m.world ? { world: m.world } : {}) };
}

export const has = (manifest, capability) => manifest.capabilities.includes(capability);
