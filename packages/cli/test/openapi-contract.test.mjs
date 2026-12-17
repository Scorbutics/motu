// `motu codegen --openapi`: the contract derived from a backend's OpenAPI document.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateOpenApiContract, schemaToTs, methodName, camel } from '../src/lib/openapi-contract.mjs';

test('FastAPI default operationIds lose their path+verb suffix', () => {
  const op = { operationId: 'list_audit_events_admin_audit_events_get' };
  assert.equal(methodName(op, '/admin/audit-events', 'get'), 'listAuditEvents');
  const withParam = { operationId: 'get_project_api_projects__project_id__get' };
  assert.equal(methodName(withParam, '/api/projects/{project_id}', 'get'), 'getProject');
  assert.equal(methodName({ operationId: 'customName' }, '/x', 'post'), 'customName');
  assert.equal(methodName({}, '/api/projects/{id}', 'delete'), 'deleteApiProjectsId');
  assert.equal(camel('candidature-pieces'), 'candidaturePieces');
});

test('JSON Schema 3.0 and 3.1 forms become TypeScript', () => {
  assert.equal(schemaToTs({ anyOf: [{ type: 'string' }, { type: 'null' }] }), 'string | null');
  assert.equal(schemaToTs({ type: ['integer', 'null'] }), 'number | null');
  assert.equal(schemaToTs({ type: 'string', nullable: true }), 'string | null');
  assert.equal(schemaToTs({ enum: ['a', 'b'] }), '"a" | "b"');
  assert.equal(schemaToTs({ type: 'array', items: { $ref: '#/components/schemas/Item' } }), 'Item[]');
  assert.equal(schemaToTs({ type: 'string', format: 'binary' }), 'Blob');
  assert.equal(schemaToTs({}), 'unknown');
  assert.equal(schemaToTs({ type: 'object', additionalProperties: { type: 'number' } }).replace(/\s+/g, ' '), '{ [key: string]: number; }');
  assert.equal(
    schemaToTs({ type: 'object', properties: { id: { type: 'integer' }, 'x-y': { type: 'string' } }, required: ['id'] }).replace(/\s+/g, ' '),
    '{ id: number; "x-y"?: string; }',
  );
});

const doc = {
  openapi: '3.1.0',
  paths: {
    '/api/projects/{project_id}': {
      get: {
        tags: ['projects'],
        operationId: 'get_project_api_projects__project_id__get',
        parameters: [{ name: 'project_id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Project' } } } } },
      },
      patch: {
        tags: ['projects'],
        operationId: 'rename_api_projects__project_id__patch',
        parameters: [{ name: 'project_id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Rename' } } } },
        responses: { 200: { content: { 'application/json': { schema: {} } } } },
      },
    },
    '/admin/audit-events': {
      get: {
        tags: ['admin'],
        operationId: 'list_audit_events_admin_audit_events_get',
        parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } }],
        responses: { 200: { content: { 'application/json': { schema: {} } } } },
      },
    },
  },
  components: {
    schemas: {
      Project: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } }, required: ['id', 'name'] },
      Rename: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    },
  },
};

test('services by tag, routes table, one-object calls, untyped operations reported', () => {
  const { text, report } = generateOpenApiContract(doc);
  assert.deepEqual(report.services, ['projects', 'admin']);
  assert.equal(report.operations, 3);
  assert.deepEqual(report.untyped, ['projects.rename (PATCH /api/projects/{project_id})', 'admin.listAuditEvents (GET /admin/audit-events)']);
  assert.match(text, /export type Project = \{\n  id: number;\n  name: string;\n\};/);
  assert.match(text, /getProject: \{ method: 'GET', path: "\/api\/projects\/\{project_id\}", pathParams: \["project_id"\] \}/);
  assert.match(text, /rename: \{ method: 'PATCH', .*body: 'json' \}/);
  assert.match(text, /getProject: \(args: \{ project_id: number \}\) =>\n    send<Project>\('projects', 'getProject', \[args \?\? \{\}\]\)/);
  assert.match(text, /rename: \(args: \{ project_id: number; body: Rename \}\) =>/);
  assert.match(text, /listAuditEvents: \(args\?: \{ limit\?: number \}\) =>\n    send<unknown>/);
});

test('the overlay renames a service and types an untyped operation from the app', () => {
  const { text, report } = generateOpenApiContract(doc, {
    services: { admin: 'audit' },
    types: { 'audit.listAuditEvents': { from: '@/lib/auditTypes', type: 'AuditPage' } },
  });
  assert.ok(report.services.includes('audit'));
  assert.match(text, /send<import\("@\/lib\/auditTypes"\)\.AuditPage>\('audit', 'listAuditEvents'/);
  assert.equal(report.untyped.length, 1);
});

test('a parameter named body is refused, and a non-OpenAPI file is refused', () => {
  const bad = structuredClone(doc);
  bad.paths['/admin/audit-events'].get.parameters.push({ name: 'body', in: 'query', schema: { type: 'string' } });
  assert.throws(() => generateOpenApiContract(bad), /reserves for the request body/);
  assert.throws(() => generateOpenApiContract({ hello: 1 }), /not an OpenAPI document/);
});

test('the generated contract imports nothing, and runs alone or through motu', async () => {
  const ts = (await import('typescript')).default;
  const { text } = generateOpenApiContract(doc);
  assert.doesNotMatch(text, /^import /m);
  const js = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

  // Alone: a plain REST client over the app's fetch.
  const seen = [];
  mod.configureContract({
    base: 'http://api/',
    fetch: async (url, init) => {
      seen.push({ url, init });
      if (url.endsWith('/9')) return new Response('{"detail":"no"}', { status: 404 });
      return new Response(JSON.stringify({ id: 3, name: 'p' }), { headers: { 'content-type': 'application/json' } });
    },
  });
  delete globalThis.__motuContractSeam;
  assert.deepEqual(await mod.projects.getProject({ project_id: 3 }), { id: 3, name: 'p' });
  assert.equal(seen[0].url, 'http://api/api/projects/3');
  await mod.projects.rename({ project_id: 3, body: { name: 'n' } });
  assert.equal(seen[1].init.method, 'PATCH');
  assert.equal(seen[1].init.body, '{"name":"n"}');
  await assert.rejects(mod.projects.getProject({ project_id: 9 }), (e) => e instanceof mod.ContractError && e.status === 404);

  // With motu configured: every call goes through its seam, and the app's fetch is not touched.
  const { configure } = await import('@motujs/runtime');
  const { MockTransport } = await import('@motujs/runtime/mock');
  configure(new MockTransport([{ service: 'projects', method: 'getProject', response: { id: 7, name: 'from fixture' } }]));
  assert.deepEqual(await mod.projects.getProject({ project_id: 3 }), { id: 7, name: 'from fixture' });
  assert.equal(seen.length, 3);
  delete globalThis.__motuContractSeam;
});
