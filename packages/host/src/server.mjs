// The lagoon host: upload a published fragment, serve it back at a URL that survives your laptop.
//
// This exists to replace the tunnel. `motu lagoon serve --host` plus an ssh -R gives a URL that is
// public while the tunnel runs and gone when the lid closes; a hosted lagoon is a URL you can put in
// a PR. What it serves is the SAME artifact — one page (or its manifest's chunks), mock fixtures, no backend —
// so hosting is a bucket and a route table, not a platform. There is no server-side browser here and
// there must not be one: Playwright runs on the publisher's machine, as it already does.
//
// ROUTES
//   POST /api/publish?repo=&slug=&title=&sha=&branch=[&pr=<n>]   body: the fragment (text/html, gzip ok);
//                                                       with pr, served at /<repo>/pr-<n>/<slug> and `latest` stays
//   POST /api/unpublish?repo=&slug=&builds=all|old|<sha>[&dryRun=1]   take a lagoon, or builds of it, down
//   POST /api/unpublish?repo=&pr=<n>[&slug=][&dryRun=1]   take a pull request's builds down
//   GET  /                                              every repository
//   GET  /<repo>/                                       one repo: latest per slug, plus history
//   GET  /<repo>/<ref>/<slug>                           the lagoon: a shell, a rail, and the page framed
//   GET  /<repo>/<ref>/<slug>/__motu_frame              the page's own bytes (the frame src)
//   GET  /<repo>/tethered/<slug>                        the lagoon with its app on somebody's machine (tether.mjs)
//   POST /api/blobs/missing        body {hashes}           which chunks of a chunked lagoon are not here
//   PUT  /api/blobs/<sha256>       body: the chunk          store one chunk (gzip ok), checked against its hash
//   GET  /__motu_assets/<manifest>/<file>                   one chunk of a chunked lagoon, cached forever
//
// WRITES ARE AUTHENTICATED, READS ARE NOT. The lagoon has no backend and no session, which is what
// makes it safe to host at all — but its fixtures were recorded from somewhere, so a URL is unlisted
// rather than public: unguessable, not access-controlled. That is the right posture for one person
// and the wrong one for a team, and closing it is the accounts work that gates external teams.
import { createServer } from 'node:http';
import { connect as netConnect } from 'node:net';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import { timingSafeEqual } from 'node:crypto';
import { openStore, normalizeRepo, normalizeSegment, normalizePr, prRef, DEFAULT_MAX_RECORDS, DEFAULT_MAX_BYTES } from './store.mjs';
import { LAB_HEADERS, labPage } from '@motujs/chrome/lab';
import { LAB_ASKS, MAX_MINUTES, TETHER_PROTOCOL, refuseSocket, tetherRegistry } from './tether.mjs';
import { wrapFragment, withRepoMeta, withTether } from './document.mjs';
import { parseManifest, manifestPage, contentTypeOf, MANIFEST_TYPE, parseTree, parseRange } from './manifest.mjs';
import { hashBytes } from './store.mjs';
import { lagoonPage, rootIndexPage, repoIndexPage, errorPage } from './views.mjs';
import { loadAccess, isPublic, canRead, canControl, canIngest, ingestRepoOf, cookieValue, readSecretFrom, READ_COOKIE, CONTROL_COOKIE, DRIVER_COOKIE, digest } from './access.mjs';
import { randomBytes } from 'node:crypto';
import { readFileSync as readFileSyncFs, writeFileSync as writeFileSyncFs } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

/**
 * Two limits, because one of them was measuring the wrong thing.
 *
 * The wire limit alone let a 19.2 MB Twenty lagoon through at 5.9 MB gzipped — correct for that
 * upload, and an open door for a compression bomb, since the decompressed size was never checked at
 * all. So: a bound on what arrives, and a separate bound on what it becomes.
 *
 * The decompressed ceiling is sized for a real outlier (Twenty's record page inlines its whole
 * front-end) rather than for the ~430 kB typical case.
 */
/**
 * WHO IS SERVING WHAT, LIVE — in memory, on purpose.
 *
 * A dev server is ephemeral. Writing it to the store would leave a dead endpoint behind every crash
 * and every closed laptop, and the store is the thing that outlives the laptop. So this lives for as
 * long as the host process does, and no longer.
 *
 * TTL rather than trust: `motu lagoon serve --watch` deregisters on exit, but a killed process cannot,
 * so an entry that stops being refreshed simply expires and the member falls back to its last
 * published build. That is also what happens when a proxy attempt fails — a dev server that died mid
 * request should degrade to static, not to an error page.
 */
/**
 * A LIVE MEMBER THAT WAS NEVER PUBLISHED IS STILL A LAGOON.
 *
 * The index enumerates the STORE, so it can only show what someone published. That was fine while
 * live meant "a preview of a member that already exists" — and it stops being fine the moment a dev
 * server announces itself under a slug of its own (a branch, an agent's working copy), because such a
 * member has no blob, appears in no listing, and is reachable ONLY by someone who already has the URL.
 * A preview nobody can find is not a preview; it is a secret.
 *
 * So the index is the union: published repos, plus any repo or slug that only exists right now.
 * Repos that exist solely as live members are carried with zero records, which is TRUE — nothing is
 * stored — and the row still reaches the repo page where the live slug is listed and marked.
 */
export function mergeLive(repos, liveMembers) {
  const byRepo = new Map(repos.map((r) => [r.repo, { ...r, slugs: [...r.slugs] }]));
  for (const { member } of liveMembers) {
    const cut = String(member ?? '').lastIndexOf('/');
    if (cut <= 0) continue;
    const repo = member.slice(0, cut);
    const slug = member.slice(cut + 1);
    if (!repo || !slug) continue;
    const row = byRepo.get(repo) ?? { repo, slugs: [], records: 0 };
    if (!row.slugs.includes(slug)) row.slugs.push(slug);
    row.live = true;
    byRepo.set(repo, row);
  }
  return [...byRepo.values()].sort((a, b) => a.repo.localeCompare(b.repo));
}

/**
 * AN OPEN GALLERY FOR A LOCAL AGENT — off unless asked for, and never reachable from outside.
 *
 * An agent working on this machine has no browser session and no cookie, so every private repo 404s
 * at it. That is correct for the internet and useless for the thing the host exists to support: an
 * agent that cannot open the gallery cannot check its own work, and cannot tell "this is private"
 * from "I broke it" — which is exactly the confusion that produced the report this was written for.
 *
 * THREE CONDITIONS, ALL REQUIRED, and the third is the one that makes this safe rather than a hole:
 *
 *   1. `MOTU_HOST_OPEN_LOCAL=1` — the operator asks for it. Absent, nothing here changes.
 *   2. the peer address is loopback.
 *   3. the request carries NO forwarding header.
 *
 * (3) exists because (2) is not sufficient on this host, and believing it was would publish every
 * private lagoon. A Funnel terminates at tailscaled and proxies to 127.0.0.1, and the host-app in
 * front of this one proxies to 127.0.0.1 as well — so a request from the public internet arrives here
 * from LOOPBACK. What distinguishes it is that a proxy announces itself: `x-forwarded-for`,
 * `forwarded`, `x-real-ip`. Any of them present and this refuses, whatever the socket says.
 *
 * It grants READ only. Writes still need the token — an open gallery is for looking.
 */
const OPEN_LOCAL = process.env.MOTU_HOST_OPEN_LOCAL === '1';
const FORWARD_HEADERS = ['x-forwarded-for', 'forwarded', 'x-real-ip', 'x-forwarded-host', 'x-forwarded-proto'];

function localOpen(req) {
  if (!OPEN_LOCAL) return false;
  if (FORWARD_HEADERS.some((h) => req.headers[h] !== undefined)) return false;
  const addr = req.socket?.remoteAddress ?? '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function liveRegistry(ttlMs = 90_000) {
  const entries = new Map(); // "repo/slug" -> { url, at }
  const key = (repo, slug) => `${repo}/${slug}`;
  return {
    set(repo, slug, url) {
      entries.set(key(repo, slug), { url, at: Date.now() });
    },
    clear(repo, slug) {
      return entries.delete(key(repo, slug));
    },
    /** The endpoint serving this member right now, or null. Expiry is checked on read. */
    endpointFor(repo, slug) {
      const e = entries.get(key(repo, slug));
      if (!e) return null;
      if (Date.now() - e.at > ttlMs) {
        entries.delete(key(repo, slug));
        return null;
      }
      return e.url;
    },
    list() {
      const now = Date.now();
      return [...entries]
        .filter(([, e]) => now - e.at <= ttlMs)
        .map(([k, e]) => ({ member: k, url: e.url, ageMs: now - e.at }));
    },
  };
}

/**
 * DRAFTS: a live lagoon for a machine this host cannot reach.
 *
 * The other kind of live is a PULL — the dev server announces a URL and this host fetches it, which
 * needs host -> dev reachability and is what `liveRegistry` above is for. This is the push: the dev
 * machine sends the built artifact after every save, over the same outbound connection it already
 * uses to announce itself, and the host serves those bytes. Nothing has to be able to reach the
 * laptop, which is the whole point — a tunnel, a tailnet or a LAN route stops being a requirement.
 *
 * A DRAFT IS ONE PAGE OR ONE MANIFEST. A chunked draft's chunks are stored first, by content, and
 * served from `/__motu_assets/<manifest>/` like a published lagoon's, so there is still nothing else for
 * a viewer to ask for. Push and proxy are therefore indistinguishable from the outside — which would
 * be false for an ordinary dev server, where you would lose HMR and any route the page calls.
 *
 * IN MEMORY, NOT IN THE STORE, and that is the decision worth defending. A draft is replaced every
 * few seconds and means nothing an hour later; putting it in the blob store would mean a record per
 * save, a retention cap churning against real history, and a GC liveness rule to teach about a thing
 * that is not an artifact. Held here it costs a few hundred kB, expires like the live registry, and a
 * host restart forgets it — which is correct, because the next save re-sends it within seconds.
 *
 * BOUNDED, because anyone with the upload token can push. A cap on the number of drafts and on each
 * one's size turns "memory grows until the host dies" into "the oldest draft is dropped".
 */
