import { MotuError, SessionExpiredError, type Transport } from './index';

/**
 * Where one contract method goes on a REST backend: the verb, the path template, and which of the
 * call's fields fill the path, the query string and the body.
 *
 * Plain data, so `motu codegen --openapi` writes it next to the contract and a person can read it.
 */
export interface RestRoute {
  /** HTTP verb, upper case. */
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
  /** Path template as the OpenAPI document writes it: `/api/projects/{project_id}`. */
  path: string;
  /** Names of the call fields substituted into `{…}` in `path`. */
  pathParams?: readonly string[];
  /** Names of the call fields sent as query parameters. */
  query?: readonly string[];
  /** How the call's `body` field is encoded, when the operation takes one. */
  body?: 'json' | 'form' | 'multipart';
}

/** `service -> method -> route`. */
export type RestRoutes = Readonly<Record<string, Readonly<Record<string, RestRoute>>>>;

/** The fetch this transport calls: the global one, or the app's own wrapper (auth, 401, 503). */
export type RestFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface RestTransportOptions {
  /** Prefix for every path. Empty when `fetch` is the app's wrapper and that wrapper adds its own. */
  base?: string;
  /**
   * The function that sends the request. Pass the app's own wrapper so the session, the token and
   * the app's handling of 401 and 503 stay where the app already put them: motu adds no credential.
   */
  fetch?: RestFetch;
  /** Headers added to every request (for example a token when recording from a lagoon). */
  headers?: () => Record<string, string>;
  /** Called on a 401 before `SessionExpiredError` is thrown. Defaults to doing nothing. */
  onSessionLost?: () => void;
}

/**
 * A Transport for a backend that already has its own REST API — FastAPI, Flask, Express, Rails —
 * rather than a motu dispatcher.
 *
 * WHY IT EXISTS. `HttpTransport` posts every call to one dispatcher URL with the arguments as a JSON
 * array, which is the Jakarta ocean's shape: a backend has to be taught to answer it. A Python app
 * with a documented API should not grow a second API for motu. This transport keeps `call(service,
 * method, args)` as the one seam — so the lagoon still swaps in `MockTransport` and replays fixtures —
 * and translates each call into the request the API already answers, from a route table that
 * `motu codegen --openapi` derives from the backend's own OpenAPI document.
 *
 * THE CALL SHAPE. A generated method takes ONE object: its path and query parameters by name, and the
 * request body under `body`. One object, because fixtures match arguments structurally — a fixture
 * can pin `{ scope: 'platform' }` and ignore the rest.
 *
 * ```ts
 * configure(new RestTransport(routes, { fetch: (url, init) => fetchWithAuth(url, init) }))
 * ```
 */
export class RestTransport implements Transport {
  private readonly base: string;
  private readonly send: RestFetch;
  private readonly headers: () => Record<string, string>;
  private readonly onSessionLost: () => void;

  constructor(
    private readonly routes: RestRoutes,
    opts: RestTransportOptions = {},
  ) {
    this.base = (opts.base ?? '').replace(/\/$/, '');
    this.send = opts.fetch ?? ((url, init) => fetch(url, init));
    this.headers = opts.headers ?? (() => ({}));
    this.onSessionLost = opts.onSessionLost ?? (() => {});
  }

  private route(service: string, method: string): RestRoute {
    // Own-property lookups only, as DirectTransport does: deny-by-default means the table, exactly.
    const methods = Object.prototype.hasOwnProperty.call(this.routes, service) ? this.routes[service] : undefined;
    const route = methods && Object.prototype.hasOwnProperty.call(methods, method) ? methods[method] : undefined;
    if (!route) throw new MotuError(404, `motu: no route for '${service}.${method}'`);
    return route;
  }

  /** `GET /api/projects/{project_id}` — what the dock shows when a call lands. */
  endpoint(service: string, method: string): string {
    const route = this.route(service, method);
    return `${route.method} ${this.base}${route.path}`;
  }

  /** The URL and init a call becomes. Exposed so a test can read it without a network. */
  request(service: string, method: string, args: unknown[]): { url: string; init: RequestInit } {
    const route = this.route(service, method);
    const fields = (args[0] ?? {}) as Record<string, unknown>;
    if (typeof fields !== 'object' || Array.isArray(fields)) {
      throw new MotuError(400, `motu: '${service}.${method}' takes one object of named fields`);
    }

    let path = route.path;
    for (const name of route.pathParams ?? []) {
      const value = fields[name];
      if (value === undefined || value === null) {
        throw new MotuError(400, `motu: '${service}.${method}' needs path parameter '${name}'`);
      }
      path = path.split(`{${name}}`).join(encodeURIComponent(String(value)));
    }

    const search = new URLSearchParams();
    for (const name of route.query ?? []) {
      const value = fields[name];
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) for (const v of value) search.append(name, String(v));
      else search.append(name, String(value));
    }
    const qs = search.toString();

    const headers: Record<string, string> = { ...this.headers() };
    const init: RequestInit = { method: route.method, headers };
    const body = fields.body;
    if (route.body && body !== undefined) {
      if (route.body === 'json') {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      } else if (route.body === 'form') {
        init.body = body instanceof URLSearchParams ? body : new URLSearchParams(body as Record<string, string>);
      } else {
        // multipart: the browser writes the boundary, so no Content-Type here.
        init.body = body as FormData;
      }
    }
    return { url: `${this.base}${path}${qs ? `?${qs}` : ''}`, init };
  }

  async call<T>(service: string, method: string, args: unknown[]): Promise<T> {
    const { url, init } = this.request(service, method, args);
    const res = await this.send(url, init);

    if (res.status === 401) {
      this.onSessionLost();
      throw new SessionExpiredError();
    }
    if (!res.ok) throw new MotuError(res.status, await res.text());
    if (res.status === 204) return undefined as T;

    const text = await res.text();
    if (text === '') return undefined as T;
    const contentType = res.headers.get('content-type') ?? '';
    return (contentType.includes('json') ? JSON.parse(text) : text) as T;
  }
}
