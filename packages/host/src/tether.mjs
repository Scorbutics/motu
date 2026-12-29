// TETHERED LAGOONS — a lagoon whose app runs on somebody's machine, reached through this host.
//
// A published lagoon is SEALED: it runs with nothing behind it, so its address can be handed to anyone and
// keeps meaning what it meant. A tethered one is the opposite on each count, so it is another address
// (`/<repo>/tethered/<slug>`) and never a choice inside the sealed page:
//
//   - only a PRIVATE repo has one, and opening it takes the repo's CONTROL secret, not only its read one:
//     what is on the other end is code running on a person's computer;
//   - it exists while that person keeps `motu lagoon tether` running, and for the time they said;
//   - one browser drives it at a time.
//
// THE MACHINE DIALS OUT, twice. It holds one connection to this host, on which the host only ever says
// "dial" — and for each viewer it opens another, which carries that viewer's socket and nothing else. So
// nothing listens on this box for it, no port is forwarded, and this process, which knows the policy, is
// on the path of every byte. The machine itself decides which of its ports is reached: the host has no
// say in it.
//
// A LAB'S PAGE (`motu lab open --tether`) is reached the same way, but no socket of the viewer's goes through:
// this host serves the page itself, and forwards its two requests, each written anew.
import { randomBytes } from 'node:crypto';
import { Agent, request } from 'node:http';

/** What the machine asks to upgrade to: not a WebSocket, so nothing in a browser can ask for it. */
export const TETHER_PROTOCOL = 'motu-tether';
export const MAX_MINUTES = 480;
const PING_MS = 20_000;
const DIAL_MS = 10_000;
/** How long a phone stays its last driver's after their last socket closed: a reload must find it again. */
const HOLD_MS = 15_000;
const MAX_HEAD = 16_384;
/** The two requests of a lab's page, and how much of an answer is passed on. */
export const LAB_ASKS = { view: 'GET', act: 'POST' };
const MAX_ANSWER = 8 * 1024 * 1024;

/** What of a viewer's request reaches the machine. Never a cookie, never an authorization. */
const FORWARDED = /^(connection|upgrade|origin|user-agent|sec-websocket-[a-z-]+)$/i;

export function refuseSocket(socket, status, message) {
  const text = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 502: 'Bad Gateway', 503: 'Service Unavailable' }[status] ?? 'Error';
  const body = JSON.stringify({ error: message });
  socket.end(`HTTP/1.1 ${status} ${text}\r\ncontent-type: application/json\r\ncontent-length: ${Buffer.byteLength(body)}\r\nconnection: close\r\n\r\n${body}`);
}
const accept = (socket) => socket.write(`HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: ${TETHER_PROTOCOL}\r\n\r\n`);