function draftRegistry(ttlMs = 90_000, maxDrafts = 32) {
  const entries = new Map(); // "repo/slug" -> { body, type, at }
  const key = (repo, slug) => `${repo}/${slug}`;
  const fresh = (e) => e && Date.now() - e.at <= ttlMs;
  return {
    set(repo, slug, body) {
      // Insertion order is Map order, so the first key is the least recently REPLACED. Dropping it is
      // the honest eviction: a draft nobody has refreshed is a dev server that stopped.
      if (!entries.has(key(repo, slug)) && entries.size >= maxDrafts) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      entries.set(key(repo, slug), { body, at: Date.now() });
    },
    clear(repo, slug) {
      return entries.delete(key(repo, slug));
    },
    /** The bytes being drafted for this lagoon, or null. Expiry is checked on read, like `live`. */
    bytesFor(repo, slug) {
      const e = entries.get(key(repo, slug));
      if (!fresh(e)) {
        entries.delete(key(repo, slug));
        return null;
      }
      return e.body;
    },
    list() {
      const now = Date.now();
      return [...entries]
        .filter(([, e]) => fresh(e))
        .map(([k, e]) => ({ member: k, bytes: e.body.length, ageMs: now - e.at }));
    },
  };
}

/**
 * WHO IS WATCHING WHAT, so a new draft can tell them.
 *
 * When a lagoon is PROXIED, the reload channel belongs to the dev server and this host only forwards
 * it. When it is PUSHED there is no dev server on the other end of the request, so the host has to
 * own the channel itself: viewers hold an SSE open, and the arrival of a draft is the event.
 *
 * The client is unchanged — it is the same relative `__motu_reload` the CLI injects, which is what
 * makes the two kinds of live interchangeable to a browser.
 */
function reloadChannels() {
  const waiting = new Map(); // "repo/slug" -> Set<res>
  const key = (repo, slug) => `${repo}/${slug}`;
  return {
    open(repo, slug, res) {
      const k = key(repo, slug);
      if (!waiting.has(k)) waiting.set(k, new Set());
      waiting.get(k).add(res);
      // A DISCONNECT IS THE NORMAL CASE, not an error: viewers close tabs. Without this the set grows
      // for the life of the process and every draft writes to sockets nobody is reading.
      res.on('close', () => {
        waiting.get(k)?.delete(res);
        if (waiting.get(k)?.size === 0) waiting.delete(k);
      });
    },
    fire(repo, slug) {
      const set = waiting.get(key(repo, slug));
      if (!set) return 0;
      for (const res of set) res.write('data: reload\n\n');
      return set.size;
    },
  };
}

const MAX_WIRE = 24 * 1024 * 1024;
const MAX_DECOMPRESSED = 64 * 1024 * 1024;

function send(res, status, type, body, extra = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
  res.writeHead(status, { 'content-type': type, 'content-length': buf.length, ...extra });
  res.end(buf);
}

const html = (res, status, body, extra) => send(res, status, 'text/html; charset=utf-8', body, extra);
// `extra` matters here, unlike when this only ever answered API calls: the accepted set is fetched by
// browsers on every page load and is the request that makes the rest cheap, so it must be cacheable.
// Without this parameter a caller passing headers is silently ignored — which is how it was written
// first, and the symptom would have been a cache-control header that simply never appeared.
const json = (res, status, obj, extra) =>
  send(res, status, 'application/json; charset=utf-8', JSON.stringify(obj, null, 2), extra);

/** Constant-time compare so the token cannot be recovered a byte at a time from response timing. */
function tokenMatches(given, expected) {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

function readBody(req, limit = MAX_WIRE, decompressedLimit = MAX_DECOMPRESSED) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error(`body exceeds ${limit} bytes`), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      let buf = Buffer.concat(chunks);
      const enc = String(req.headers['content-encoding'] ?? '').toLowerCase();
      try {
        // maxOutputLength makes the decompressor itself refuse the bomb, rather than allocating the
        // whole thing first and checking afterwards.
        if (enc === 'gzip') buf = gunzipSync(buf, { maxOutputLength: decompressedLimit });
        else if (enc === 'br') buf = brotliDecompressSync(buf, { maxOutputLength: decompressedLimit });
      } catch (e) {
        const tooBig = /maxOutputLength|buffer.*too large/i.test(e.message);
        reject(
          Object.assign(new Error(tooBig ? `decompressed body exceeds ${decompressedLimit} bytes` : `could not decode ${enc} body: ${e.message}`), {
            status: tooBig ? 413 : 400,
          }),
        );
        return;
      }
      resolve(buf);
    });
    req.on('error', reject);
  });
}

/**
 * Cache policy follows MUTABILITY, which is the point of having two axes at all.
 * A commit URL is immutable, so it can be cached for a year; `latest` must never be cached, or a
 * republish behind the bookmark serves yesterday's page and looks like a working one.
 */
