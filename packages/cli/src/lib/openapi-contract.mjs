// A typed motu contract from a backend's OWN OpenAPI document — `motu codegen --openapi`.
//
// WHY. motu's contract seam is `call(service, method, args)`. On a Jakarta host the contract is
// generated from the compiled backend (dev.motu:apt → motu-manifest.json); on a TypeScript host it is
// the service map's type. A Python backend (FastAPI, Flask with a spec, Django REST) has neither, but
// it does publish what it answers: an OpenAPI document. Writing `defineServices` by hand for a hundred
// operations would be a second copy of that document, drifting from it the day a route changes. So
// the contract is derived from it, the same way the Java one is derived from the manifest: a route
// change reshapes the TypeScript and breaks `tsc` instead of drifting.
//
// What is written (one file, `index.ts`):
//   - one TypeScript type per `components.schemas` entry;
//   - `routes`, the table `RestTransport` translates calls with (verb, path, which field goes where);
//   - one `const` per service (the operation's first TAG — FastAPI's router tag), one method per
//     operation, each taking ONE object: path and query parameters by name, the body under `body`;
//   - the client those methods call (`openapi-client.ts.tmpl`): a plain REST client over the app's own
//     fetch, which motu's runtime takes over as the seam once a transport is configured. The file
//     imports NOTHING — removing motu leaves the app's API client in place, and `removal-check` holds.
//
// What it does NOT do: invent a response type. An operation whose success response has no schema
// (a FastAPI route returning a bare dict) returns `unknown`, and the report counts them, because the
// cure is the backend declaring a `response_model`, not motu guessing. A project can bridge the gap
// with `types` in the overlay: an operation mapped to a type the app already has.
//
// Dependency-free and pure: `generateOpenApiContract(doc, overlay)` returns the text and a report.

import { readFileSync } from 'node:fs';

const VERBS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

/** The client every generated contract carries — see the template for why it imports nothing. */
const CLIENT = readFileSync(new URL('./openapi-client.ts.tmpl', import.meta.url), 'utf8');

// Words a generated `export const <service>` may not be.
const RESERVED = new Set(
  ('break case catch class const continue debugger default delete do else enum export extends false finally for ' +
    'function if import in instanceof new null return super switch this throw true try typeof var void while with ' +
    'yield let static implements interface package private protected public await routes call')
    .split(' '),
);

/** `price_lines`, `candidature-pieces`, `Price Lines` → `priceLines`, `candidaturePieces`. */
export function camel(text) {
  const parts = String(text).split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (parts.length === 0) return '';
  const out = parts
    .map((p, i) => (i === 0 ? p.charAt(0).toLowerCase() + p.slice(1) : p.charAt(0).toUpperCase() + p.slice(1)))
    .join('');
  return /^[0-9]/.test(out) ? `_${out}` : out;
}

/** A schema name as a TypeScript type name: `app__routes__x__Model` → `App_routes_x_Model`-ish, valid. */
export function typeName(name) {
  const cleaned = String(name).replace(/[^A-Za-z0-9_]/g, '_');
  const head = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return /^[0-9]/.test(head) ? `_${head}` : head;
}

/**
 * The method name for an operation.
 *
 * FastAPI's default operationId is `<function name><path with non-word → _>_<verb>`
 * (`list_audit_events_admin_audit_events_get`); the function name is what the backend's authors
 * chose, so that suffix is stripped when it is there. Any other operationId is used as written.
 */
export function methodName(op, path, verb) {
  const id = op.operationId;
  if (id) {
    const suffix = `${path.replace(/\W/g, '_')}_${verb}`;
    const base = id.endsWith(suffix) && id.length > suffix.length ? id.slice(0, -suffix.length) : id;
    const name = camel(base);
    if (name) return name;
  }
  return camel(`${verb} ${path.replace(/[{}]/g, '')}`) || verb;
}

const KEY = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const key = (k) => (KEY.test(k) ? k : JSON.stringify(k));

