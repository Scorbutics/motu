// The manifest's TYPE LANGUAGE — what a state's params, an action's params and a fact's value may be.
//
// WHY THIS SMALL. Records and lists are needed (a PSDK party is a list of `{ species, level }`), and
// that is where it stops: no unions, no references, no recursion, no constraints beyond an enum. A
// type here exists for two jobs only — refusing evidence that names a param wrongly, and making a
// MUTANT of a value (`mutants` below) so the judge can ask whether an assertion depends on it. Both
// stay decidable and obvious at this size; a schema language would buy expressiveness neither needs.
//
//   'int' | 'number' | 'string' | 'bool'      scalars
//   'json'                                     any JSON value — for a value whose type lives only in the
//                                              product's own source (a web region key typed by TypeScript).
//                                              Mutated as the web lagoon always did: a CRUDE mutant (null,
//                                              or a sentinel) and, for a scalar, a TYPED one consulted when
//                                              the crude one breaks the product (verdict.mjs).
//   'int?'  (any scalar + '?')                 optional — the value may be absent or null
//   ['A', 'B', 3]                              enum of literal strings/numbers
//   { x: 'int', y: 'int' }                     record (every field required unless its type is optional)
//   { list: T }                                list of T
//   { optional: T }                            optional of any type (the '?' suffix is the short form)
//   { record: { … } }                          a record spelled explicitly — needed only for a record
//                                              whose sole field is named `list`, `optional` or `record`

import { mutateJson } from './verdict.mjs';

const SCALARS = new Set(['int', 'number', 'string', 'bool', 'json']);
const RESERVED = new Set(['list', 'optional', 'record']);

/**
 * Normalise a type to its explicit form, or throw with the path that is wrong.
 * @returns {{kind:'scalar',name:string}|{kind:'enum',values:Array<string|number>}|{kind:'record',fields:Record<string,any>}|{kind:'list',of:any}|{kind:'optional',of:any}}
 */
export function parseType(type, path = 'type') {
  if (typeof type === 'string') {
    if (type.endsWith('?')) return { kind: 'optional', of: parseType(type.slice(0, -1), path) };
    if (!SCALARS.has(type)) throw new TypeError(`${path}: "${type}" is not a type (scalars: ${[...SCALARS].join(', ')}, with an optional "?")`);
    return { kind: 'scalar', name: type };
  }
  if (Array.isArray(type)) {
    if (!type.length) throw new TypeError(`${path}: an enum needs at least one value`);
    for (const v of type) {
      if (typeof v !== 'string' && typeof v !== 'number') throw new TypeError(`${path}: an enum holds strings and numbers, got ${JSON.stringify(v)}`);
    }
    if (new Set(type).size !== type.length) throw new TypeError(`${path}: an enum lists a value twice`);
    return { kind: 'enum', values: [...type] };
  }
  if (type && typeof type === 'object') {
    const keys = Object.keys(type);
    if (keys.length === 1 && keys[0] === 'list') return { kind: 'list', of: parseType(type.list, `${path}.list`) };
    if (keys.length === 1 && keys[0] === 'optional') return { kind: 'optional', of: parseType(type.optional, `${path}.optional`) };
    if (keys.length === 1 && keys[0] === 'record') {
      if (!type.record || typeof type.record !== 'object' || Array.isArray(type.record)) throw new TypeError(`${path}.record: wants an object of fields`);
      return record(type.record, `${path}.record`);
    }
    for (const k of keys) {
      if (RESERVED.has(k)) throw new TypeError(`${path}: a record field named "${k}" beside other fields is ambiguous — spell the record { record: { … } }`);
    }
    return record(type, path);
  }
  throw new TypeError(`${path}: ${JSON.stringify(type)} is not a type`);
}

function record(fields, path) {
  const out = {};
  for (const [k, t] of Object.entries(fields)) out[k] = parseType(t, `${path}.${k}`);
  return { kind: 'record', fields: out };
}

/** Every way `value` disagrees with `type`, each as `path: why`. Empty means it conforms. */
export function check(type, value, path = 'value') {
  const t = type.kind ? type : parseType(type);
  const errors = [];
  walk(t, value, path, errors);
  return errors;
}

function walk(t, v, path, errors) {
  switch (t.kind) {
    case 'optional':
      if (v === undefined || v === null) return;
      return walk(t.of, v, path, errors);
    case 'scalar':
      if (v === undefined || v === null) return void errors.push(`${path}: required ${t.name} is missing`);
      if (t.name === 'int' && !Number.isInteger(v)) return void errors.push(`${path}: wants an int, got ${JSON.stringify(v)}`);
      if (t.name === 'number' && (typeof v !== 'number' || !Number.isFinite(v))) return void errors.push(`${path}: wants a number, got ${JSON.stringify(v)}`);
      if (t.name === 'string' && typeof v !== 'string') return void errors.push(`${path}: wants a string, got ${JSON.stringify(v)}`);
      if (t.name === 'bool' && typeof v !== 'boolean') return void errors.push(`${path}: wants a bool, got ${JSON.stringify(v)}`);
      if (t.name === 'json') {
        try { if (JSON.stringify(v) === undefined) errors.push(`${path}: is not JSON`); } catch { errors.push(`${path}: is not JSON`); }
      }
      return;
    case 'enum':
      if (!t.values.includes(v)) errors.push(`${path}: wants one of ${t.values.map((x) => JSON.stringify(x)).join(', ')}, got ${JSON.stringify(v)}`);
      return;
    case 'list':
      if (!Array.isArray(v)) return void errors.push(`${path}: wants a list, got ${JSON.stringify(v)}`);
      v.forEach((item, i) => walk(t.of, item, `${path}[${i}]`, errors));
      return;
    case 'record': {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return void errors.push(`${path}: wants a record, got ${JSON.stringify(v)}`);
      for (const [k, ft] of Object.entries(t.fields)) walk(ft, v[k], `${path}.${k}`, errors);
      for (const k of Object.keys(v)) if (!(k in t.fields)) errors.push(`${path}.${k}: is not a field of this record`);
      return;
    }
  }
}