const IMMUTABLE = { 'cache-control': 'public, max-age=31536000, immutable' };
const NO_STORE = { 'cache-control': 'no-store' };
// A page in a cross-origin isolated shell must itself require that what it embeds agrees to be
// embedded: `credentialless` asks nothing of other origins' images and fonts (they come without
// cookies), so every frame and tree file says it, isolated shell or not.
//
// A browser without `credentialless` (Safari; Firefox for Android, behind an origin trial there) reads
// it as no policy at all: the shell is not isolated, and an app run in the page stops for want of
// SharedArrayBuffer. The shell then sets COEP_COOKIE and reloads (views.mjs, lagoonPage), and the shell
// and its frames answer with `require-corp`, which every browser that isolates knows; the answer
// varies by cookie. A tree's files say `require-corp` always: a native build's page and workers load
// nothing from another origin, and each of its files says `cross-origin-resource-policy`.
export const COEP_COOKIE = 'motu-coep';
const coepOf = (req) => cookieValue(req.headers.cookie, COEP_COOKIE) === 'require-corp' ? 'require-corp' : 'credentialless';
const embeddable = (req) => ({ 'cross-origin-embedder-policy': coepOf(req), 'cross-origin-resource-policy': 'same-origin', vary: 'cookie' });
const isolatedShell = (req) => ({ 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': coepOf(req), vary: 'cookie' });
const IN_TREE = { 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-resource-policy': 'same-origin' };
/** Whether a lagoon's page runs its app in the viewer's browser (the CLI names its renderer so: lagoon.mjs). */
/** Whether a published page says it runs with nothing behind it (`motu lagoon publish` bakes it). One published before that says nothing, and is not marked. */
const saysSealed = (page) => String(page).includes('window.__MOTU_SEALED__=true');
const runsInBrowser = (page) => String(page).includes('window.__MOTU_NATIVE_URL__=');

export function createLagoonHost({ dir, maxRecords = DEFAULT_MAX_RECORDS, maxBytes = DEFAULT_MAX_BYTES, token = null, tetherTimes = {} } = {}) {
  const store = openStore({ dir, maxRecords, maxBytes });
  const live = liveRegistry();
  const drafts = draftRegistry();
  const reload = reloadChannels();
  const tethers = tetherRegistry(tetherTimes);
  /** Sealed or not, by content hash: the rail asks about every lagoon each time it is drawn. */
  const sealedByHash = new Map();
  function isSealed(repo, rec) {
    if (!sealedByHash.has(rec.hash)) {
      const bytes = store.read(repo, rec.id, rec.hash);
      if (!bytes) return false;
      sealedByHash.set(rec.hash, saysSealed(pageOf(bytes, rec.hash)));
    }
    return sealedByHash.get(rec.hash);
  }

  /** Who is asking, against the policy as it is now: pages and sockets are held to the same answer. */
  function readerOf(req) {
    // `store.root`, NOT the `dir` parameter. The parameter is undefined whenever the directory comes
    // from MOTU_HOST_DIR instead of --dir — which is exactly how the systemd unit runs this — and
    // `resolve(undefined, …)` throws, so EVERY request became a 500. The store already resolved it
    // through the same precedence; asking it is the only way the two cannot disagree.
    const access = loadAccess(store.root);
    const bearer = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const adminOk = Boolean(token) && tokenMatches(bearer, token);
    const readSecret = readSecretFrom({ cookieHeader: req.headers.cookie, bearer });
    return {
      access, bearer, adminOk,
      /** A reader's verdict for one repo, and the 404 that hides a private one's existence. */
      readable: (repo) => localOpen(req) || canRead(access, repo, { adminOk, readSecret }),
      controls: (repo) => canControl(access, repo, { adminOk, controlSecret: cookieValue(req.headers.cookie, CONTROL_COOKIE) }),
      driver: cookieValue(req.headers.cookie, DRIVER_COOKIE),
    };
  }

  /**
   * Hand a request to whatever dev server is serving this member, and hand its answer straight back.
   *
   * The reload stream goes through here too, which is the point: the composed view is same-origin, so
   * the page's `EventSource` reaches its own dev server without CORS and without the frame knowing it
   * is inside a gallery. Streamed rather than buffered — an SSE response that is collected before it
   * is forwarded never arrives.
   */
  async function proxyLive(base, subPath, req, res, member) {
    const target = `${String(base).replace(/\/+$/, '')}${subPath}`;
    let upstream;
    try {
      // WHERE ITS CHUNKS ARE, from the viewer's side: under this member's prefix, which the host
      // forwards back to the dev server. Without it a chunked page asks for them at this host's root.
      upstream = await fetch(target, { headers: { accept: req.headers.accept ?? '*/*', 'x-motu-base': `/${member.repo}/latest/${member.slug}` } });
    } catch {
      // The dev server is unreachable — it went away, or it announced an address this host cannot
      // dial (`127.0.0.1` from a remote machine). Forget it and tell the caller, which serves the
      // request the STORED way: the composed page for the canonical URL, the bare fragment for a
      // frame. Answering here used to send the fragment for both, so the canonical URL lost its rail
      // and its dock — no region switcher, no lens — for as long as the dead server kept re-announcing,
      // and nothing on the page said why.
      live.clear(member.repo, member.slug);
      return false;
    }
    const type = upstream.headers.get('content-type') ?? 'text/html; charset=utf-8';
    // A LIVE PAGE NEEDS THE SAME STAMP A STORED ONE GETS. `withRepoMeta` is what tells a lagoon which
    // repo it belongs to, so it can ask this host for its own coverage corpus — and it was applied
    // only on the stored path. A live frame therefore rendered without the one section that made
    // going live worth doing, and the reason was invisible: the page works, the lens works, and the
    // coverage section simply is not there.
    //
    // Buffered rather than streamed, for HTML only. The document has to be whole before a tag can go
    // into its head, and it is one self-contained page that `fetch` has buffered anyway. Everything
    // else — the reload stream above all — keeps streaming, because an SSE response collected before
    // it is forwarded never arrives.
    if (type.includes('text/html')) {
      const body = withRepoMeta(Buffer.from(await upstream.arrayBuffer()), member.repo);
      return void send(res, upstream.status, type, body, NO_STORE);
    }
    res.writeHead(upstream.status, {
      'content-type': type,
      'cache-control': 'no-store',
      // Same reason the dev server sets it: without this the stream is buffered and nothing arrives.
      ...(type.includes('text/event-stream') ? { 'x-accel-buffering': 'no', connection: 'keep-alive' } : {}),
    });
    if (!upstream.body) return void res.end();
    const reader = upstream.body.getReader();
    req.on('close', () => reader.cancel().catch(() => {}));
    for (;;) {
      const { done, value } = await reader.read().catch(() => ({ done: true }));
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  }

  /**
   * The page behind stored or drafted bytes: a single file as it is, a manifest as its HTML with the
   * chunks' address filled in. Either is a fragment `wrapFragment` can finish.
   */
  function pageOf(bytes, hash) {
    const m = parseManifest(bytes);
    return m ? manifestPage(m, hash ?? hashBytes(bytes)) : bytes;
  }

  /** Recently read manifests, by hash — every chunk request reads one, and they never change. */
  const manifestCache = new Map();
  function manifestByHash(hash) {
    if (manifestCache.has(hash)) return manifestCache.get(hash);
    const bytes = /^[0-9a-f]{64}$/.test(hash) ? store.readHash(hash) : null;
    const m = bytes ? parseManifest(bytes) : null;
    if (m) {
      manifestCache.set(hash, m);
      if (manifestCache.size > 64) manifestCache.delete(manifestCache.keys().next().value);
    }
    return m;
  }

  /** Recently read file trees, by hash: a JVM asks for hundreds of ranges, and a tree never changes. */
  const treeCache = new Map();
  function treeByHash(hash) {
    if (treeCache.has(hash)) return treeCache.get(hash);
    const bytes = /^[0-9a-f]{64}$/.test(hash) ? store.readHash(hash) : null;
    const t = bytes ? parseTree(bytes) : null;
    if (t) {
      treeCache.set(hash, t);
      if (treeCache.size > 512) treeCache.delete(treeCache.keys().next().value);
    }
    return t;
  }

  /** Where a tree's file with `at` is served on its own, or null when that tree is not the same file. */
  function sharedAt(tree, file, name) {
    const base = name.split('/').pop();
    const t = treeByHash(file.at);
    const f = t?.files[base];
    const same = f && Object.keys(t.files).length === 1 && t.part === tree.part && f.size === file.size && f.encoding === file.encoding &&
      !f.isolate && !f.at && f.parts.length === file.parts.length && f.parts.every((h, i) => h === file.parts[i]);
    return same ? `/__motu_tree/${file.at}/${encodeURIComponent(base)}` : null;
  }

  /** Bytes [start, end) of a tree's file, gathered from the parts they span; null if a part is gone. */
  function readTreeFile(tree, file, start, end) {
    const out = [];
    for (let i = Math.floor(start / tree.part); i * tree.part < end; i++) {
      const from = Math.max(start, i * tree.part) - i * tree.part;
      const to = Math.min(end, (i + 1) * tree.part) - i * tree.part;
      const b = store.readHashRange(file.parts[i], from, to);
      if (!b || b.length !== to - from) return null;
      out.push(b);
    }
    return Buffer.concat(out);
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://host');
    const path = url.pathname;

    // THE ACCESS POLICY, re-read per request so editing it does not need a restart. See access.mjs;
    // absent, every repo is public and the global token admits every write, which is what the host
    // did before any of this existed.
    const { access, bearer, adminOk, readable, controls, driver } = readerOf(req);

    const asked = path.split('/').filter(Boolean);
    if (asked.at(-2) === '__motu_lab' && asked.at(-4) === 'tethered') return labAsk(req, res, asked);

    // UNLOCKING A PRIVATE LINK. A browser following a URL cannot set a header, so the secret arrives
    // once as `?k=`, becomes an HttpOnly cookie, and is redirected away — so it stops appearing in the
    // address bar, in history, and in any Referer the page later sends.
    if (url.searchParams.has('k')) {
      const clean = new URL(url.href);
      clean.searchParams.delete('k');
      res.writeHead(302, {
        location: clean.pathname + clean.search + clean.hash,
        'set-cookie': `${READ_COOKIE}=${encodeURIComponent(url.searchParams.get('k') ?? '')}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`,
        'cache-control': 'no-store',
      });
      return void res.end();
    }

    if (path === '/favicon.ico') return void res.writeHead(204).end();
    if (path === '/api/health') return json(res, 200, { ok: true, features: ['pr'], ...store.stats() });
    // The two read APIs the CLI needs to build a gallery without scraping the HTML index.
    if (path === '/api/repos')
      return json(res, 200, { repos: store.listRepos().filter((r) => readable(r.repo)) });
    if (path === '/api/baselines') {
      const repo = normalizeRepo(url.searchParams.get('repo'));
      if (!repo) return json(res, 400, { error: 'repo is required' });
      if (!readable(repo)) return json(res, 404, { error: 'no such repo' });
      return json(res, 200, { repo, shots: store.listShots(repo, url.searchParams.get('island') || null) });
    }
    // THE ACCEPTED SET — what somebody has looked at and chosen not to preview.
    //
    // A client unions this with the flow-covered set baked into its bundle and stays silent about
    // anything in either. That union is what makes the steady state cost NOTHING rather than merely
    // less: once every state a user reaches is known, the beacon never fires again. The baked half
    // only shrinks traffic on a redeploy; this half is why accepting a state takes effect at once.
    if (path === '/api/coverage/known' && req.method === 'GET') {
      const repo = normalizeRepo(url.searchParams.get('repo'));
      const region = normalizeSegment(url.searchParams.get('region') || '');
      const keysHash = normalizeSegment(url.searchParams.get('h') || '');
      // AN EMPTY SET IS THE SAFE ANSWER for every kind of no, and the only safe one. Refusing loudly
      // would turn a reporting tool's outage into a broken page; claiming a state is known when it is
      // not would silently delete a finding. So: at worst one extra beacon, never a wrong silence.
      // THE INGEST TOKEN MAY READ THE ACCEPTED SET of its own repo, and nothing else. Accepted ids are
      // the states somebody chose not to preview: an application needs them to stay quiet, and they
      // say nothing a beacon did not already send. Requiring a separate read secret for them was the
      // fourth value a deployment had to set. The repo may be left out: the token names it.
      const knownRepo = repo ?? ingestRepoOf(access, bearer);
      const mayRead = knownRepo && (readable(knownRepo) || canIngest(access, knownRepo, bearer));
      if (!knownRepo || !region || !keysHash || !mayRead) return json(res, 200, [], NO_STORE);
      return json(res, 200, store.readAccepted(knownRepo, region, keysHash), {
        'cache-control': 'public, max-age=300, stale-while-revalidate=3600',
      });
    }

    // THE CORPUS, READ BACK. Same gate as the pages: if you may not see this repo's lagoon, you may
    // not see what its region has been through either. A published lagoon calls this on its OWN
    // origin, so the page carries no address and no credential — the reader's cookie is the answer.
    if (path === '/api/coverage' && req.method === 'GET') {
      const repo = normalizeRepo(url.searchParams.get('repo'));
      const region = normalizeSegment(url.searchParams.get('region') || '');
      if (!repo || !region) return json(res, 400, { error: 'repo and region are required' });
      // ONE ANSWER FOR EVERY KIND OF NOTHING. A private repo, a repo that does not exist, and a repo
      // with no corpus yet all get the same 404. Answering 404 for private and 200 for unknown is a
      // name oracle: guess a repo, and the status tells you whether it exists and is being hidden —
      // which is exactly what the page route's 404 was chosen to avoid, given away by its neighbour.
      const corpora = readable(repo) ? store.readCoverage(repo, region) : [];
      if (!corpora.length) return json(res, 404, { error: 'no corpus here' });
      // The newest DECLARATION only. Older key lists are kept (they are not comparable, and mixing
      // them is nonsense) but a reader wants the one that describes the region as it is now.
      return json(res, 200, { repo, region, corpus: corpora[0], declarations: corpora.length });
    }
    // GUARDED BY METHOD, unlike its neighbours, because this path also takes a POST. Without the guard
    // the read branch answered the registration too — a cheerful 200 with an empty list, so the CLI
    // reported itself live and the host had never heard of it.
    if (path === '/api/live' && req.method === 'GET')
      // ONE LIST, TWO MECHANISMS. A viewer cannot tell a pushed lagoon from a proxied one and neither
      // should anything downstream: the app draws the same badge from this, and `url` is simply absent
      // for a draft because there is nowhere to fetch it from.
      return json(res, 200, { live: [...live.list(), ...drafts.list().map((d) => ({ ...d, draft: true }))] });

    // ONE CHUNK of a chunked lagoon. The only PUT this host takes, and the same token publishing needs:
    // a chunk is half a publish. Refused unless the bytes hash to the address they were sent to.
    if (req.method === 'PUT' && path.startsWith('/api/blobs/')) {
      if (!token) return json(res, 503, { error: 'this host accepts no uploads — start it with a token' });
      if (!adminOk) return json(res, 401, { error: 'bad or missing token' });
      const want = path.slice('/api/blobs/'.length);
      if (!/^[0-9a-f]{64}$/.test(want)) return json(res, 400, { error: 'a chunk is addressed by its sha256' });
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        return json(res, e.status ?? 400, { error: e.message });
      }
      const out = store.putBlob(body, want);
      if (!out.ok) return json(res, 422, { error: `these bytes hash to ${out.hash.slice(0, 12)}, not ${want.slice(0, 12)}` });
      return json(res, 200, { ok: true, hash: out.hash, bytes: body.length });
    }

    if (req.method === 'POST') {
      // INGEST IS ITS OWN DOOR, checked before the admin gate and never falling through to it.
      //
      // This is the one write an application's server makes, so its credential lives in that
      // application's environment rather than on this machine. It is therefore the credential most
      // likely to leak, and it is scoped to match: one repo, one route, no reads. An ingest token
      // cannot publish a lagoon, register a live frame, accept a baseline, or touch another project.
      //
      // The admin token still works here — one credential that can do everything is exactly what it
      // is for — but nothing an app holds needs to be that credential.
      if (path === '/api/coverage') {
        // THE REPO MAY BE LEFT OUT: an ingest token belongs to exactly one, so it names it.
        const named = url.searchParams.get('repo');
        const repo = named ? normalizeRepo(named) : ingestRepoOf(access, bearer);
        if (!repo)
          return json(res, named ? 400 : 401, {
            error: named ? 'repo must be `name` or `owner/name`, [A-Za-z0-9._-]' : 'bad or missing ingest token — it names no repo on this host',
          });
        if (!adminOk && !canIngest(access, repo, bearer))
          return json(res, 401, { error: 'bad or missing ingest token for this repo' });
        // A DRY RUN proves the path without writing: `motu coverage doctor` sends one through the
        // deployed application, and a synthetic state must never land in a real corpus.
        if (url.searchParams.get('dryRun') === '1') return json(res, 200, { ok: true, dryRun: true, repo });
        return void (await ingestCoverage(req, res, url, repo));
      }
      // ACCEPTING IS A PERSON'S DECISION, so it takes the ADMIN token and not the ingest one.
      //
      // The rule this enforces is the one the whole design rests on: nothing promotes a state to
      // "known" except a flow or a person. An ingest credential that could also accept would let the
      // reporting path mark its own findings resolved — and a system that can do that reports
      // nothing, which is indistinguishable from having nothing to report.
      // FORGETTING IS DESTRUCTIVE, so it takes the admin token — never the ingest one, which sits in an
      // application's environment. A credential that can both write a corpus and delete from it could
      // quietly rewrite what the region is known to have done.
      if (path === '/api/coverage/forget') {
        if (!token) return json(res, 503, { error: 'this host accepts no uploads — start it with a token' });
        if (!adminOk) return json(res, 401, { error: 'forgetting a state needs the admin token' });
        const repo = normalizeRepo(url.searchParams.get('repo'));
        const region = normalizeSegment(url.searchParams.get('region') || '');
        const keysHash = normalizeSegment(url.searchParams.get('h') || '');
        if (!repo || !region || !keysHash) return json(res, 400, { error: 'repo, region and h are required' });
        let ids = null;
        try {
          const raw = JSON.parse((await readBody(req, 100_000)).toString('utf8'));
          if (Array.isArray(raw)) ids = raw.filter((i) => typeof i === 'string');
        } catch {
          ids = null;
        }
        return json(res, 200, { ok: true, ...store.forgetCoverage(repo, region, keysHash, ids) });
      }
      if (path === '/api/coverage/accept') {
        if (!token) return json(res, 503, { error: 'this host accepts no uploads — start it with a token' });
        if (!adminOk) return json(res, 401, { error: 'accepting a state needs the admin token' });
        const repo = normalizeRepo(url.searchParams.get('repo'));
        const region = normalizeSegment(url.searchParams.get('region') || '');
        const keysHash = normalizeSegment(url.searchParams.get('h') || '');
        if (!repo || !region || !keysHash) return json(res, 400, { error: 'repo, region and h are required' });
        let ids;
        try {
          ids = JSON.parse((await readBody(req, 100_000)).toString('utf8'));
        } catch {
          ids = null;
        }
        if (!Array.isArray(ids)) return json(res, 400, { error: 'body must be a JSON array of fingerprint ids' });
        try {
          return json(res, 200, { ok: true, ...store.acceptCoverage(repo, region, keysHash, ids) });
        } catch (err) {
          return json(res, 400, { error: String(err?.message ?? err) });
        }
      }
      if (!token) return json(res, 503, { error: 'this host accepts no uploads — start it with a token' });
      const auth = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
      if (!tokenMatches(auth, token)) return json(res, 401, { error: 'bad or missing token' });
      if (path === '/api/publish') return void (await publish(req, res, url));
      // TAKING DOWN takes the same admin token as publishing. `builds` has no default: a request that
      // forgot to say how much must not mean everything.
      if (path === '/api/unpublish') {
        const repo = normalizeRepo(url.searchParams.get('repo'));
        const slug = normalizeSegment(url.searchParams.get('slug'));
        // A PULL REQUEST'S BUILDS, all of them, when it closes. None left is not an error: a request that
        // never published, or one cleaned up twice, has nothing to take down.
        if (url.searchParams.has('pr')) {
          const pr = normalizePr(url.searchParams.get('pr'));
          if (!repo || !pr) return json(res, 400, { error: 'repo and pr (a number) are required' });
          if (url.searchParams.has('builds')) return json(res, 400, { error: 'pr and builds are two different removals: pass one' });
          if (url.searchParams.has('slug') && !slug) return json(res, 400, { error: 'slug must be [A-Za-z0-9._-]' });
          const dryRun = url.searchParams.get('dryRun') === '1';
          return json(res, 200, { ok: true, dryRun, repo, pr, ...(slug ? { slug } : {}), ...store.unpublishPr(repo, pr, { slug, dryRun }) });
        }
        const builds = normalizeSegment(url.searchParams.get('builds'));
        if (!repo || !slug || !builds) return json(res, 400, { error: 'repo, slug and builds (all, old, or a build\'s commit or hash) are required' });
        if (builds !== 'all' && builds !== 'old' && builds.length < 7) return json(res, 400, { error: 'name a build by at least 7 characters' });
        const dryRun = url.searchParams.get('dryRun') === '1';
        const r = store.unpublish(repo, slug, { builds, dryRun });
        if (r.error === 'missing') return json(res, 404, { error: `nothing published at ${repo} ${slug}${builds === 'all' || builds === 'old' ? '' : ` for ${builds}`}` });
        if (r.error === 'ambiguous') return json(res, 409, { error: `${builds} names several builds: ${r.matches.join(', ')}` });
        if (r.error === 'served') return json(res, 409, { error: `${builds} is what \`latest\` or a branch serves: publish another build first, or take the whole lagoon down` });
        return json(res, 200, { ok: true, dryRun, repo, slug, ...r });
      }
      // MINT AN INGEST TOKEN over the admin API, so `motu coverage init` needs no shell on this
      // machine. Same effect as `motu-host access --repo <r> --ingest`: the secret is returned once
      // and only its hash is kept. Minting again REPLACES the previous token for that repo.
      if (path === '/api/access/ingest') {
        const repo = normalizeRepo(url.searchParams.get('repo'));
        if (!repo) return json(res, 400, { error: 'repo must be `name` or `owner/name`, [A-Za-z0-9._-]' });
        const file = resolvePath(store.root, 'access.json');
        let raw = {};
        try {
          raw = JSON.parse(readFileSyncFs(file, 'utf8'));
        } catch {
          raw = {};
        }
        if (!raw || typeof raw !== 'object') raw = {};
        if (!raw.repos || typeof raw.repos !== 'object') raw.repos = {};
        const secret = randomBytes(32).toString('hex');
        raw.repos[repo] = { ...(raw.repos[repo] ?? {}), ingestHash: digest(secret).toString('hex') };
        writeFileSyncFs(file, `${JSON.stringify(raw, null, 2)}\n`);
        return json(res, 200, { ok: true, repo, token: secret });
      }
      if (path === '/api/blobs/missing') {
        let hashes;
        try {
          hashes = JSON.parse((await readBody(req, 4 * 1024 * 1024)).toString('utf8'))?.hashes;
        } catch {
          hashes = null;
        }
        if (!Array.isArray(hashes)) return json(res, 400, { error: 'body must be {"hashes": [sha256, …]}' });
        return json(res, 200, { missing: store.missingBlobs(hashes.slice(0, 20_000)) });
      }
      if (path === '/api/baseline') return void (await baseline(req, res, url));
      if (path === '/api/baseline/accept') return void (await acceptBaseline(req, res, url));
      if (path === '/api/live/draft') {
        const repo = normalizeRepo(url.searchParams.get('repo'));
        const slug = normalizeSegment(url.searchParams.get('slug'));
        if (!repo || !slug) return json(res, 400, { error: 'repo and slug are required' });
        // A TOUCH IS A HEARTBEAT, not a push. A draft expires the way a live URL does, and re-sending
        // half a megabyte every thirty seconds to say "still here" would be absurd — so the beat that
        // keeps a PULLED member alive has a pushed equivalent that carries no bytes.
        //
        // 404 when there is nothing to keep alive, rather than a silent success: the alternative is a
        // registry reporting a live lagoon with no bytes behind it, which serves a 404 to whoever
        // follows the badge.
        if (url.searchParams.get('touch') === '1') {
          const held = drafts.bytesFor(repo, slug);
          if (!held) return json(res, 404, { error: 'no draft to keep alive — send one first' });
          drafts.set(repo, slug, held);
          // A CHUNKED draft's chunks are named by no record, so they live on being mentioned.
          const heldManifest = parseManifest(held);
          if (heldManifest) store.missingBlobs([hashBytes(held), ...Object.values(heldManifest.files)]);
          return json(res, 200, { ok: true, member: `${repo}/${slug}`, touched: true, ttlMs: 90_000 });
        }
        // The same wire limit publishing uses. A lagoon is one file and a large one is ~1 MB; the cap
        // is here so a token holder cannot push the host's memory over instead of a page.
        const body = await readBody(req, 8 * 1024 * 1024);
        if (!body?.length) return json(res, 400, { error: 'a draft needs a body' });
        // A CHUNKED draft is a manifest whose chunks were sent first. Refuse one naming a chunk that is
        // not here — served, it would be a page that loads and then fails on a missing module.
        const draftManifest = parseManifest(body);
        if (draftManifest) {
          const missing = store.missingBlobs(Object.values(draftManifest.files));
          if (missing.length) return json(res, 422, { error: `draft names ${missing.length} chunk(s) this host does not have — send them first`, missing });
          store.putBlob(body);
        } else if (String(req.headers['content-type'] ?? '').startsWith(MANIFEST_TYPE)) {
          return json(res, 400, { error: 'not a lagoon manifest' });
        }
        drafts.set(repo, slug, body);
        // TELL THE PEOPLE LOOKING. This is the half a proxied live lagoon gets for free, because
        // there the dev server owns the channel; pushed, the arrival of the bytes IS the event.
        const told = reload.fire(repo, slug);
        return json(res, 200, { ok: true, member: `${repo}/${slug}`, bytes: body.length, reloaded: told, ttlMs: 90_000 });
      }
      if (path === '/api/live' || path === '/api/live/off') {
        const repo = normalizeRepo(url.searchParams.get('repo'));
        const slug = normalizeSegment(url.searchParams.get('slug'));
        if (!repo || !slug) return json(res, 400, { error: 'repo and slug are required' });
        if (path === '/api/live/off') {
          // BOTH KINDS. `--live-push` and `--live-url` are two ways to be the same thing to a viewer,
          // so stopping is one act: leaving a draft behind after the announcement went would keep the
          // badge on and serve bytes from a process that has exited.
          const cleared = live.clear(repo, slug);
          const draftCleared = drafts.clear(repo, slug);
          return json(res, 200, { ok: true, cleared: cleared || draftCleared });
        }
        let where;
        try {
          where = JSON.parse((await readBody(req, 4096)).toString('utf8'))?.url;
        } catch {
          where = null;
        }
        // LOOPBACK BY DEFAULT, and that default does not move. This host FETCHES whatever it is told,
        // so an unrestricted registry makes it an open relay for the machine it runs on — pointed at a
        // cloud metadata endpoint, say, by anyone holding the token. The rule stays; what is new is
        // that an operator can widen it deliberately, for the case it was refusing: a dev server on
        // somebody's laptop, reachable over a tailnet or a tunnel.
        //
        // AN ALLOWLIST THE OPERATOR WRITES, not a flag the caller sets. "I trust these names" is a
        // different claim from "anyone with the token may point me anywhere", and only the person
        // running the host can make the first one. Unset means today's behaviour exactly.
        //
        //     MOTU_LIVE_ALLOW=.tailnet.ts.net,laptop.lan
        //
        // KNOW WHAT THIS DOES NOT BUY YOU. A name on the list is checked as a NAME; it is not
        // resolved, so a name you allow that later resolves somewhere else is a URL this host will
        // fetch. That is why the list is names rather than a subnet, why it is opt-in, and why the
        // metadata range below is refused whatever the list says — a broad suffix should not be able
        // to open the one address that turns SSRF into credentials.
        const liveAllowed = (candidate) => {
          let u;
          try {
            u = new URL(candidate);
          } catch {
            return false;
          }
          if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
          // NEVER, on any list. 169.254.0.0/16 is where cloud metadata lives; 0.0.0.0 and [::] mean
          // "this machine" by another spelling.
          if (/^(169\.254\.|0\.0\.0\.0$|\[?::\]?$)/.test(u.hostname)) return false;
          if (/^(127\.0\.0\.1|localhost|\[?::1\]?)$/.test(u.hostname)) return true;
          const allow = String(process.env.MOTU_LIVE_ALLOW ?? '')
            .split(',')
            .map((x) => x.trim().toLowerCase())
            .filter(Boolean);
          const host = u.hostname.toLowerCase();
          // A leading dot is a SUFFIX ("any name under this tailnet"); anything else is exact.
          return allow.some((a) => (a.startsWith('.') ? host.endsWith(a) : host === a));
        };
        if (typeof where !== 'string' || !liveAllowed(where.replace(/\/+$/, '')))
          return json(res, 400, {
            error: process.env.MOTU_LIVE_ALLOW
              ? 'url must be loopback or a host named in MOTU_LIVE_ALLOW'
              : 'url must be http://127.0.0.1:<port> — set MOTU_LIVE_ALLOW to permit named hosts',
          });
        const endpoint = where.replace(/\/+$/, '');
        // PROVE IT ANSWERS, ONCE, before taking it. Loopback passes the rule above, but loopback is
        // THIS machine: a dev server on a laptop announcing its own `127.0.0.1` names an address that
        // only works here through an `ssh -R` tunnel — which is legitimate, so the address alone cannot
        // decide. Fetching can. Without this the host stored a URL it could never reach, every viewer
        // fell back to the last publish, and the dev server kept re-announcing it every thirty
        // seconds, so the fallback never ended. Probed only when the URL is NEW for this member: a
        // heartbeat for an address already proven is not asked again.
        if (live.endpointFor(repo, slug) !== endpoint) {
          // A plain GET whose body is thrown away and whose connection is not kept: the probe must
          // leave nothing behind in the pool that a later request — the reload stream above all,
          // which never ends — could be handed.
          const answered = await fetch(endpoint, { signal: AbortSignal.timeout(3000), headers: { connection: 'close' } })
            .then(async (r) => {
              await r.body?.cancel().catch(() => {});
              return true;
            })
            .catch(() => false);
          if (!answered) {
            return json(res, 422, {
              error: `this host could not reach ${endpoint}${/^https?:\/\/(127\.|localhost|\[?::1)/.test(endpoint) ? " — that is the host's own loopback, not the dev machine's" : ''}`,
              hint: 'push builds instead (`motu lagoon serve --watch --live-push`), or announce an address this host can reach (`--live-url`)',
            });
          }
        }
        live.set(repo, slug, endpoint);
        return json(res, 200, { ok: true, member: `${repo}/${slug}`, url: where, ttlMs: 90_000 });
      }
      return json(res, 404, { error: `no route for POST ${path}` });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD')
      return json(res, 405, { error: `${req.method} not allowed` });

    if (path === '/') {
      // FILTERED, or the gate leaks the very thing it hides: a private repo the visitor cannot open
      // would still be listed here by name, with its lagoon count.
      const repos = mergeLive(store.listRepos(), [...live.list(), ...drafts.list()]).filter((r) => readable(r.repo));
      return html(res, 200, rootIndexPage({ repos, stats: store.stats() }), NO_STORE);
    }

    const segments = path.split('/').filter(Boolean).map(decodeURIComponent);

    // ONE FILE of a file tree (manifest.mjs): whole, or the byte range asked for — a JVM in the browser
    // reads its jars that way. Keyed by the tree's content, so cached for a year; not gated by repo, for
    // the reason the chunks below are not: the address is a 256-bit hash only an allowed page holds.
    if (segments[0] === '__motu_tree' && segments.length >= 3) {
      const tree = treeByHash(segments[1]);
      const name = segments.slice(2).join('/');
      const file = tree?.files[name];
      if (!file) return json(res, 404, { error: 'no such file' });
      // A file stored compressed goes whole, with its encoding (a range of compressed bytes means nothing
      // to the reader); a page marked `isolate` isolates itself (manifest.mjs), unless the page that
      // embeds it says it is cross-origin isolated already (`motu-coi=1`, native-islands' FrameSocket):
      // a frame with a Document-Isolation-Policy always gets a process of its own, which Chrome on
      // Android runs as background work on the slow cores, while one under an isolated parent shares
      // the parent's foreground process. The flag is in the URL, so each answer is cached apart.
      // A file with an address of its own (`at`): sent there, for good, when that tree holds these very
      // bytes as its only file. A browser caches the redirect with the tree, and the file once for every
      // build that has it. Anything else (no such tree on this host, another file) is served here.
      const own = file.at ? sharedAt(tree, file, name) : null;
      if (own) {
        res.writeHead(308, { location: own, ...IMMUTABLE, ...IN_TREE });
        return res.end();
      }
      const head = { 'content-type': contentTypeOf(name), ...IMMUTABLE, ...IN_TREE };
      if (file.encoding) head['content-encoding'] = file.encoding;
      else head['accept-ranges'] = 'bytes';
      if (file.isolate && url.searchParams.get('motu-coi') !== '1') head['document-isolation-policy'] = 'isolate-and-require-corp';
      const range = file.encoding ? null : parseRange(req.headers.range, file.size);
      if (range === false) {
        res.writeHead(416, { ...head, 'content-range': `bytes */${file.size}` });
        return res.end();
      }
      const [start, end] = range ?? [0, file.size];
      if (range) head['content-range'] = `bytes ${start}-${end - 1}/${file.size}`;
      if (req.method === 'HEAD') {
        res.writeHead(range ? 206 : 200, { ...head, 'content-length': end - start });
        return res.end();
      }
      const bytes = readTreeFile(tree, file, start, end);
      if (!bytes) return json(res, 404, { error: 'a part of this file is not on this host' });
      return send(res, range ? 206 : 200, head['content-type'], bytes, head);
    }

    // The bytes of one shot, by content hash — immutable, so cache it for a year.
    if (segments[0] === 'shot' && segments[1]) {
      const bytes = store.readHash(segments[1]);
      if (!bytes) return html(res, 404, errorPage(404, 'no such shot'), NO_STORE);
      return send(res, 200, 'image/png', bytes, IMMUTABLE);
    }

    // ONE CHUNK of a chunked lagoon, through the manifest that names it. Keyed by the manifest's
    // content, so it never changes at this address and is cached for a year. Not gated by repo: the
    // address is a 256-bit hash only a page that was allowed to load already holds.
    if (segments[0] === '__motu_assets' && segments.length >= 3) {
      const m = manifestByHash(segments[1]);
      const name = segments.slice(2).join('/');
      const h = m?.files[name];
      const bytes = h ? store.readHash(h) : null;
      if (!bytes) return json(res, 404, { error: 'no such chunk' });
      return send(res, 200, contentTypeOf(name), bytes, IMMUTABLE);
    }

    // --- a LIVE dev server's own sub-paths ----------------------------------------------------
    //
    // A published lagoon is ONE self-contained page, so proxying a single URL was always enough. A dev
    // server is an ORIGIN: its page references `/@vite/client`, `/@react-refresh` and a module graph,
    // and those resolved at this host's root, where nothing served them — the viewer got the HTML and
    // a 404 for everything in it. Measured directly: `/@vite/client` was 404 here and 200 on the dev
    // server.
    //
    // So the member's path is a PREFIX, and everything under it belongs to whatever is live there. The
    // CLI sets Vite's `base` to the same prefix, which is what makes the dev server emit URLs that
    // arrive here in the first place.
    //
    // Parsed around `latest` rather than from the right, because the tail is now arbitrary. The LAST
    // occurrence wins, so a repository whose own name ends in `latest` still resolves.
    if (segments.length >= 4) {
      const at = segments.lastIndexOf('latest');
      if (at >= 1 && segments.length > at + 2) {
        const liveRepo = normalizeRepo(segments.slice(0, at).join('/'));
        const liveSlug = normalizeSegment(segments[at + 1]);
        const rest = segments.slice(at + 2);
        const endpoint = liveRepo && liveSlug && readable(liveRepo) ? live.endpointFor(liveRepo, liveSlug) : null;
        // `__motu_frame` IS THIS HOST'S ADDRESS, NOT THE DEV SERVER'S — the one tail under a member
        // prefix that must not be forwarded.
        //
        // Everything else below a live member belongs to Vite, which is why the path goes whole. The
        // frame suffix is the exception: it means "the bytes without the shell", it is answered by the
        // member route further down (which proxies the dev server's ROOT for a live member), and Vite
        // has no such route — so forwarding it returned 404 for a page that exists.
        //
        // The symptom was a blank frame and a dock stuck on "waiting for the lagoon…", because the
        // shell renders fine and only its iframe 404s. It appears exactly when a member is LIVE, which
        // is why a published lagoon looked healthy and starting a dev server "broke" it.
        const tail = rest[rest.length - 1];
        //
        // `__motu_reload` IS THE THIRD EXCEPTION. This branch BUFFERS (`arrayBuffer()`), and a reload
        // stream never ends — so a viewer's EventSource was held open with no headers, forever, and a
        // live lagoon never reloaded through this host. The member route below streams it.
        if (endpoint && tail !== '__motu_hmr' && tail !== '__motu_reload' && !rest.includes('__motu_frame')) {
          // THE RAW TAIL, not the decoded segments re-encoded. `segments` is decoded, so rebuilding
          // the path with `encodeURIComponent` turned `@vite/client` into `%40vite/client` and the
          // dev server answered 404 — a bug introduced by being careful in the wrong direction.
          // THE PATH IS FORWARDED WHOLE. The CLI sets Vite's `base` to this same member prefix, so the
          // prefix belongs to the DEV SERVER — it serves `/<repo>/latest/<slug>/@vite/client` and
          // knows nothing about `/@vite/client`. Stripping it here (the obvious reverse-proxy reflex)
          // asked for a path that does not exist: 404 through the host, 200 on the dev server at the
          // full address.
          const target = `${endpoint.replace(/\/+$/, '')}${path}${url.search}`;
          try {
            const up = await fetch(target, { headers: { accept: req.headers.accept ?? '*/*' } });
            const body = Buffer.from(await up.arrayBuffer());
            const headers = { 'cache-control': 'no-store' };
            for (const h of ['content-type', 'etag', 'last-modified']) {
              const v = up.headers.get(h);
              if (v) headers[h] = v;
            }
            res.writeHead(up.status, headers);
            return void res.end(body);
          } catch {
            // NO FALLBACK TO PUBLISHED BYTES HERE. The page route can fall back because both sides are
            // HTML; a module request answered with a published page would be handed to the browser as
            // JavaScript and fail somewhere unrelated to the cause.
            return json(res, 502, { error: 'the live dev server did not answer' });
          }
        }
      }
    }

    // --- per-repo ---------------------------------------------------------------------------
    // Parsed FROM THE RIGHT: a repo id may carry an owner segment (`acme/web`), so the last two
    // segments are ref and slug and everything before them is the repo.
    if (segments.length >= 3) {
      // The reload stream hangs off the page's own path, so strip it before parsing repo/ref/slug —
      // otherwise `/<repo>/latest/all/__motu_reload` parses as a repo called `<repo>/latest`.
      //
      // `__motu_frame` is stripped the same way and for the same reason. THE PAGE IS NOW A SHELL: the
      // canonical URL serves a rail plus this lagoon framed, so the bytes need an address of their own
      // and this is it. The name is not new — the shell's own script already derived a page href by
      // splitting a frame address on `/__motu_frame` (`views.mjs`), which is how the half-built
      // per-lagoon rail expected to address a member long before a route answered there.
      const isReload = segments[segments.length - 1] === '__motu_reload';
      const withoutReload = isReload ? segments.slice(0, -1) : segments;
      const isFrame = withoutReload[withoutReload.length - 1] === '__motu_frame';
      const parts = isFrame ? withoutReload.slice(0, -1) : withoutReload;
      const slug = normalizeSegment(parts[parts.length - 1]);
      const ref = normalizeSegment(parts[parts.length - 2]);
      const repo = normalizeRepo(parts.slice(0, -2).join('/'));
      if (repo && ref && slug) {
        // 404, NOT 403, for a private repo somebody cannot read. A 403 confirms the repo exists,
        // which is the one thing a private host should not tell an unauthenticated stranger — and the
        // name of an unreleased project is often the interesting part.
        //
        // AND IT HAS TO SAY WHAT A MISS SAYS. This used to render `nothing at ${path}` — with the
        // leading slash — while the not-found below renders `nothing at ${repo}/${ref}/${slug}`
        // without one. One character apart, and enough: a refusal was distinguishable from an absence
        // by reading the page, so the status code withheld what the body then handed over. The two
        // are now the same string, which is the property the 404 was chosen for in the first place.
        if (!readable(repo)) return html(res, 404, errorPage(404, `nothing at ${repo}/${ref}/${slug}`), NO_STORE);

        if (ref === 'tethered') return tetheredPage({ req, res, url, repo, slug, isFrame, isReload, controls, driver, access });

        // LIVE ON THE CANONICAL URL, not only inside a gallery.
        //
        // `latest` already means "always current"; it just meant current as of the last publish. A
        // project being worked on right now has a dev server that IS the answer, and the only way to
        // see it was to compose a group and open a frame — so the URL a person actually bookmarks
        // was the one place liveness did not reach.
        //
        // `latest` ONLY. An immutable URL keyed by content must never be live: being able to say
        // "this exact page, forever" is the entire reason that URL exists, and serving something else
        // from it would break the one promise it makes.
        // A PUSHED DRAFT WINS OVER A PULLED ONE, and over the store. Precedence rather than exclusion
        // because both can briefly be true — a dev server that announced a URL and then switched to
        // pushing keeps its registry entry until the TTL runs out — and the draft is the newer fact.
        //
        // `latest` ONLY, exactly as below: an immutable URL keyed by content must never be live.
        const draft = ref === 'latest' ? drafts.bytesFor(repo, slug) : null;
        if (draft) {
          if (isReload) {
            // THE HOST OWNS THIS CHANNEL when it is serving bytes rather than forwarding a request.
            // Headers first and flushed, or the browser holds the connection as pending and the
            // EventSource never reaches `open` — which looks exactly like a server that never reloads.
            res.writeHead(200, {
              'content-type': 'text/event-stream',
              'cache-control': 'no-store',
              connection: 'keep-alive',
              'x-accel-buffering': 'no',
            });
            res.write(': open\n\n');
            reload.open(repo, slug, res);
            return; // held open on purpose; `reloadChannels` drops it when the socket closes
          }
          return html(res, 200, withRepoMeta(wrapFragment(pageOf(draft), { title: slug }), repo), NO_STORE);
        }

        let liveUrl = ref === 'latest' ? live.endpointFor(repo, slug) : null;
        if (liveUrl) {
          const rec = store.resolveRef(repo, ref, slug);
          // The stored record travels with it so `proxyLive` can fall back to the last published
          // bytes if the dev server has gone away between resolving and asking.
          const member = { repo, slug, hash: rec?.hash ?? null, title: rec?.title ?? slug };
          const sub = isReload ? '/__motu_reload' : `/${url.search}`;
          // `false` = the dev server did not answer; fall through to the stored path below.
          if ((await proxyLive(liveUrl, sub, req, res, member)) !== false) return;
          liveUrl = null; // it did not answer: the stored page below must not call itself live
        }
        if (isReload) return html(res, 404, errorPage(404, 'nothing is serving this page live'), NO_STORE);

        const rec = store.resolveRef(repo, ref, slug);
        if (!rec) return html(res, 404, errorPage(404, `nothing at ${repo}/${ref}/${slug}`), NO_STORE);

        // THE SHELL, unless the bytes were asked for by name.
        //
        // `b1719dd` said the rail "stops belonging to a group and belongs to every lagoon:
        // `/<repo>/<ref>/<slug>` serves the shell" — and then only the group route ever rendered one,
        // so the canonical URL a person bookmarks stayed a bare artifact with no rail, no dock and no
        // lens. That is what made a group the only way to LOOK at more than one lagoon, which is the
        // reason groups outlived the decision to remove them.
        //
        // The rail lists everything this viewer may see, with the one they opened selected — the
        // honest list rather than a curated one, which is what needs no group to maintain.
        if (!isFrame) {
          const here = `/${repo}/${ref}/${slug}`;
          const members = store
            .resolveAll(live.endpointFor)
            .filter((m) => readable(m.repo))
            .map((m) => {
              const latest = m.live ? null : store.resolveRef(m.repo, 'latest', m.slug);
              return { ...m, sealed: !!latest && isSealed(m.repo, latest), frameHref: `/${m.repo}/latest/${m.slug}/__motu_frame` };
            });
          // THE TETHERED ONES, while their machine is there: another address, opened as a page of its own
          // (it takes the control secret, and one browser drives it). Every reader of the repo sees the row,
          // as that address already tells them; opening it is what the control secret is for.
          const tethered = tethers.list()
            .filter((t) => readable(t.repo) && !isPublic(access, t.repo))
            .map((t) => {
              const known = members.find((m) => m.repo === t.repo && m.slug === t.slug);
              return { repo: t.repo, slug: t.slug, title: t.lab ? `${t.slug} (lab)` : known?.title ?? t.slug, sha: t.lab ? null : known?.sha ?? null, brand: known?.brand ?? null, tether: t, open: `/${t.repo}/tethered/${t.slug}` };
            });
          // THIS lagoon first in its own rail, and at the exact ref that was opened — an immutable
          // build is a different page from `latest`, and framing `latest` here would quietly show
          // someone a page other than the one their URL names.
          const self = {
            repo,
            slug,
            hash: rec.hash,
            title: rec.title ?? slug,
            sha: rec.sha ?? null,
            live: liveUrl ?? null,
            brand: members.find((m) => m.repo === repo)?.brand ?? null,
            sealed: !liveUrl && isSealed(repo, rec),
            // THE STATE THE URL NAMES, CARRIED INTO THE FRAME. `?target=…&scenario=…` is addressed by
            // the artifact, which only ever sees the frame's own URL — so a shell that built this
            // href bare threw the name away before anything could read it, and
            // `motu lagoon states --base <hosted url>` printed addresses that all served the DEFAULT
            // state. Not the refusal the artifact engineers against (`__motuLagoonState.ok: false`,
            // banner, console error): the frame was never told a name, so it had nothing to refuse,
            // and the reader gets a plausible screen while believing it is the one they asked for.
            //
            // SELF ONLY. Every other member of the rail is a DIFFERENT lagoon, where this lagoon's
            // scenario name means nothing — appending it there would turn one wrong page into a
            // railful of them.
            frameHref: `${here}/__motu_frame${url.search}`,
          };
          const rest = members.filter((m) => !(m.repo === repo && m.slug === slug));
          const all = [self, ...rest, ...tethered];
          // A lagoon that runs its app IN the viewer's browser (a native web build) gets a shell that is
          // cross-origin isolated: its renderer then runs in this page's own process. Isolated only by its
          // frame's Document-Isolation-Policy, the renderer had a process of its own, which Chrome on
          // Android schedules as background work, on the slow cores: 5 s a frame where 50 ms was possible.
          const own = store.read(repo, rec.id, rec.hash);
          const isolated = own && runsInBrowser(pageOf(own, rec.hash));
          return html(res, 200, lagoonPage({ members: all, focus: 0, live: true, docTitle: self.title, isolated }), isolated ? { ...NO_STORE, ...isolatedShell(req) } : NO_STORE);
        }

        const bytes = store.read(repo, rec.id, rec.hash);
        if (!bytes) return html(res, 410, errorPage(410, 'the object behind this URL has been swept'), NO_STORE);
        return html(res, 200, withRepoMeta(wrapFragment(pageOf(bytes, rec.hash), { title: rec.title }), repo), { ...(rec.mutable ? NO_STORE : IMMUTABLE), ...embeddable(req) });
      }
    }

    const repo = normalizeRepo(segments.join('/'));
    // LIVE SLUGS ARE PART OF THE LISTING, and a repo whose ONLY members are live still has a page.
    // `store.listRepo` answers from published records alone, so without this a branch preview 404s at
    // the repo level while serving perfectly one path deeper — reachable, unlistable, undiscoverable.
    // BOTH KINDS OF LIVE. A member is live by PULL (a dev server this host can fetch) or by PUSH (a
    // draft: the machine sends its bytes, because the host cannot reach it). `/api/live` has always
    // reported both; this listing read only the first, so a pushed member served perfectly at its own
    // URL and appeared nowhere — which is indistinguishable, to the person looking for it, from not
    // being there at all.
    //
    // Push is not the exotic case. It is what a host on a VPS gets from every laptop in the team.
    const liveSlugs = repo
      ? [...live.list(), ...drafts.list()]
          .filter((e) => e.member.slice(0, e.member.lastIndexOf('/')) === repo)
          .map((e) => e.member.slice(e.member.lastIndexOf('/') + 1))
      : [];
    const listing = repo && readable(repo) && store.listRepo(repo);
    if (listing) return html(res, 200, repoIndexPage({ ...listing, liveSlugs }), NO_STORE);
    if (repo && readable(repo) && liveSlugs.length)
      return html(res, 200, repoIndexPage({ repo, aliases: {}, history: [], liveSlugs }), NO_STORE);

    return html(res, 404, errorPage(404, `nothing at ${path}`), NO_STORE);
  }

  /**
   * The tethered address of a lagoon: the published page, told that its app is reached through here
   * (tether.mjs). The caller has checked that this reader may see the repo.
   */
  function tetheredPage({ req, res, url, repo, slug, isFrame, isReload, controls, driver, access }) {
    const rec = store.resolveRef(repo, 'latest', slug);
    // A public repo has none, and says what a miss says.
    const t = tethers.get(repo, slug);
    if (isPublic(access, repo) || !(rec || t || controls(repo)) || isReload) return html(res, 404, errorPage(404, `nothing at ${repo}/tethered/${slug}`), NO_STORE);
    const root = `/${repo}/tethered/`;
    const here = `${root}${slug}`;
    // Seen by this host over plain HTTP even when the viewer's side is not: the proxy in front says so.
    const cookie = (name, value) => `${name}=${encodeURIComponent(value)}; Path=${root}; HttpOnly; SameSite=Lax; Max-Age=2592000${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;
    if (url.searchParams.has('c')) {
      const clean = new URL(url.href);
      clean.searchParams.delete('c');
      res.writeHead(302, { location: clean.pathname + clean.search, 'set-cookie': cookie(CONTROL_COOKIE, url.searchParams.get('c') ?? ''), 'cache-control': 'no-store' });
      return void res.end();
    }
    const no = (status, message, subtitle) => html(res, status, errorPage(status, message, subtitle), NO_STORE);
    if (!t) return no(503, `${repo} ${slug} is tethered to no machine at the moment.${rec ? ` Its sealed lagoon, at /${repo}/latest/${slug}, needs none.` : ''}`, 'offline');
    if (!controls(repo)) return no(403, `This lagoon runs on ${t.machine}. Driving it takes the repository's control link, which reading it does not give.`, 'not yours to drive');
    const who = driver || randomBytes(16).toString('hex');
    if (!tethers.free(t, who)) return no(409, `Somebody else is driving this lagoon on ${t.machine}. Reload once they have left.`, 'in use');
    if (t.lab) {
      if (isFrame) return no(404, 'this one is a page of its own');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...LAB_HEADERS, ...(driver ? {} : { 'set-cookie': cookie(DRIVER_COOKIE, who) }) });
      return void res.end(labPage({ at: `${here}/__motu_lab/`, secret: 'tethered', until: t.until }));
    }
    if (isFrame) {
      const bytes = store.read(repo, rec.id, rec.hash);
      if (!bytes) return no(410, 'the object behind this URL has been swept');
      return html(res, 200, withTether(withRepoMeta(wrapFragment(pageOf(bytes, rec.hash), { title: rec.title }), repo), `${here}/__motu_renderer`), NO_STORE);
    }
    const self = { repo, slug, hash: rec.hash, title: rec.title ?? slug, sha: rec.sha ?? null, live: null, brand: null, tether: t, frameHref: `${here}/__motu_frame${url.search}` };
    const left = Math.max(1, Math.round((t.until - Date.now()) / 60_000));
    return html(res, 200, lagoonPage({ members: [self], focus: 0, live: true, docTitle: `${self.title} (tethered)`, notice: `Tethered: this app is running on ${t.machine}, for ${left} more minute${left === 1 ? '' : 's'}` }),
      { ...NO_STORE, ...(driver ? {} : { 'set-cookie': cookie(DRIVER_COOKIE, who) }) });
  }

  /** One of the two requests of a tethered lab's page: `<repo>/tethered/<slug>/__motu_lab/<what>`. */
  async function labAsk(req, res, segs) {
    const [what, slug] = [segs.at(-1), normalizeSegment(segs.at(-3))];
    const repo = normalizeRepo(segs.slice(0, -4).join('/'));
    const { readable, controls, driver } = readerOf(req);
    const t = repo && slug && readable(repo) ? tethers.get(repo, slug) : null;
    if (!t?.lab || req.method !== LAB_ASKS[what]) return json(res, 404, { error: 'nothing is tethered here any more' });
    if (!controls(repo) || !driver) return json(res, 403, { error: 'driving this lagoon takes its control link' });
    // A header no other site's page can send here: this host answers no preflight.
    if (req.headers['x-motu-lab'] !== 'tethered') return json(res, 403, { error: 'asked from another page' });
    if (!tethers.free(t, driver)) return json(res, 409, { error: `somebody else is driving this lagoon on ${t.machine}` });
    let body;
    try { body = what === 'act' ? await readBody(req, 1_000_000) : undefined; } catch (e) { return json(res, e.status ?? 400, { error: e.message }); }
    try {
      const said = await tethers.ask(t, driver, what, body);
      res.writeHead(said.status, { 'content-type': 'application/json', ...LAB_HEADERS });
      return void res.end(said.body);
    } catch {
      return json(res, 502, { error: `${t.machine} did not answer` });
    }
  }

  /** A machine offering itself, or its connection for one viewer. The admin token's, as a publish is. */
  function tetherSocket(url, req, socket, head) {
    const { adminOk, access } = readerOf(req);
    if (!adminOk) return refuseSocket(socket, 401, 'a tether needs this host\'s token');
    if (url.pathname === '/api/tether/dial') return tethers.dialled({ id: url.searchParams.get('id'), socket, head });
    const repo = normalizeRepo(url.searchParams.get('repo'));
    const slug = normalizeSegment(url.searchParams.get('slug'));
    const minutes = Number(url.searchParams.get('minutes'));
    if (!repo || !slug) return refuseSocket(socket, 400, 'repo and slug are required');
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) return refuseSocket(socket, 400, `minutes: wants 1 to ${MAX_MINUTES}`);
    if (isPublic(access, repo)) return refuseSocket(socket, 403, `${repo} is public, and a tethered lagoon runs on your machine: make it private first (motu-host access --repo ${repo} --private)`);
    const lab = url.searchParams.get('lab') === '1'; // it has a page of its own: nothing to publish first
    if (!lab && !store.resolveRef(repo, 'latest', slug)) return refuseSocket(socket, 404, `nothing is published at ${repo}/latest/${slug}: publish it first`);
    tethers.open({ repo, slug, minutes, lab, machine: String(url.searchParams.get('machine') || 'a machine').slice(0, 64), socket });
  }

  /** A viewer's socket to the app of a tethered lagoon. */
  function viewerSocket(repo, slug, req, socket) {
    const { readable, controls, driver } = readerOf(req);
    const t = repo && slug && readable(repo) ? tethers.get(repo, slug) : null;
    if (!t || t.lab) return refuseSocket(socket, 404, 'nothing is tethered here');
    if (!controls(repo) || !driver) return refuseSocket(socket, 403, 'driving this lagoon takes its control link');
    // A page of another site cannot drive it with this browser's cookies.
    let from = null;
    try { from = new URL(req.headers.origin).host; } catch { /* no origin, or not an address */ }
    if (from !== req.headers.host) return refuseSocket(socket, 403, 'asked from another site');
    tethers.join(t, driver, req, socket);
  }

  /**
   * Accept a coverage corpus for one repo and fold it into what is already stored.
   *
   * FOLDED HERE, NOT APPENDED. A corpus is a set of distinct states with counts, and two corpora for
   * the same declaration are added by merging their entries — which is arithmetic on motu's own
   * format, and the reason `mergeCorpora` lives in @motujs/coverage rather than in each backend that
   * ever stores one. Appending would give a file that grows with traffic and a report that counts the
   * same state many times.
   *
   * BUCKETED BY DECLARATION. `keysHash` stamps which key list a corpus was recorded against; a
   * corpus taken against a different declaration is not comparable to this one, so it is kept
   * separately rather than mixed. That also makes cleanup after a region changes a single delete.
   */
  async function ingestCoverage(req, res, url, repo) {
    const region = normalizeSegment(url.searchParams.get('region') || '');
    if (!region) return json(res, 400, { error: 'region is required' });
    let incoming;
    try {
      incoming = JSON.parse((await readBody(req, 1_000_000)).toString('utf8'));
    } catch {
      return json(res, 400, { error: 'body must be a JSON corpus' });
    }
    if (!Array.isArray(incoming?.entries) || !Array.isArray(incoming?.keys))
      return json(res, 400, { error: 'a corpus needs `keys` and `entries`' });
    try {
      const result = store.mergeCoverage(repo, region, incoming);
      // NOTHING ABOUT THE CORPUS COMES BACK. The caller is an application server forwarding on behalf
      // of a browser; it needs to know the write LANDED so the client can stop re-reporting that
      // state, and it has no business reading what anyone else's browser has reached.
      return json(res, 200, { ok: true, states: result.states });
    } catch (err) {
      return json(res, 400, { error: String(err?.message ?? err) });
    }
  }

  async function publish(req, res, url) {
    const repo = normalizeRepo(url.searchParams.get('repo'));
    const slug = normalizeSegment(url.searchParams.get('slug'));
    if (!repo) return json(res, 400, { error: 'repo must be `name` or `owner/name`, [A-Za-z0-9._-]' });
    if (!slug) return json(res, 400, { error: 'slug must be [A-Za-z0-9._-]' });
    const title = (url.searchParams.get('title') || slug).slice(0, 200);
    const sha = normalizeSegment(url.searchParams.get('sha') || '') || null;
    const branch = normalizeSegment(url.searchParams.get('branch') || '') || null;
    const pr = url.searchParams.has('pr') ? normalizePr(url.searchParams.get('pr')) : null;
    if (url.searchParams.has('pr') && !pr) return json(res, 400, { error: 'pr must be a pull request number' });
    // A CSS COLOUR, not a segment: the value is whatever the project declared, which can be a hex, an
    // hsl() or a color-mix(). Bounded and screened for the two characters that could break out of the
    // custom-property declaration it ends up in; anything else is the project's business, not ours.
    const rawBrand = (url.searchParams.get('brand') || '').slice(0, 120).trim();
    const brand = rawBrand && !/[;{}<>]/.test(rawBrand) ? rawBrand : null;

    let body;
    try {
      body = await readBody(req);
    } catch (e) {
      return json(res, e.status ?? 400, { error: e.message });
    }
    if (!body.length) return json(res, 400, { error: 'empty body — expected the published fragment' });

    // A CHUNKED lagoon: the manifest is the record, and the chunks it names must already be here.
    const manifest = parseManifest(body);
    if (manifest) {
      const refs = Object.values(manifest.files);
      const missing = store.missingBlobs(refs);
      if (missing.length) return json(res, 422, { error: `manifest names ${missing.length} chunk(s) this host does not have — send them first`, missing });
      const out = store.publish(repo, slug, body, { title, sha, branch, brand, refs, pr });
      return json(res, 200, {
        ok: true,
        repo,
        slug,
        deduped: out.deduped,
        bytes: out.bytes,
        hash: out.hash,
        chunks: refs.length,
        live: !!live.endpointFor(repo, slug),
        urls: {
          ...(pr ? { pr: `/${repo}/${prRef(pr)}/${slug}` } : { latest: `/${repo}/latest/${slug}` }),
          immutable: `/${repo}/${out.sha}/${slug}`,
          ...(branch && !pr ? { branch: `/${repo}/${branch}/${slug}` } : {}),
        },
      });
    }
    if (String(req.headers['content-type'] ?? '').startsWith(MANIFEST_TYPE)) return json(res, 400, { error: 'not a lagoon manifest' });

    // The one content check worth REFUSING on: a fragment still pointing at /assets/ is a build whose
    // inlining did not happen, and it renders blank here exactly as it would under an artifact CSP.
    const text = body.toString('utf8');
    const dangling = text.match(/["'(]\/assets\/[^"')]+/);
    if (dangling) return json(res, 422, { error: `not self-contained — still references ${dangling[0].slice(1)}` });

    // Everything else absolute is a WARNING, not a refusal, and the distinction is load-bearing.
    // Twenty's lagoon references /images/placeholders/*.png — decorative art the bundler never
    // inlines because it is an <img src>, not a CSS asset. Those 404 against the host while the page
    // itself works, so rejecting the upload would block a real lagoon over missing placeholder art;
    // staying silent claimed "self-contained" about a page that is not. Say it, and publish it.
    //
    // Matched by FILE EXTENSION, not by "starts with a slash". The first cut flagged `/login`,
    // `/verify` and a bare `/-/g` regex literal — router strings and JS, none of them ever fetched.
    // A warning that fires on those is a warning nobody reads, and the one real hit (a .png) was
    // buried among nine false ones.
    const absolute = [...new Set((text.match(/["'(](\/[A-Za-z0-9_][^"')\s]*\.(?:png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|mp4|webm|json|css|js|mjs))/g) ?? []).map((m) => m.slice(1)))]
      .filter((u) => !u.startsWith('/assets/'))
      .slice(0, 10);

    const out = store.publish(repo, slug, body, { title, sha, branch, brand, pr });
    return json(res, 200, {
      ok: true,
      repo,
      slug,
      deduped: out.deduped,
      bytes: out.bytes,
      // WHAT WE ACTUALLY STORED, so the publisher can check it against what it sent without
      // downloading the page back. `deduped` says "these bytes were already here" and `bytes` says
      // how many — neither says WHICH, so a host that stored the wrong blob reports success in a
      // shape nothing can contradict. The content hash is the one field that can be wrong, and a
      // publisher holding the same bytes can tell.
      hash: out.hash,
      // A LIVE DEV SERVER SHADOWS `latest`, and the publisher cannot see that from here. The member
      // route proxies a registered dev server ahead of the store, on purpose — so a publish made
      // while `lagoon dev` is running hands back a `latest` URL that serves VITE, not the build just
      // published. It looks exactly like a publish that did not land. Say so; the immutable URL is
      // never shadowed and is the one to trust in that moment.
      live: !!live.endpointFor(repo, slug),
      ...(absolute.length ? { warnings: [`references ${absolute.length} absolute path(s) that will 404 when hosted: ${absolute.join(', ')}`] } : {}),
      urls: {
        ...(pr ? { pr: `/${repo}/${prRef(pr)}/${slug}` } : { latest: `/${repo}/latest/${slug}` }),
        immutable: `/${repo}/${out.sha}/${slug}`,
        ...(branch && !pr ? { branch: `/${repo}/${branch}/${slug}` } : {}),
      },
    });
  }

  /**
   * Record one rendered shot. Does NOT move the baseline — storing and accepting are separate acts,
   * which is the whole point: `--update` overwriting everything is why a stale baseline and a real
   * regression look identical today.
   */
  async function baseline(req, res, url) {
    const repo = normalizeRepo(url.searchParams.get('repo'));
    const island = normalizeSegment(url.searchParams.get('island'));
    // `<scenario>@<viewport>` — one extra character over a plain segment, and it keeps the shot's
    // identity readable in every listing and URL.
    const shot = url.searchParams.get('shot');
    if (!repo || !island) return json(res, 400, { error: 'repo and island are required' });
    if (!shot || !/^[A-Za-z0-9][A-Za-z0-9._@-]{0,128}$/.test(shot))
      return json(res, 400, { error: 'shot must look like <scenario>@<viewport>' });

    let body;
    try {
      body = await readBody(req, 8 * 1024 * 1024, 16 * 1024 * 1024);
    } catch (e) {
      return json(res, e.status ?? 400, { error: e.message });
    }
    // A PNG or nothing: this endpoint stores images, and a helpful error beats a stored HTML page.
    if (body.length < 8 || body.readUInt32BE(0) !== 0x89504e47)
      return json(res, 415, { error: 'body must be a PNG' });

    const out = store.putShot(repo, island, shot, body, {
      sha: normalizeSegment(url.searchParams.get('sha') || '') || null,
      branch: normalizeSegment(url.searchParams.get('branch') || '') || null,
    });
    return json(res, 200, { ok: true, repo, island, shot, ...out, url: `/shot/${out.hash}` });
  }

  /** Move the accepted pointer — the deliberate act that makes a later diff mean something. */
  async function acceptBaseline(req, res, url) {
    const repo = normalizeRepo(url.searchParams.get('repo'));
    const island = normalizeSegment(url.searchParams.get('island'));
    if (!repo) return json(res, 400, { error: 'repo is required' });
    const shots = store.listShots(repo, island);
    const wanted = url.searchParams.get('shot');
    const targets = shots.filter((s) => (!wanted || s.shot === wanted) && s.status !== 'match' && s.last);
    const accepted = [];
    for (const t of targets) {
      const r = store.acceptShot(repo, t.island, t.shot);
      if (r) accepted.push(`${t.island}/${t.shot}`);
    }
    return json(res, 200, { ok: true, repo, accepted, count: accepted.length });
  }

  /**
   * THE HMR SOCKET, forwarded to whichever dev server is live for this member.
   *
   * `proxyLive` speaks HTTP with `fetch`, which cannot carry a protocol upgrade — so a viewer on the
   * canonical URL got the dev server's HTML, complete with its HMR client, and that client then had
   * nowhere to connect. The page was LIVE (a refresh showed current code) and never HOT (an edit did
   * not push itself), which is the half of the promise people actually notice.
   *
   * Addressed under the page's own path (`/<repo>/latest/<slug>/__motu_hmr`), for the same reason the
   * reload stream is: one member, one prefix, and no second route to keep in step. The CLI points
   * Vite's client at it when it announces.
   *
   * A raw socket pipe, not a framework: an upgrade is the client's bytes and the server's bytes, and
   * anything in between is a chance to corrupt a frame.
   */
  const server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      // Never leak a stack to an unauthenticated reader; the operator has the console.
      console.error(`✗ ${req.method} ${req.url} — ${err.stack || err.message}`);
      if (!res.headersSent) json(res, 500, { error: 'internal error' });
      else res.end();
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const fail = () => {
      try {
        socket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      } catch {}
      socket.destroy();
    };
    try {
      const url = new URL(req.url ?? '/', 'http://placeholder');
      const segs = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      if (req.headers.upgrade === TETHER_PROTOCOL && (url.pathname === '/api/tether' || url.pathname === '/api/tether/dial')) return tetherSocket(url, req, socket, head);
      if (segs.at(-1) === '__motu_renderer' && segs.at(-3) === 'tethered')
        return viewerSocket(normalizeRepo(segs.slice(0, -3).join('/')), normalizeSegment(segs.at(-2)), req, socket);
      if (segs[segs.length - 1] !== '__motu_hmr' || segs.length < 4) return fail();
      const parts = segs.slice(0, -1);
      const slug = normalizeSegment(parts[parts.length - 1]);
      const ref = normalizeSegment(parts[parts.length - 2]);
      const repo = normalizeRepo(parts.slice(0, -2).join('/'));
      // `latest` only, exactly as the page route decides: an immutable URL is never live, and a
      // socket that ignored that would be a live channel hanging off a frozen address.
      // And only for a reader who may see the page: this channel says what is being edited.
      const target = ref === 'latest' && repo && readerOf(req).readable(repo) ? live.endpointFor(repo, slug) : null;
      if (!target) return fail();
      const dest = new URL(target);
      const upstream = netConnect(
        { host: dest.hostname, port: Number(dest.port || 80) },
        () => {
          // The dev server's own path, not ours: Vite matches on what it was configured with.
          const head1 = `GET ${url.pathname}${url.search} HTTP/1.1\r\n`;
          const headers = Object.entries(req.headers)
            // Nor what opened this repo to its reader: that is between them and this host.
            .filter(([k]) => !/^(host|cookie|authorization)$/i.test(k))
            .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}\r\n`)
            .join('');
          upstream.write(`${head1}host: ${dest.host}\r\n${headers}\r\n`);
          if (head?.length) upstream.write(head);
          socket.pipe(upstream);
          upstream.pipe(socket);
        },
      );
      upstream.on('error', fail);
      socket.on('error', () => upstream.destroy());
    } catch {
      fail();
    }
  });

  server.on('close', () => tethers.close());

  return { server, store, tethers };
}