/** A JSON Schema (OpenAPI 3.0 or 3.1) as a TypeScript type expression. */
export function schemaToTs(schema, indent = '') {
  if (schema === true || schema === undefined || schema === null) return 'unknown';
  if (schema === false) return 'never';
  if (typeof schema !== 'object') return 'unknown';

  const base = baseType(schema, indent);
  // 3.0's `nullable: true`; 3.1 says it with a type array or anyOf, handled in baseType.
  return schema.nullable === true && base !== 'unknown' ? `${paren(base)} | null` : base;
}

function paren(t) {
  return /[|&]/.test(t) && !/^\{[\s\S]*\}$/.test(t) ? `(${t})` : t;
}

function baseType(s, indent) {
  if (s.$ref) {
    const m = /^#\/components\/schemas\/(.+)$/.exec(s.$ref);
    return m ? typeName(decodeURIComponent(m[1])) : 'unknown';
  }
  if ('const' in s) return JSON.stringify(s.const);
  if (Array.isArray(s.enum)) return s.enum.map((v) => JSON.stringify(v)).join(' | ') || 'never';
  for (const k of ['anyOf', 'oneOf']) {
    if (Array.isArray(s[k])) return union(s[k].map((x) => schemaToTs(x, indent)));
  }
  if (Array.isArray(s.allOf)) {
    const parts = s.allOf.map((x) => paren(schemaToTs(x, indent)));
    return parts.length === 1 ? parts[0] : parts.join(' & ');
  }
  if (Array.isArray(s.type)) return union(s.type.map((t) => schemaToTs({ ...s, type: t }, indent)));

  switch (s.type) {
    case 'string':
      return s.format === 'binary' ? 'Blob' : 'string';
    case 'integer':
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'null':
      return 'null';
    case 'array': {
      if (Array.isArray(s.prefixItems)) return `[${s.prefixItems.map((x) => schemaToTs(x, indent)).join(', ')}]`;
      return `${paren(schemaToTs(s.items, indent))}[]`;
    }
    case 'object':
    case undefined:
      if (s.type === undefined && !s.properties && s.additionalProperties === undefined) return 'unknown';
      return objectType(s, indent);
    default:
      return 'unknown';
  }
}

function union(types) {
  const seen = [...new Set(types)];
  if (seen.includes('unknown')) return 'unknown';
  return seen.map(paren).join(' | ') || 'never';
}

function objectType(s, indent) {
  const props = s.properties ?? {};
  const required = new Set(s.required ?? []);
  const inner = `${indent}  `;
  const lines = Object.entries(props).map(([k, v]) => {
    const doc = v && typeof v === 'object' && v.description ? `${inner}/** ${String(v.description).replace(/\*\//g, '* /').replace(/\n/g, ' ')} */\n` : '';
    return `${doc}${inner}${key(k)}${required.has(k) ? '' : '?'}: ${schemaToTs(v, inner)};`;
  });
  const extra = s.additionalProperties;
  if (extra && extra !== false) lines.push(`${inner}[key: string]: ${extra === true ? 'unknown' : schemaToTs(extra, inner)};`);
  if (lines.length === 0) return extra === false ? 'Record<string, never>' : 'Record<string, unknown>';
  return `{\n${lines.join('\n')}\n${indent}}`;
}

/** The success response's JSON schema, or undefined when the operation declares none. */
function successSchema(op) {
  const responses = op.responses ?? {};
  const code = Object.keys(responses).find((c) => /^2\d\d$/.test(c));
  if (!code) return { code: undefined, schema: undefined };
  const content = responses[code]?.content ?? {};
  const json = Object.keys(content).find((t) => t.includes('json'));
  const schema = json ? content[json].schema : undefined;
  const empty = !schema || (typeof schema === 'object' && Object.keys(schema).length === 0);
  return { code, schema: empty ? undefined : schema };
}

