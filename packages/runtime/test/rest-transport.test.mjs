// RestTransport: a contract call becomes the request the REST API already answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RestTransport, MotuError, SessionExpiredError, configure, call } from '../dist/index.js';

const routes = {
  projects: {
    get: { method: 'GET', path: '/api/projects/{project_id}', pathParams: ['project_id'] },
    list: { method: 'GET', path: '/api/projects', query: ['status', 'tag'] },
    rename: { method: 'PATCH', path: '/api/projects/{project_id}', pathParams: ['project_id'], body: 'json' },
    remove: { method: 'DELETE', path: '/api/projects/{project_id}', pathParams: ['project_id'] },
  },
  auth: { login: { method: 'POST', path: '/auth/token', body: 'form' } },
};

/** A fetch that records what it was asked and answers with `respond`. */
function fakeFetch(respond) {
  const seen = [];
  const fn = async (url, init) => {
    seen.push({ url, init });
    return respond(url, init);
  };
  return { fn, seen };
}
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

test('path parameters are substituted and encoded', () => {
  const t = new RestTransport(routes, { base: 'http://api/' });
  const { url, init } = t.request('projects', 'get', [{ project_id: 'a b/c' }]);
  assert.equal(url, 'http://api/api/projects/a%20b%2Fc');
  assert.equal(init.method, 'GET');
  assert.equal(init.body, undefined);
});

test('query fields skip null/undefined and repeat arrays; unknown fields are not sent', () => {
  const t = new RestTransport(routes);
  const { url } = t.request('projects', 'list', [{ status: null, tag: ['x', 'y'], other: 1 }]);
  assert.equal(url, '/api/projects?tag=x&tag=y');
});

test('json and form bodies are encoded per the route', () => {
  const t = new RestTransport(routes, { headers: () => ({ Authorization: 'Bearer t' }) });
  const a = t.request('projects', 'rename', [{ project_id: 3, body: { name: 'n' } }]);
  assert.equal(a.init.body, '{"name":"n"}');
  assert.equal(a.init.headers['Content-Type'], 'application/json');
  assert.equal(a.init.headers.Authorization, 'Bearer t');
  const b = t.request('auth', 'login', [{ body: { username: 'u', password: 'p' } }]);
  assert.equal(String(b.init.body), 'username=u&password=p');
});

test('a missing path parameter or an unknown route is refused before any request', () => {
  const t = new RestTransport(routes);
  assert.throws(() => t.request('projects', 'get', [{}]), (e) => e instanceof MotuError && e.status === 400);
  assert.throws(() => t.request('projects', 'constructor', [{}]), (e) => e instanceof MotuError && e.status === 404);
  assert.throws(() => t.request('nope', 'get', [{}]), (e) => e instanceof MotuError && e.status === 404);
});

test('responses: json parsed, 204 and empty bodies undefined, errors thrown with status', async () => {
  const { fn, seen } = fakeFetch((url, init) => {
    if (init.method === 'DELETE') return new Response(null, { status: 204 });
    if (url.endsWith('/7')) return new Response('nope', { status: 404 });
    return json({ id: 3 });
  });
  const t = new RestTransport(routes, { fetch: fn });
  assert.deepEqual(await t.call('projects', 'get', [{ project_id: 3 }]), { id: 3 });
  assert.equal(await t.call('projects', 'remove', [{ project_id: 3 }]), undefined);
  await assert.rejects(t.call('projects', 'get', [{ project_id: 7 }]), (e) => e instanceof MotuError && e.status === 404);
  assert.equal(seen.length, 3);
});

test('401 calls onSessionLost and throws SessionExpiredError', async () => {
  let lost = 0;
  const t = new RestTransport(routes, { fetch: async () => new Response('', { status: 401 }), onSessionLost: () => lost++ });
  await assert.rejects(t.call('projects', 'get', [{ project_id: 1 }]), (e) => e instanceof SessionExpiredError);
  assert.equal(lost, 1);
});

test('through the one seam: call() reaches the app fetch, and endpoint() names the request', async () => {
  const { fn, seen } = fakeFetch(() => json([]));
  const t = new RestTransport(routes, { fetch: fn });
  configure(t);
  assert.deepEqual(await call('projects', 'list', [{ status: 'open' }]), []);
  assert.equal(seen[0].url, '/api/projects?status=open');
  assert.equal(t.endpoint('projects', 'get'), 'GET /api/projects/{project_id}');
});
