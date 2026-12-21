// `motu lab probe` — the CHANNELS of a running product, found mechanically: what motu could reach in
// through (stdin, files it reads, a port it listens on, input) and what it could witness through
// (stdout, files it writes, the GPU, audio), and what is both (a connection, a database).
//
// One source, on purpose: the system calls the process makes, as `strace -f -ttt -yy` prints them.
// It is the same for every language and framework, which is the point — a probe that knew Ruby or the
// JVM would be the start of one probe per runtime. Its limit is the process boundary: inside a VM it
// sees what crossed (the file, the port), never which class did it. Finding LEVERS (a warp, a
// minigame's start) is a decision and stays out of here; this only says where one could be attached.
//
// Pure: `createProbe()` takes strace lines one at a time (traces run to millions of lines, so nothing
// is kept per line) and `report()` classifies what was seen.

/** The system calls the probe asks strace for. Paths are printed in full whatever `-s` says. */
export const PROBE_SYSCALLS = [
  'execve', 'chdir', 'open', 'openat', 'creat', 'read', 'write', 'readv', 'writev', 'pread64', 'pwrite64',
  'recvfrom', 'sendto', 'recvmsg', 'sendmsg', 'connect', 'bind', 'listen', 'accept', 'accept4',
  'unlink', 'unlinkat', 'rename', 'renameat', 'renameat2', 'mkdir', 'mkdirat', 'inotify_add_watch',
  // Which process did what: a new process (not a thread) and its end, so helpers can be told apart.
  'clone', 'clone3', 'fork', 'vfork', 'exit_group',
];

export function straceArgs(outFile) {
  return ['-f', '-ttt', '-yy', '-qq', '-s', '0', '-e', 'signal=none', '-e', `trace=${PROBE_SYSCALLS.join(',')}`, '-o', outFile];
}