function bodyOf(op) {
  const content = op.requestBody?.content ?? {};
  const types = Object.keys(content);
  if (types.length === 0) return undefined;
  const required = op.requestBody.required === true;
  if (types.some((t) => t.includes('json'))) {
    const t = types.find((x) => x.includes('json'));
    return { encoding: 'json', ts: schemaToTs(content[t].schema, '    '), required };
  }
  if (types.includes('multipart/form-data')) return { encoding: 'multipart', ts: 'FormData', required };
  if (types.includes('application/x-www-form-urlencoded')) {
    return { encoding: 'form', ts: 'URLSearchParams | Record<string, string>', required };
  }
  return undefined;
}

/**
 * Generate the contract.
 *
 * `overlay` (optional, from `--overlay <file>`):
 *   - `services`: `{ "<tag>": "<service name>" }` — rename a service;
 *   - `types`: `{ "<service>.<method>": { "from": "<module>", "type": "<Name>" } }` — the return type of
 *     an operation whose response has no schema, taken from a type the app already has.
 *
 * Returns `{ text, report }`; `report.untyped` lists operations that return `unknown`.
 */
/**
 * Every operation of the document, grouped by service — the one walk both the generator and
 * `motu fixtures capture` read, so a captured fixture is keyed exactly as the generated call is.
 */
export function collectOperations(doc, overlay = {}) {
  if (!doc || typeof doc !== 'object' || !doc.paths) {
    throw new Error('not an OpenAPI document (no `paths`)');
  }
  const renames = overlay.services ?? {};
  const overlayTypes = overlay.types ?? {};

  /** service -> [{ name, verb, path, ... }] */
  const services = new Map();
  const taken = new Map(); // service -> Set of method names
  const problems = [];

  for (const [path, item] of Object.entries(doc.paths)) {
    const shared = item.parameters ?? [];
    for (const verb of VERBS) {
      const op = item[verb];
      if (!op) continue;
      const tag = (op.tags && op.tags[0]) || 'api';
      let service = renames[tag] ?? camel(tag);
      if (!service) service = 'api';
      if (RESERVED.has(service)) service = `${service}Api`;

      let name = methodName(op, path, verb);
      const names = taken.get(service) ?? new Set();
      if (names.has(name)) name = camel(`${name} ${verb}`);
      let n = 2;
      while (names.has(name)) name = `${name}${n++}`;
      names.add(name);
      taken.set(service, names);

      const params = [...shared, ...(op.parameters ?? [])]
        .map((p) => (p.$ref ? resolveRef(doc, p.$ref) : p))
        .filter((p) => p && (p.in === 'path' || p.in === 'query'));
      if (params.some((p) => p.name === 'body')) {
        problems.push(`${verb.toUpperCase()} ${path}: a parameter is named 'body', which the call shape reserves for the request body`);
      }
      const body = bodyOf(op);
      const { schema } = successSchema(op);
      const id = `${service}.${name}`;
      const fromOverlay = overlayTypes[id];
      let returns;
      if (schema) returns = schemaToTs(schema, '  ');
      else if (fromOverlay) returns = `import(${JSON.stringify(fromOverlay.from)}).${fromOverlay.type}`;
      else returns = 'unknown';

      const list = services.get(service) ?? [];
      list.push({
        name,
        verb: verb.toUpperCase(),
        path,
        params,
        body,
        returns,
        untyped: !schema && !fromOverlay,
        summary: op.summary ?? op.description,
        deprecated: op.deprecated === true,
      });
      services.set(service, list);
    }
  }
  if (problems.length) throw new Error(problems.join('\n'));
  return services;
}

/** The `RestTransport` route table for a document, as data. */
export function routesFromOpenApi(doc, overlay = {}) {
  const routes = {};
  for (const [service, ops] of collectOperations(doc, overlay)) {
    routes[service] = {};
    for (const op of ops) {
      const route = { method: op.verb, path: op.path };
      const pathParams = op.params.filter((p) => p.in === 'path').map((p) => p.name);
      const query = op.params.filter((p) => p.in === 'query').map((p) => p.name);
      if (pathParams.length) route.pathParams = pathParams;
      if (query.length) route.query = query;
      if (op.body) route.body = op.body.encoding;
      routes[service][op.name] = route;
    }
  }
  return routes;
}