export function tetherRegistry({ pingMs = PING_MS, holdMs = HOLD_MS, dialMs = DIAL_MS } = {}) {
  const tethers = new Map(); // `${repo}/${slug}` -> tether
  const dials = new Map(); // id -> { tether, take(socket, head) }
  const keyOf = (repo, slug) => `${repo}/${slug}`;

  function end(t) {
    if (tethers.get(t.key) !== t) return;
    tethers.delete(t.key);
    clearInterval(t.pinging);
    clearTimeout(t.ending);
    t.agent?.destroy();
    for (const s of t.sockets) s.destroy();
    t.control.destroy();
  }

  /** May this browser drive it now? */
  const free = (t, who) => !t.driver || t.driver === who || (!t.driving && Date.now() - t.leftAt > holdMs);

  /** Ask the machine for one connection. `got(socket, head)`; `[late]` when it never comes. Returns how to give up. */
  function dial(t, got, late) {
    const id = randomBytes(16).toString('hex');
    const waiting = setTimeout(() => { dials.delete(id); late(); }, dialMs);
    const forget = () => { clearTimeout(waiting); dials.delete(id); };
    dials.set(id, { take(socket, head) { forget(); t.sockets.add(socket); socket.on('close', () => t.sockets.delete(socket)); got(socket, head); } });
    t.control.write(`${JSON.stringify({ dial: id })}\n`);
    return forget;
  }

  return {
    get: (repo, slug) => tethers.get(keyOf(repo, slug)) ?? null,
    list: () => [...tethers.values()].map((t) => ({ repo: t.key.slice(0, t.key.lastIndexOf('/')), slug: t.key.slice(t.key.lastIndexOf('/') + 1), machine: t.machine, until: t.until, lab: t.lab })),
    free,

    /** A machine offers itself. The caller has checked who it is and that the repo may have a tether. */
    open({ repo, slug, minutes, machine, lab = false, socket }) {
      const key = keyOf(repo, slug);
      if (tethers.has(key)) return refuseSocket(socket, 409, `${key} is tethered already, to ${tethers.get(key).machine}`);
      const t = { key, machine, lab, until: Date.now() + minutes * 60_000, control: socket, sockets: new Set(), driver: null, driving: 0, leftAt: 0, heardAt: Date.now() };
      if (lab) {
        // A few connections kept between requests: a page that reads every two seconds would dial each time.
        t.agent = new Agent({ keepAlive: true, maxSockets: 4 });
        t.agent.createConnection = (_o, done) => {
          dial(t, (s, head) => { s.on('error', () => s.destroy()); s.on('end', () => s.destroy()); if (head?.length) s.unshift(head); done(null, s); }, () => done(new Error('the machine did not connect')));
        };
      }
      tethers.set(key, t);
      t.ending = setTimeout(() => end(t), minutes * 60_000);
      t.pinging = setInterval(() => {
        // A laptop that went to sleep closes nothing: silence is how it says so.
        if (Date.now() - t.heardAt > pingMs * 3) return end(t);
        socket.write('{"ping":1}\n');
      }, pingMs);
      t.pinging.unref?.();
      t.ending.unref?.();
      socket.on('data', () => { t.heardAt = Date.now(); });
      socket.on('error', () => end(t));
      socket.on('close', () => end(t));
      // An HTTP server's sockets stay half open: without this, a machine that left is still here.
      socket.on('end', () => end(t));
      accept(socket);
    },

    /** The machine's connection for one viewer. The id is the host's own, said once, on the control line. */
    dialled({ id, socket, head }) {
      const d = dials.get(id);
      if (!d) return refuseSocket(socket, 404, 'nobody is waiting for this connection');
      dials.delete(id);
      accept(socket);
      d.take(socket, head);
    },

    /** One viewer's socket, joined to the machine. The caller has checked who it is. */
    join(t, who, req, viewer) {
      if (!free(t, who)) return refuseSocket(viewer, 409, 'somebody else is driving this lagoon');
      t.driver = who;
      t.driving++;
      t.sockets.add(viewer);
      let machine = null;
      let left = false;
      const leave = () => {
        if (left) return;
        left = true;
        giveUp();
        t.driving--;
        t.leftAt = Date.now();
        t.sockets.delete(viewer);
        viewer.destroy();
        machine?.destroy();
      };
      const giveUp = dial(t, (socket, first) => {
        machine = socket;
        socket.on('error', leave);
        socket.on('close', leave);
        socket.on('end', leave);
        const headers = Object.entries(req.headers).filter(([k]) => FORWARDED.test(k)).map(([k, v]) => `${k}: ${v}\r\n`).join('');
        socket.write(`GET /__motu_renderer${new URL(req.url, 'http://x').search} HTTP/1.1\r\nhost: 127.0.0.1\r\n${headers}\r\n`);
        // NOTHING OF THE VIEWER'S PASSES BEFORE THE MACHINE HAS SAID "SWITCHED". Joined any sooner, a
        // refused upgrade would leave an ordinary HTTP connection to the machine's own loopback, where
        // some answers are kept for that computer only, and the viewer could write requests on it.
        let answer = Buffer.alloc(0);
        const onAnswer = (chunk) => {
          answer = Buffer.concat([answer, chunk]);
          const ends = answer.indexOf('\r\n\r\n');
          if (ends < 0 && answer.length < MAX_HEAD) return;
          socket.off('data', onAnswer);
          if (ends < 0 || !/^HTTP\/1\.1 101 /.test(answer.toString('latin1', 0, 16))) {
            refuseSocket(viewer, 502, 'the renderer refused the connection');
            return leave();
          }
          viewer.write(answer);
          socket.pipe(viewer);
          viewer.pipe(socket);
        };
        socket.on('data', onAnswer);
        if (first?.length) onAnswer(first);
      }, () => { refuseSocket(viewer, 502, 'the machine did not connect'); leave(); });
      viewer.on('error', leave);
      viewer.on('close', leave);
      viewer.on('end', leave);
    },

    /** One request of a lab's page. The caller has checked who asks, and that `what` is one of LAB_ASKS. */
    ask(t, who, what, body) {
      t.driver = who;
      t.driving++;
      return new Promise((resolve, reject) => {
        const req = request({ agent: t.agent, host: '127.0.0.1', method: LAB_ASKS[what], path: `/${what}`, headers: body ? { 'content-length': body.length } : {} }, (res) => {
          const parts = [];
          let size = 0;
          res.on('data', (d) => { size += d.length; if (size > MAX_ANSWER) req.destroy(new Error('the answer is too long')); else parts.push(d); });
          res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(parts) }));
          res.on('error', reject);
        });
        req.on('error', reject);
        req.end(body);
      }).finally(() => { t.driving--; t.leftAt = Date.now(); });
    },

    close() { for (const t of [...tethers.values()]) end(t); },
  };
}