const SYSTEM = [/^\/usr\//, /^\/lib(32|64)?\//, /^\/etc\//, /^\/proc\//, /^\/sys\//, /^\/snap\//, /^\/nix\//, /^\/var\/(cache|lib)\//, /^\/run\/(?!user\/\d+\/)/, /^\/opt\//];
const LIB = /\.so(\.\d+)*$/;
const DEVICES = [
  [/^\/dev\/dri\//, 'gpu'], [/^\/dev\/nvidia/, 'gpu'], [/^\/dev\/kgsl|^\/dev\/mali/, 'gpu'],
  [/^\/dev\/snd\//, 'audio'], [/^\/dev\/input\//, 'input'], [/^\/dev\/(video|media)\d/, 'camera'],
  [/^\/dev\/(tty|pts\/|console)/, 'terminal'], [/^\/dev\/(hidraw|bus\/usb\/)/, 'usb/hid'],
];
// What a library's name says about the stack drawing or sounding. Names, not languages: a game in any
// language that draws with OpenGL loads libGL.
const STACKS = [
  [/^lib(GL|GLX|OpenGL|GLdispatch)(\b|_)/, 'OpenGL'], [/^libEGL\b/, 'EGL'], [/^libGLES/, 'OpenGL ES'], [/^libvulkan\b/, 'Vulkan'],
  [/_dri\.so|^libgallium|^libGLX_mesa|^libEGL_mesa/, 'Mesa'], [/^libnvidia-(gl|eglcore)/, 'NVIDIA GL'],
  [/^libX11\b|^libxcb\.so/, 'X11'], [/^libwayland-client/, 'Wayland'],
  [/^libSDL2?\b|^libSDL3/, 'SDL'], [/^libglfw/, 'GLFW'], [/^libraylib/, 'raylib'], [/^libsfml-graphics/, 'SFML'],
  [/^libasound\b/, 'ALSA'], [/^libpulse\b/, 'PulseAudio'], [/^libpipewire/, 'PipeWire'], [/^libopenal/, 'OpenAL'],
  [/^libsqlite3\b/, 'SQLite'], [/^libpq\b/, 'PostgreSQL client'], [/^libmysqlclient|^libmariadb/, 'MySQL client'],
  [/^libssl\b/, 'TLS'], [/^libcurl\b/, 'libcurl'],
];
const DB_PORTS = { 5432: 'PostgreSQL', 3306: 'MySQL', 6379: 'Redis', 27017: 'MongoDB', 9042: 'Cassandra', 1433: 'SQL Server', 11211: 'memcached', 9200: 'Elasticsearch' };
const SQLITE = /\.(db|sqlite3?|db3)(-journal|-wal|-shm)?$/;

const LINE = /^(\d+)\s+(\d+\.\d+)\s+(.*)$/;
// The port file a lab writes in TCP mode (MOTU_LAB_PORT_FILE): motu's, and it names the product's process.
const LAB_FILE = /\/motu-lab-[^/]+\/port(\.partial)?$/;

/**
 * @param {{ cwd?: string, home?: string, labPort?: number|null, labStdio?: boolean, ignore?: RegExp[] }} opts
 *   cwd: where the product was started (its "project" files); labPort/labStdio: motu's own channel, named
 *   as such rather than reported as the product's.
 */
export function createProbe({ cwd = '/', home = '', labPort = null, labStdio = false, ignore = [] } = {}) {
  // Where the product STARTED is its project, whatever it chdirs into later (a Gradle test JVM runs in
  // `app/`): paths are classified against it, and the report names both when they differ.
  const startedIn = cwd.replace(/\/$/, '') || '/';
  const pending = new Map(); // pid -> head of an <unfinished ...> call
  const files = new Map(); // path -> { read, written, listed, removed, created, watched, absent, bytesIn, bytesOut, steps:Set }
  const endpoints = new Map(); // key -> { kind, endpoint, listen, connect, accept, refused, bytesIn, bytesOut, steps:Set }
  const devices = new Map(); // path -> { kind, steps:Set }
  const stacks = new Map(); // stack -> Set(lib)
  const launched = [];
  const stdio = { stdin: { reads: 0, bytes: 0, from: null }, stdout: { writes: 0, bytes: 0, to: null }, stderr: { writes: 0, bytes: 0, to: null } };
  let lines = 0;
  let first = null;
  let last = null;
  let lastLaunch = null; // when the product last started a process: still starting, if near the end
  let steps = [];
  let systemOpens = 0;
  // PROCESSES, not threads: strace -f prints a thread's calls under its own id, so an id is mapped to
  // the process it belongs to — a clone without CLONE_THREAD starts one, an id never seen cloned is the
  // first process's (a thread, or something running before the trace). What each record was touched by
  // lets the report fold a HELPER's activity (a compiler run per file, a build tool around the product)
  // into one line per executable instead of the grid, with nothing said about any language or tool.
  const procs = []; // { id, exe, parent, exited, lab }
  const owner = new Map(); // thread id -> process
  let cur = null; // the process of the call being read
  const newProc = (exe, parent) => { const p = { id: procs.length, exe, parent, exited: false, lab: false }; procs.push(p); return p; };
  const procOf = (tid) => {
    let p = owner.get(tid);
    if (!p) owner.set(tid, (p = procs[0] ?? newProc(null, null)));
    return p;
  };
  const touchBy = (rec) => { if (cur) rec.procs.add(cur.id); };

  const stepOf = (ts) => {
    for (let i = steps.length - 1; i >= 0; i--) if (ts >= steps[i].from) return ts <= steps[i].to ? i : null;
    return null;
  };
  const touchStep = (rec, ts) => { const s = stepOf(ts); if (s !== null) rec.steps.add(s); };
  const fileRec = (path) => {
    let f = files.get(path);
    if (!f) files.set(path, (f = { read: 0, written: 0, listed: 0, removed: 0, created: 0, watched: 0, absent: 0, bytesIn: 0, bytesOut: 0, steps: new Set(), procs: new Set() }));
    touchBy(f);
    return f;
  };
  const isSystem = (p) => SYSTEM.some((r) => r.test(p)) || LIB.test(p) || ignore.some((r) => r.test(p));
  const resolvePath = (dirDecor, p) => (p.startsWith('/') ? p : `${(dirDecor || cwd).replace(/\/$/, '')}/${p}`).replace(/\/\.\//g, '/');

  function noteLibrary(path) {
    const base = path.slice(path.lastIndexOf('/') + 1);
    for (const [re, name] of STACKS) if (re.test(base)) { if (!stacks.has(name)) stacks.set(name, new Set()); stacks.get(name).add(base); }
  }

  function noteDevice(path, ts) {
    for (const [re, kind] of DEVICES) {
      if (re.test(path)) {
        let d = devices.get(path);
        if (!d) devices.set(path, (d = { kind, steps: new Set() }));
        touchStep(d, ts);
        return true;
      }
    }
    return path.startsWith('/dev/');
  }

  function endpointRec(key, kind, endpoint) {
    let e = endpoints.get(key);
    if (!e) endpoints.set(key, (e = { kind, endpoint, listen: 0, connect: 0, pending: 0, accept: 0, refused: 0, bytesIn: 0, bytesOut: 0, steps: new Set(), procs: new Set() }));
    touchBy(e);
    return e;
  }

  // `3</abs/path>`, `5<TCP:[127.0.0.1:1->127.0.0.1:2]>`, `0</dev/null<char 1:3>>`: the fd and its decoration.
  function fdDecor(s) {
    const m = /^(-?\d+)</.exec(s);
    if (!m) return null;
    let depth = 0;
    for (let i = m[1].length; i < s.length; i++) {
      if (s[i] === '<') depth++;
      else if (s[i] === '>' && s[i - 1] !== '-' && --depth === 0) return { fd: Number(m[1]), decor: s.slice(m[1].length + 1, i) };
    }
    return null;
  }

  // A socket's decoration, reduced to one endpoint key (the far side, or the bound address).
  function socketOf(decor) {
    const inet = /^(TCP|UDP|TCPv6|UDPv6):\[(.*)\]$/.exec(decor);
    if (inet) {
      const [local, remote] = inet[2].split('->');
      return remote ? { kind: inet[1].replace('v6', ''), endpoint: remote, local } : { kind: inet[1].replace('v6', ''), endpoint: local, local, bound: true };
    }
    const unix = /^UNIX(?:-STREAM|-DGRAM|-SEQPACKET)?:\[(.*)\]$/.exec(decor);
    if (unix) {
      const path = /"([^"]*)"/.exec(unix[1]);
      return { kind: 'unix', endpoint: path ? path[1] : null };
    }
    return null;
  }

  function onIO(dir, fdArg, bytes, ts) {
    const d = fdDecor(fdArg);
    if (!d) return;
    // Reading stdin is a reach-in even when nothing came (it was /dev/null): the product listens there.
    if (d.fd === 0 && dir === 'in') { stdio.stdin.reads++; stdio.stdin.bytes += bytes; stdio.stdin.from ??= d.decor; return; }
    if (bytes <= 0) return;
    if (d.fd === 1 && dir === 'out') { stdio.stdout.writes++; stdio.stdout.bytes += bytes; stdio.stdout.to ??= d.decor; return; }
    if (d.fd === 2 && dir === 'out') { stdio.stderr.writes++; stdio.stderr.bytes += bytes; stdio.stderr.to ??= d.decor; return; }
    if (d.decor.startsWith('/')) {
      const path = d.decor.replace(/<.*$/, '');
      if (path.startsWith('/dev/')) { noteDevice(path, ts); return; }
      if (isSystem(path)) return;
      const f = fileRec(path);
      if (dir === 'in') f.bytesIn += bytes; else f.bytesOut += bytes;
      touchStep(f, ts);
      return;
    }
    const sock = socketOf(d.decor);
    if (!sock || !sock.endpoint) return;
    if (labPort != null && sock.local?.endsWith(`:${labPort}`)) return; // motu's own connection, accepted by the product
    const e = endpointRec(`${sock.kind} ${sock.endpoint}`, sock.kind, sock.endpoint);
    if (dir === 'in') e.bytesIn += bytes; else e.bytesOut += bytes;
    touchStep(e, ts);
  }

  function sockaddr(args) {
    const fam = /sa_family=(AF_\w+)/.exec(args)?.[1];
    if (fam === 'AF_UNIX') {
      const p = /sun_path=(@?)"([^"]*)"/.exec(args);
      return p ? { kind: 'unix', endpoint: `${p[1]}${p[2]}` } : null;
    }
    if (fam === 'AF_INET' || fam === 'AF_INET6') {
      const port = /sin6?_port=htons\((\d+)\)/.exec(args)?.[1];
      const addr = /inet_addr\("([^"]+)"\)/.exec(args)?.[1] ?? /inet_pton\(AF_INET6, "([^"]+)"/.exec(args)?.[1];
      if (port == null || addr == null) return null;
      return { kind: /SOCK_DGRAM|UDP/.test(args) ? 'UDP' : 'TCP', endpoint: fam === 'AF_INET6' ? `[${addr}]:${port}` : `${addr}:${port}`, port: Number(port) };
    }
    return null;
  }

  function onCall(name, args, ret, err, ts) {
    const ok = !err;
    switch (name) {
      case 'execve': {
        const p = /^"([^"]*)"/.exec(args)?.[1];
        if (ok && p) { launched.push(p); lastLaunch = ts; cur.exe = p; }
        return;
      }
      case 'clone': case 'clone3': case 'fork': case 'vfork': {
        const child = Number(ret);
        if (!ok || !(child > 0)) return;
        owner.set(String(child), /CLONE_THREAD/.test(args) ? cur : newProc(cur.exe, cur.id));
        return;
      }
      case 'exit_group':
        cur.exited = true;
        return;
      case 'chdir': {
        const p = /^"([^"]*)"/.exec(args)?.[1];
        if (ok && p) cwd = p.startsWith('/') ? p : `${cwd.replace(/\/$/, '')}/${p}`;
        return;
      }
      case 'open': case 'openat': case 'creat': {
        const dirDecor = name === 'openat' ? fdDecor(args)?.decor : null;
        const rawPath = /"([^"]*)"/.exec(args)?.[1];
        if (rawPath == null) return;
        const path = (ok && fdDecor(ret)?.decor?.startsWith('/')) ? fdDecor(ret).decor.replace(/<.*$/, '') : resolvePath(dirDecor?.startsWith('/') ? dirDecor : null, rawPath);
        if (ok && LAB_FILE.test(path)) cur.lab = true; // the product's lab, telling motu its port
        if (LIB.test(path)) { if (ok) noteLibrary(path); return; }
        if (path.startsWith('/dev/')) { if (ok) noteDevice(path, ts); return; }
        if (isSystem(path)) { systemOpens++; return; }
        const flags = name === 'creat' ? 'O_CREAT|O_WRONLY' : (args.match(/\b(O_[A-Z_|]+)/)?.[1] ?? 'O_RDONLY');
        const f = fileRec(path);
        if (!ok) { if (err === 'ENOENT') f.absent++; return; }
        if (/O_DIRECTORY/.test(flags)) f.listed++;
        // O_CREAT alone is "create IF missing": the trace proves a creation only with O_EXCL, or when
        // the same path was missing earlier in the run. An old file opened for writing is not new.
        else if (/O_WRONLY|O_RDWR|O_CREAT|O_TRUNC|O_APPEND/.test(flags)) { f.written++; if (/O_CREAT/.test(flags) && (/O_EXCL/.test(flags) || f.absent)) f.created++; }
        else f.read++;
        touchStep(f, ts);
        return;
      }
      case 'unlink': case 'unlinkat': case 'rename': case 'renameat': case 'renameat2': case 'mkdir': case 'mkdirat': {
        if (!ok) return;
        const dirDecor = /at2?$/.test(name) ? fdDecor(args)?.decor : null;
        const paths = [...args.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
        const target = name.startsWith('rename') ? paths[paths.length - 1] : paths[0];
        if (target == null) return;
        const path = resolvePath(dirDecor?.startsWith('/') ? dirDecor : null, target);
        if (isSystem(path)) return;
        const f = fileRec(path);
        if (name.startsWith('unlink')) f.removed++; else f.written++;
        if (name.startsWith('mkdir')) f.created++;
        touchStep(f, ts);
        return;
      }
      case 'inotify_add_watch': {
        const p = /"([^"]*)"/.exec(args)?.[1];
        if (!ok || p == null) return;
        const path = resolvePath(null, p);
        if (isSystem(path)) return;
        const f = fileRec(path);
        f.watched++;
        touchStep(f, ts);
        return;
      }
      case 'connect': case 'bind': {
        const a = sockaddr(args);
        if (!a || (name === 'bind' && /:0$/.test(a.endpoint))) return; // port 0: the real one shows at listen
        const e = endpointRec(`${a.kind} ${a.endpoint}`, a.kind, a.endpoint);
        if (name === 'bind') { if (ok && !/:0$/.test(a.endpoint)) e.listen++; else if (ok) endpoints.delete(`${a.kind} ${a.endpoint}`); }
        else if (ok) e.connect++;
        else if (err === 'EINPROGRESS') { e.connect++; e.pending++; }
        else e.refused++;
        touchStep(e, ts);
        return;
      }
      case 'listen': {
        const d = fdDecor(args);
        const s = d && socketOf(d.decor);
        if (!ok || !s?.endpoint) return;
        if (labPort != null && s.endpoint.endsWith(`:${labPort}`)) cur.lab = true;
        endpointRec(`${s.kind} ${s.endpoint}`, s.kind, s.endpoint).listen++;
        return;
      }
      case 'accept': case 'accept4': {
        const d = fdDecor(args);
        const s = d && socketOf(d.decor);
        if (ok && labPort != null && s?.endpoint?.endsWith(`:${labPort}`)) cur.lab = true;
        if (!ok || !s?.endpoint || (labPort != null && s.endpoint.endsWith(`:${labPort}`))) return;
        const e = endpointRec(`${s.kind} ${s.endpoint}`, s.kind, s.endpoint);
        e.accept++;
        touchStep(e, ts);
        return;
      }
      case 'read': case 'readv': case 'pread64': case 'recvfrom': case 'recvmsg':
        if (ok) onIO('in', args, Number(ret), ts);
        return;
      case 'write': case 'writev': case 'pwrite64': case 'sendto': case 'sendmsg':
        if (ok) onIO('out', args, Number(ret), ts);
        return;
      default:
    }
  }

  function line(raw) {
    const m = LINE.exec(raw);
    if (!m) return;
    lines++;
    const [, pid, tsRaw, bodyRaw] = m;
    const ts = Number(tsRaw);
    cur = procOf(pid);
    first ??= ts;
    last = ts;
    let body = bodyRaw;
    const unfinished = body.endsWith('<unfinished ...>');
    if (unfinished) { pending.set(pid, body.slice(0, -'<unfinished ...>'.length).trimEnd()); return; }
    const resumed = /^<\.\.\. (\w+) resumed>\s?(.*)$/.exec(body);
    if (resumed) {
      const head = pending.get(pid);
      pending.delete(pid);
      if (!head) return;
      body = `${head}${head.endsWith(', ') || head.endsWith('(') ? '' : ' '}${resumed[2]}`.replace(/,\s+,/g, ', ');
    }
    const call = /^(\w+)\((.*)\)\s+=\s+(\S+)(?:\s+(E[A-Z0-9]+))?/.exec(body);
    if (!call) return;
    const [, name, args, ret, err] = call;
    onCall(name, args, ret, ret === '-1' ? (err ?? 'EUNKNOWN') : null, ts);
  }

  /** Steps motu drove, by wall clock (seconds, as strace's -ttt prints them). */
  function setSteps(list) { steps = list.map((s) => ({ label: s.label, from: s.from, to: s.to })); }

  // The install folder of each executable launched — the runtime the product runs on (an interpreter,
  // a VM, an engine), whatever its language. What is read from there is the runtime's, not the product's.
  function runtimeRoots() {
    const roots = new Set();
    for (const exe of launched) {
      if (/^\/(usr|bin|sbin)\//.test(exe)) continue;
      const dir = exe.slice(0, exe.lastIndexOf('/'));
      roots.add(dir.endsWith('/bin') ? dir.slice(0, -4) : dir);
    }
    return [...roots].filter((r) => r && r !== startedIn && !startedIn.startsWith(`${r}/`));
  }

  /**
   * The processes whose activity is folded. With a lab, the product is the process that serves it (it
   * wrote the lab's port file, or listens on the lab port; over stdio, the first) and what it started:
   * every other process is AROUND it (the build that launched it, a compiler daemon). With no lab, the
   * helpers are the processes that started and ended inside the window (a compiler run per file).
   */
  function foldedProcesses() {
    if (labStdio && procs[0]) procs[0].lab = true;
    const lab = procs.filter((p) => p.lab);
    if (lab.length) {
      const product = new Set(lab.map((p) => p.id));
      for (const p of procs) if (p.parent != null && product.has(p.parent)) product.add(p.id); // in creation order
      return { basis: 'lab', set: new Set(procs.filter((p) => !product.has(p.id)).map((p) => p.id)) };
    }
    return { basis: 'exited', set: new Set(procs.filter((p) => p.id !== 0 && p.exited).map((p) => p.id)) };
  }

  function report() {
    const runtimes = runtimeRoots();
    const folded = foldedProcesses();
    const isFolded = (rec) => rec.procs.size > 0 && [...rec.procs].every((id) => folded.set.has(id));
    const exeName = (exe) => (exe ? exe.slice(exe.lastIndexOf('/') + 1) : '(unknown)');
    const around = new Map(); // executable name -> what its folded processes did
    const aroundOf = (rec) => {
      const names = [...new Set([...rec.procs].map((id) => exeName(procs[id].exe)))].sort().join('+');
      let a = around.get(names);
      if (!a) around.set(names, (a = { exe: names, processes: 0, exited: 0, written: 0, writtenIn: new Map(), read: 0, removed: 0, connections: 0 }));
      return a;
    };
    const inRuntime = (p) => runtimes.find((r) => p.startsWith(`${r}/`));
    const runtimeReads = new Map();
    const isLab = (e) => (labPort != null && (e.endpoint?.endsWith(`:${labPort}`))) || false;
    const where = (p) => (p.startsWith(`${startedIn}/`) ? 'project' : home && p.startsWith(`${home}/`) ? 'home' : /^\/(tmp|var\/tmp|dev\/shm)\//.test(p) ? 'temp' : 'elsewhere');
    const rel = (p) => (where(p) === 'project' ? p.slice(startedIn.length + 1) : home && p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p);
    const labFile = (p) => LAB_FILE.test(p);

    const out = {
      lines, seconds: first != null ? Number((last - first).toFixed(1)) : 0,
      // Still launching processes in the last fifth of the window: cut off while starting (a build, a JIT).
      ...(first != null && lastLaunch != null && last - first > 0 && (last - lastLaunch) < (last - first) / 5 ? { stillStarting: Number((lastLaunch - first).toFixed(1)) } : {}),
      cwd: startedIn, ...(cwd.replace(/\/$/, '') !== startedIn ? { ranIn: cwd.replace(/\/$/, '') } : {}),
      launched: [...new Set(launched)],
      reachIn: { stdin: null, filesRead: [], listed: [], watched: [], listening: [], input: [] },
      witness: { stdout: null, stderr: null, filesWritten: [], removed: [], gpu: [], audio: [], camera: [], terminal: [] },
      both: { connections: [], databases: [] },
      stacks: Object.fromEntries([...stacks].map(([k, v]) => [k, [...v].sort()])),
      absent: [],
      caches: new Set(),
      lab: { port: labPort, stdio: labStdio },
      systemOpens,
      steps: steps.map((s) => ({ label: s.label, read: [], written: [], removed: [], connections: [] })),
    };

    if (stdio.stdin.reads) out.reachIn.stdin = labStdio ? { ...stdio.stdin, lab: true } : stdio.stdin;
    if (stdio.stdout.writes) out.witness.stdout = labStdio ? { ...stdio.stdout, lab: true } : stdio.stdout;
    if (stdio.stderr.writes) out.witness.stderr = stdio.stderr;

    // Reads grouped by directory (a game opens thousands of assets); writes listed one by one (rare,
    // and the ones a lab can clobber).
    const readDirs = new Map();
    for (const [path, f] of files) {
      if (labFile(path)) continue;
      const shown = rel(path);
      const rt = inRuntime(path);
      if (rt && !f.written && !f.created && !f.removed) {
        const r = runtimeReads.get(rt) ?? { root: rel(rt), files: 0, opens: 0, listed: 0 };
        r.files += f.read ? 1 : 0; r.opens += f.read; r.listed += f.listed;
        runtimeReads.set(rt, r);
        continue;
      }
      if (isFolded(f)) {
        const a = aroundOf(f);
        if (f.written || f.created) {
          a.written++;
          const parts = shown.split('/');
          const dir = parts.length > 1 ? parts.slice(0, Math.min(where(path) === 'project' ? 2 : 3, parts.length - 1)).join('/') || '/' : '.';
          a.writtenIn.set(dir, (a.writtenIn.get(dir) ?? 0) + 1);
        } else if (f.removed) a.removed++;
        else if (f.read) a.read++;
        continue;
      }
      const sqlite = SQLITE.test(path) && (f.read || f.written);
      if (sqlite) out.both.databases.push({ kind: 'SQLite', endpoint: shown, read: f.read, written: f.written });
      if ((f.written || f.created) && home && path.startsWith(`${home}/.cache/`) && !f.steps.size) { out.caches.add(path.slice(home.length + 8).split('/')[0]); continue; }
      if (f.written || f.created) out.witness.filesWritten.push({ path: shown, where: where(path), opens: f.written, created: f.created > 0, bytes: f.bytesOut });
      if (f.removed) out.witness.removed.push({ path: shown, where: where(path), count: f.removed });
      if (f.listed) out.reachIn.listed.push({ path: shown, where: where(path), count: f.listed });
      if (f.watched) out.reachIn.watched.push({ path: shown, where: where(path) });
      if (f.read && home && path.startsWith(`${home}/.cache/`)) { out.caches.add(path.slice(home.length + 8).split('/')[0]); continue; }
      if (f.read) {
        // Grouped by the first levels of the path, not the exact folder: a game reads thousands of
        // files in hundreds of folders, and the channel is "it reads its scripts", not each one.
        const parts = shown.split('/');
        const depth = where(path) === 'project' ? 2 : 3;
        const dir = parts.length > 1 ? parts.slice(0, Math.min(depth, parts.length - 1)).join('/') || '/' : '.';
        const key = `${where(path)}\0${dir}`;
        const d = readDirs.get(key) ?? { dir, where: where(path), files: 0, opens: 0, bytes: 0, sample: [] };
        d.files++; d.opens += f.read; d.bytes += f.bytesIn;
        if (d.sample.length < 3) d.sample.push(dir === '.' ? shown : shown.slice(dir.length + 1) || shown);
        readDirs.set(key, d);
      }
      if (f.absent && !f.read && !f.written && where(path) === 'project') out.absent.push(shown);
      for (const s of f.steps) {
        const st = out.steps[s];
        if (f.written || f.created) st.written.push(shown);
        else if (f.removed) st.removed.push(shown);
        else if (f.read) st.read.push(shown);
      }
    }
    out.reachIn.filesRead = [...readDirs.values()].sort((a, b) => b.opens - a.opens);
    out.runtime = [...runtimeReads.values()];
    out.caches = [...out.caches].sort();
    out.witness.filesWritten.sort((a, b) => a.path.localeCompare(b.path));

    for (const [path, d] of devices) {
      const bucket = d.kind === 'input' ? out.reachIn.input : d.kind === 'gpu' ? out.witness.gpu : d.kind === 'audio' ? out.witness.audio : d.kind === 'camera' ? out.witness.camera : d.kind === 'terminal' ? out.witness.terminal : null;
      bucket?.push(path);
    }

    for (const e of endpoints.values()) {
      if (isLab(e)) continue;
      if (isFolded(e)) { aroundOf(e).connections++; continue; }
      const display = e.kind === 'unix' && /\/(\.X11-unix\/X\d+|wayland-\d+)$/.test(e.endpoint ?? '');
      const audio = e.kind === 'unix' && /\/(pulse\/native|pipewire-\d+)$/.test(e.endpoint ?? '');
      const port = Number(/:(\d+)$/.exec(e.endpoint ?? '')?.[1]);
      const db = DB_PORTS[port];
      const row = { kind: e.kind, endpoint: e.endpoint, ...(display ? { role: 'display' } : audio ? { role: 'audio' } : db ? { role: db } : {}), connects: e.connect, unknown: e.pending > 0 && e.pending === e.connect, refused: e.refused, accepts: e.accept, bytesIn: e.bytesIn, bytesOut: e.bytesOut };
      // A port it listens on is a reach-in, even when the product itself is also a client of it.
      if (e.listen) out.reachIn.listening.push({ ...row, self: e.connect > 0 });
      else if (audio) out.witness.audio.push(e.endpoint);
      else out.both.connections.push(row);
      for (const s of e.steps) out.steps[s].connections.push(`${e.kind} ${e.endpoint}`);
    }
    for (const st of out.steps) for (const k of ['read', 'written', 'removed', 'connections']) st[k] = [...new Set(st[k])].sort();
    // Each folded executable once, with how many of its processes ran and ended; its rows above, left out.
    for (const id of folded.set) {
      const p = procs[id];
      const name = exeName(p.exe);
      const a = [...around.values()].find((x) => x.exe === name) ?? (around.set(name, { exe: name, processes: 0, exited: 0, written: 0, writtenIn: new Map(), read: 0, removed: 0, connections: 0 }), around.get(name));
      a.processes++;
      if (p.exited) a.exited++;
    }
    out.processes = procs.length;
    out.around = [...around.values()]
      .filter((a) => a.processes || a.written || a.read || a.removed || a.connections)
      .map((a) => ({ ...a, writtenIn: [...a.writtenIn].sort((x, y) => y[1] - x[1]).map(([dir]) => dir) }))
      .sort((x, y) => (y.written + y.read) - (x.written + x.read));
    out.aroundBasis = folded.basis;
    return out;
  }

  return { line, setSteps, report };
}

/** The report, for a person: the reach-in / witness grid, then what each step touched. */
export function formatProbe(r, { color = {} } = {}) {
  const bold = color.bold ?? ((x) => x);
  const dim = color.dim ?? ((x) => x);
  const yellow = color.yellow ?? ((x) => x);
  const L = [];
  const kb = (n) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} kB` : `${n} B`);
  const none = (label) => L.push(`  ${label}  ${dim('none seen')}`);
  const where = (w) => dim(`(${w})`);

  L.push(dim(`${r.lines} system calls over ${r.seconds}s, started in ${r.cwd}${r.ranIn ? `, then working in ${r.ranIn}` : ''}`));
  if (r.launched.length) L.push(`${bold('launched')}  ${r.launched.join(' → ')}`);
  if (r.stillStarting != null) L.push(`${bold('still starting')}  it launched a process ${r.stillStarting}s in, near the end of the window — what follows may stop before the product was ready; give it longer (--for ${Math.max(60, Math.ceil(r.seconds * 3))})`);
  const quiet = (r.around ?? []).filter((a) => !a.written && !a.read && !a.removed && !a.connections);
  for (const a of (r.around ?? []).filter((x) => !quiet.includes(x))) {
    const what = [a.written && `wrote ${a.written} file(s)${a.writtenIn.length ? ` in ${a.writtenIn.slice(0, 3).map((d) => `${d}/`).join(', ')}${a.writtenIn.length > 3 ? ', …' : ''}` : ''}`, a.read && `read ${a.read}`, a.removed && `removed ${a.removed}`, a.connections && `${a.connections} connection(s)`].filter(Boolean).join(', ');
    const count = a.processes ? ` ×${a.processes}${a.exited === a.processes ? ' (exited)' : a.exited ? ` (${a.exited} exited)` : ''}` : '';
    L.push(`${bold((r.aroundBasis === 'lab' ? 'around' : 'helpers').padEnd(10))}${a.exe}${count} ${dim(`— ${what || 'nothing outside the process'}; ${r.aroundBasis === 'lab' ? 'not the process serving the lab' : 'started and ended in the window'}, left out below`)}`);
  }
  if (quiet.length) L.push(`${bold(''.padEnd(10))}${dim(`${quiet.map((a) => `${a.exe} ×${a.processes}`).join(', ')} — nothing outside the process`)}`);
  for (const rt of r.runtime ?? []) L.push(`${bold('runtime')}   ${rt.root}/ ${dim(`— ${rt.files} file(s) of its own read, left out below`)}`);
  if (r.caches?.length) L.push(`${bold('caches')}    ~/.cache/ ${dim(`— ${r.caches.join(', ')} (left out below)`)}`);
  const stackNames = Object.keys(r.stacks);
  if (stackNames.length) L.push(`${bold('stack')}     ${stackNames.join(' · ')}`);

  L.push('', bold('REACH-IN — where something could be put into the product'));
  if (r.reachIn.stdin) L.push(`  stdin        ${r.reachIn.stdin.lab ? dim('the lab protocol') : `read ${r.reachIn.stdin.reads}× (${kb(r.reachIn.stdin.bytes)}) from ${r.reachIn.stdin.from}`}`);
  else none('stdin      ');
  if (r.reachIn.filesRead.length) {
    L.push('  files read');
    for (const d of r.reachIn.filesRead.slice(0, 14)) L.push(`    ${d.dir}/ ${where(d.where)}  ${d.files} file(s), ${d.opens} open(s)${d.bytes ? `, ${kb(d.bytes)}` : ''}  ${dim(d.sample.join(', ') + (d.files > d.sample.length ? ', …' : ''))}`);
    if (r.reachIn.filesRead.length > 14) L.push(dim(`    … ${r.reachIn.filesRead.length - 14} more folder(s) — --json lists them`));
  } else none('files read ');
  for (const d of r.reachIn.listed) L.push(`  lists        ${d.path} ${where(d.where)}`);
  for (const d of r.reachIn.watched) L.push(`  watches      ${d.path} ${where(d.where)}`);
  for (const e of r.reachIn.listening) L.push(`  listens      ${e.kind} ${e.endpoint}${e.accepts ? `  accepted ${e.accepts}×` : ''}${e.self ? dim('  (it connects to it itself)') : ''}`);
  for (const p of r.reachIn.input) L.push(`  input        ${p}`);

  L.push('', bold('WITNESS — where what the product does could be seen'));
  if (r.witness.stdout) L.push(`  stdout       ${r.witness.stdout.lab ? dim('the lab protocol') : `${r.witness.stdout.writes} write(s), ${kb(r.witness.stdout.bytes)} → ${r.witness.stdout.to}`}`);
  else none('stdout     ');
  if (r.witness.stderr) L.push(`  stderr       ${r.witness.stderr.writes} write(s), ${kb(r.witness.stderr.bytes)} → ${r.witness.stderr.to}`);
  if (r.witness.filesWritten.length) {
    L.push('  files written');
    for (const f of r.witness.filesWritten) L.push(`    ${f.where === 'project' ? yellow(f.path) : f.path} ${where(f.where)}${f.created ? dim(' created') : ''}${f.bytes ? `  ${kb(f.bytes)}` : ''}`);
  } else none('files written');
  for (const f of r.witness.removed) L.push(`  removes      ${f.path} ${where(f.where)}`);
  if (r.witness.gpu.length) L.push(`  gpu          ${r.witness.gpu.join(', ')}`);
  if (r.witness.audio.length) L.push(`  audio        ${[...new Set(r.witness.audio)].join(', ')}`);
  if (r.witness.camera.length) L.push(`  camera       ${r.witness.camera.join(', ')}`);
  if (r.witness.terminal.length) L.push(`  terminal     ${r.witness.terminal.join(', ')}`);

  L.push('', bold('BOTH — reach-in and witness'));
  if (!r.both.connections.length && !r.both.databases.length) none('connections');
  for (const e of r.both.connections) L.push(`  ${e.role ? `${e.role.padEnd(11)}` : 'connects   '}  ${e.kind} ${e.endpoint}${e.refused && !e.connects ? dim('  refused') : (e.unknown && !e.bytesIn && !e.bytesOut ? dim('  tried — a non-blocking connect; whether it succeeded is not in the trace') : '')}${e.bytesIn || e.bytesOut ? dim(`  in ${kb(e.bytesIn)} · out ${kb(e.bytesOut)}`) : ''}`);
  for (const d of r.both.databases) L.push(`  database     ${d.kind} ${d.endpoint}`);

  if (r.absent.length) L.push('', `${bold('looked for, absent')} ${dim('(files it would read if they existed)')}`, ...r.absent.slice(0, 10).map((p) => `  ${p}`));
  if (r.lab.port != null || r.lab.stdio) L.push('', dim(`motu's own channel (${r.lab.stdio ? 'stdio' : `TCP :${r.lab.port}`}) is left out above.`));

  if (r.steps.length) {
    L.push('', bold('PER STEP — what each step touched'));
    for (const s of r.steps) {
      L.push(`  ${bold(s.label)}`);
      const parts = [['wrote', s.written], ['removed', s.removed], ['read', s.read], ['connected', s.connections]].filter(([, v]) => v.length);
      if (!parts.length) L.push(dim('    nothing outside the process'));
      for (const [k, v] of parts) L.push(`    ${k.padEnd(9)} ${v.slice(0, 8).join(', ')}${v.length > 8 ? dim(` … ${v.length - 8} more`) : ''}`);
    }
  }
  L.push('', dim('Channels, not levers: which of these a lab should drive is a decision (lab-build). Inside a VM the'),
    dim('probe sees what crossed the process boundary, never which code did it.'));
  return L.join('\n');
}