export function generateOpenApiContract(doc, overlay = {}, { source = 'openapi.json' } = {}) {
  const services = collectOperations(doc, overlay);
  const schemas = doc.components?.schemas ?? {};

  const out = [];
  out.push(`// GENERATED by \`motu codegen --openapi\` from ${source} — do not edit.`);
  out.push('// Regenerate after the backend changes; a changed route then breaks `tsc` here instead of drifting.');
  out.push('// It imports nothing: it is the application\'s API client, and works with or without motu.');
  out.push('');

  for (const [name, schema] of Object.entries(schemas)) {
    const doc = schema && schema.description ? `/** ${String(schema.description).replace(/\*\//g, '* /').replace(/\n/g, ' ')} */\n` : '';
    out.push(`${doc}export type ${typeName(name)} = ${schemaToTs(schema)};`);
    out.push('');
  }

  out.push('/** The table `RestTransport` translates each call with. */');
  out.push('export const routes = {');
  for (const [service, ops] of services) {
    out.push(`  ${key(service)}: {`);
    for (const op of ops) {
      const fields = [`method: '${op.verb}'`, `path: ${JSON.stringify(op.path)}`];
      const pathParams = op.params.filter((p) => p.in === 'path').map((p) => p.name);
      const query = op.params.filter((p) => p.in === 'query').map((p) => p.name);
      if (pathParams.length) fields.push(`pathParams: ${JSON.stringify(pathParams)}`);
      if (query.length) fields.push(`query: ${JSON.stringify(query)}`);
      if (op.body) fields.push(`body: '${op.body.encoding}'`);
      out.push(`    ${key(op.name)}: { ${fields.join(', ')} },`);
    }
    out.push('  },');
  }
  out.push('} as const;');
  out.push('');
  out.push(CLIENT);

  const report = { services: [], operations: 0, untyped: [] };
  for (const [service, ops] of services) {
    report.services.push(service);
    out.push(`export const ${service} = {`);
    for (const op of ops) {
      report.operations += 1;
      if (op.untyped) report.untyped.push(`${service}.${op.name} (${op.verb} ${op.path})`);
      const fields = op.params.map((p) => {
        const required = p.in === 'path' || p.required === true;
        return `${key(p.name)}${required ? '' : '?'}: ${schemaToTs(p.schema, '    ')}`;
      });
      if (op.body) fields.push(`body${op.body.required ? '' : '?'}: ${op.body.ts}`);
      const anyRequired = op.params.some((p) => p.in === 'path' || p.required === true) || (op.body && op.body.required);
      const arg = fields.length ? `args${anyRequired ? '' : '?'}: { ${fields.join('; ')} }` : '';
      const doc = [`${op.verb} ${op.path}`, op.summary ? String(op.summary).replace(/\*\//g, '* /').replace(/\n/g, ' ') : null]
        .filter(Boolean)
        .join(' — ');
      out.push(`  /** ${doc}${op.deprecated ? ' @deprecated' : ''}${op.untyped ? ' (no response schema: returns unknown)' : ''} */`);
      out.push(`  ${key(op.name)}: (${arg}) =>`);
      out.push(`    send<${op.returns}>('${service}', '${op.name}', [${fields.length ? 'args ?? {}' : '{}'}]),`);
    }
    out.push('};');
    out.push('');
  }

  return { text: out.join('\n'), report };
}

function resolveRef(doc, ref) {
  const parts = String(ref).replace(/^#\//, '').split('/');
  let node = doc;
  for (const p of parts) node = node?.[decodeURIComponent(p.replace(/~1/g, '/').replace(/~0/g, '~'))];
  return node;
}