/**
 * One MUTANT per leaf of `value`: the same value with that one leaf changed to something the product
 * cannot mistake for the original, and still conforming to `type` — a mutant the product refuses as
 * ill-typed tests nothing.
 *
 * WHY ONE PER LEAF and not one for the whole value: the question the judge asks is "does an assertion
 * depend on THIS param?". A flow whose `warp` mutant on `map` kills the assertion but whose mutant on
 * `y` does not has told us exactly which param nothing checks — the declaration's own claim
 * (`y` matters) left unproved. Changing everything at once would hide that.
 *
 * @returns {Array<{path: Array<string|number>, label: string, value: any}>}
 */
export function mutants(type, value) {
  const t = type.kind ? type : parseType(type);
  const out = [];
  leaves(t, value, [], (path, leafType, leaf) => {
    const changed = mutateLeaf(leafType, leaf);
    if (changed === NONE) return;
    // A leaf can have more than one mutant (a present optional: changed, and removed), so the label
    // says which — two identical labels in a report would hide which one survived.
    const base = path.length ? path.join('.') : '(value)';
    const how = leafType.kind === 'absent' ? ' removed' : leafType.kind === 'shorter' ? ' shorter' : '';
    // An optional left out and given a value (`added`): when the product refuses it, that is a filter
    // working, not a finding — the report counts those instead of listing each.
    const added = leafType.kind === 'optional' && (leaf === undefined || leaf === null);
    out.push({ path, label: `${base}${how}`, kind: changed.kind ?? 'value', ...(added ? { added: true } : {}), value: setAt(value, path, changed.value) });
    // A JSON leaf's TYPED mutant rides with its crude one: the judge consults it only when the crude
    // one broke the product (mutationVerdict).
    if (changed.typed !== undefined) out.push({ path, label: `${base} · typed`, kind: 'typed', of: base, value: setAt(value, path, changed.typed) });
  });
  return out;
}

const NONE = Symbol('none');
// Removal is its own marker: `null` is a VALUE (a json leaf's crude mutant), never a request to delete.
const REMOVE = Symbol('remove');

function leaves(t, v, path, visit) {
  if (t.kind === 'optional') {
    if (v === undefined || v === null) return visit(path, t, v); // absent optional: mutate to present
    // A present optional has two mutants: its inner leaves changed, and itself removed.
    visit(path, { kind: 'absent' }, v);
    return leaves(t.of, v, path, visit);
  }
  if (t.kind === 'record' && v && typeof v === 'object') {
    for (const [k, ft] of Object.entries(t.fields)) leaves(ft, v[k], [...path, k], visit);
    return;
  }
  if (t.kind === 'list' && Array.isArray(v)) {
    if (v.length) visit(path, { kind: 'shorter' }, v);
    v.forEach((item, i) => leaves(t.of, item, [...path, i], visit));
    return;
  }
  visit(path, t, v);
}

function mutateLeaf(t, v) {
  switch (t.kind) {
    case 'absent': return { value: REMOVE };
    case 'shorter': return { value: v.slice(0, -1) };
    case 'optional': {
      // An absent optional becomes present — the smallest value its inner type has.
      const inner = t.of;
      if (inner.kind === 'scalar') return inner.name === 'json' ? { value: mutateJson(v, 'crude'), kind: 'crude' } : { value: { int: 1, number: 1.5, string: 'µ', bool: true }[inner.name] };
      if (inner.kind === 'enum') return { value: inner.values[0] };
      if (inner.kind === 'list') return { value: [] };
      return NONE; // an absent record has no obvious smallest value; not mutated
    }
    case 'scalar':
      if (t.name === 'int') return { value: v + 1 };
      if (t.name === 'number') return { value: v + 1.5 };
      if (t.name === 'string') return { value: `${v}·µ` };
      if (t.name === 'bool') return { value: !v };
      if (t.name === 'json') {
        const typed = mutateJson(v, 'typed');
        return { value: mutateJson(v, 'crude'), kind: 'crude', ...(typed !== undefined ? { typed } : {}) };
      }
      return NONE;
    case 'enum': {
      if (t.values.length < 2) return NONE;
      const i = t.values.indexOf(v);
      return { value: t.values[(i + 1) % t.values.length] };
    }
    default: return NONE;
  }
}

function setAt(root, path, value) {
  if (!path.length) return value;
  const [head, ...rest] = path;
  const copy = Array.isArray(root) ? [...root] : { ...root };
  if (value === REMOVE && !rest.length && !Array.isArray(copy)) delete copy[head];
  else copy[head] = setAt(root[head], rest, value);
  return copy;
}

/** Render a type back to the manifest's short form, for messages. */
export function show(type) {
  const t = type.kind ? type : parseType(type);
  switch (t.kind) {
    case 'scalar': return t.name;
    case 'optional': return t.of.kind === 'scalar' ? `${t.of.name}?` : `${show(t.of)}?`;
    case 'enum': return t.values.map((v) => JSON.stringify(v)).join(' | ');
    case 'list': return `${show(t.of)}[]`;
    case 'record': return `{ ${Object.entries(t.fields).map(([k, f]) => `${k}: ${show(f)}`).join(', ')} }`;
  }
  return '?';
}
