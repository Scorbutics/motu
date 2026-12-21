import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProbe, formatProbe } from '../src/index.mjs';

// Lines as `strace -f -ttt -yy -qq -s 0` prints them (recorded, then trimmed).
const T = (ts, body, pid = 100) => `${pid} ${ts.toFixed(6)} ${body}`;
const TRACE = [
  T(1, 'execve("/home/u/.local/share/rt/bin/ruby", [...], 0x7ffe /* 9 vars */) = 0'),
  T(1.01, 'openat(AT_FDCWD</home/u/game>, "/home/u/.local/share/rt/lib/core.rb", O_RDONLY|O_CLOEXEC) = 3</home/u/.local/share/rt/lib/core.rb>'),
  T(1.02, 'openat(AT_FDCWD</home/u/game>, "Data/map.dat", O_RDONLY|O_CLOEXEC) = 3</home/u/game/Data/map.dat>'),
  T(1.03, 'read(3</home/u/game/Data/map.dat>, ""..., 8192) = 400'),
  T(1.04, 'openat(AT_FDCWD</home/u/game>, "Saves", O_RDONLY|O_NONBLOCK|O_CLOEXEC|O_DIRECTORY) = 4</home/u/game/Saves>'),
  T(1.05, 'openat(AT_FDCWD</home/u/game>, "/usr/lib/x86_64-linux-gnu/libGLX_mesa.so.0", O_RDONLY|O_CLOEXEC) = 5</usr/lib/x86_64-linux-gnu/libGLX_mesa.so.0>'),
  T(1.06, 'openat(AT_FDCWD</home/u/game>, "/dev/dri/renderD128", O_RDWR|O_CLOEXEC) = 6</dev/dri/renderD128>'),
  T(1.07, 'openat(AT_FDCWD</home/u/game>, "plugins/zlib.rb", O_RDONLY|O_CLOEXEC) = -1 ENOENT (No such file or directory)'),
  T(1.08, 'read(0</dev/null<char 1:3>>, "", 8192) = 0'),
  T(1.09, 'write(1<pipe:[77]>, ""..., 12) = 12'),
  T(1.10, 'connect(7<UNIX-STREAM:[11]>, {sa_family=AF_UNIX, sun_path=@"/tmp/.X11-unix/X0"}, 20) = 0'),
  T(1.11, 'connect(8<TCP:[12]>, {sa_family=AF_INET, sin_port=htons(5432), sin_addr=inet_addr("127.0.0.1")}, 16) = -1 EINPROGRESS (Operation now in progress)'),
  T(1.12, 'bind(9<TCP:[13]>, {sa_family=AF_INET, sin_port=htons(0), sin_addr=inet_addr("127.0.0.1")}, 16) = 0'),
  T(1.13, 'listen(9<TCP:[127.0.0.1:4000]>, 128) = 0'),
  // motu's lab connection, accepted on the lab port, then talked over: motu's, not the product's
  T(1.14, 'accept4(9<TCP:[127.0.0.1:4000]>, {sa_family=AF_INET, sin_port=htons(51000), sin_addr=inet_addr("127.0.0.1")}, [16], SOCK_CLOEXEC) = 10<TCP:[127.0.0.1:4000->127.0.0.1:51000]>'),
  T(1.15, 'read(10<TCP:[127.0.0.1:4000->127.0.0.1:51000]>, ""..., 4096) = 40'),
  // step 1 (2.0–3.0): a save written aside then renamed — the second call resumed on another line
  T(2.10, 'openat(AT_FDCWD</home/u/game>, "Saves/slot1.tmp", O_WRONLY|O_CREAT|O_TRUNC|O_CLOEXEC, 0666 <unfinished ...>', 101),
  T(2.11, 'read(3</home/u/game/Data/map.dat>, ""..., 10) = 10'),
  T(2.12, '<... openat resumed>) = 11</home/u/game/Saves/slot1.tmp>', 101),
  T(2.13, 'write(11</home/u/game/Saves/slot1.tmp>, ""..., 900) = 900', 101),
  T(2.14, 'rename("Saves/slot1.tmp", "Saves/slot1") = 0', 101),
  // step 2 (3.0–4.0): a request to a remote API
  T(3.50, 'connect(12<TCP:[14]>, {sa_family=AF_INET, sin_port=htons(443), sin_addr=inet_addr("93.184.215.14")}, 16) = 0'),
  T(3.51, 'write(12<TCP:[10.0.0.2:40000->93.184.215.14:443]>, ""..., 300) = 300'),
];

function probe(lines = TRACE) {
  const p = createProbe({ cwd: '/home/u/game', home: '/home/u', labPort: 4000 });
  p.setSteps([{ label: 'save', from: 2, to: 3 }, { label: 'sync', from: 3, to: 4 }]);
  for (const l of lines) p.line(l);
  return p.report();
}

test('reach-in: stdin read (even from /dev/null), project files grouped, a listed folder, a port it listens on', () => {
  const r = probe();
  assert.equal(r.reachIn.stdin.reads, 1);
  assert.deepEqual(r.reachIn.filesRead.map((d) => [d.dir, d.where, d.files]), [['Data', 'project', 1]]);
  assert.deepEqual(r.reachIn.listed.map((d) => d.path), ['Saves']);
  assert.deepEqual(r.reachIn.listening, [], 'the lab port is motu\'s, not a reach-in of the product');
});

test('witness: stdout, the save (the rename\'s target, and the unfinished open resumed), the GPU', () => {
  const r = probe();
  assert.equal(r.witness.stdout.bytes, 12);
  assert.deepEqual(r.witness.filesWritten.map((f) => f.path).sort(), ['Saves/slot1', 'Saves/slot1.tmp']);
  assert.deepEqual(r.witness.gpu, ['/dev/dri/renderD128']);
});

test('both: display, a database by its port (tried, not claimed), a remote; the lab connection left out', () => {
  const r = probe();
  const rows = Object.fromEntries(r.both.connections.map((c) => [c.endpoint, c]));
  assert.equal(rows['/tmp/.X11-unix/X0'.replace(/^/, '@')].role, 'display');
  assert.equal(rows['127.0.0.1:5432'].role, 'PostgreSQL');
  assert.equal(rows['127.0.0.1:5432'].unknown, true);
  assert.equal(rows['93.184.215.14:443'].bytesOut, 300);
  assert.ok(!rows['127.0.0.1:51000'], 'motu\'s own connection is not the product\'s');
  assert.ok(!r.both.connections.some((c) => /:0$/.test(c.endpoint)), 'a bind to port 0 is not an address');
});

test('the runtime\'s own files, the stack, what it looked for', () => {
  const r = probe();
  assert.deepEqual(r.runtime.map((x) => [x.root, x.files]), [['~/.local/share/rt', 1]]);
  assert.ok(!r.reachIn.filesRead.some((d) => d.dir.includes('.local/share/rt')));
  assert.deepEqual(Object.keys(r.stacks).sort(), ['Mesa', 'OpenGL']);
  assert.deepEqual(r.absent, ['plugins/zlib.rb']);
});

test('per step: each step names what it touched, and only that', () => {
  const r = probe();
  assert.deepEqual(r.steps[0], { label: 'save', read: ['Data/map.dat'], written: ['Saves/slot1', 'Saves/slot1.tmp'], removed: [], connections: [] });
  assert.deepEqual(r.steps[1].connections, ['TCP 93.184.215.14:443']);
  assert.deepEqual(r.steps[1].written, []);
});

test('the report prints the grid and the steps', () => {
  const text = formatProbe(probe());
  for (const s of ['REACH-IN', 'WITNESS', 'BOTH', 'PER STEP', 'Saves/slot1', 'PostgreSQL', 'runtime   ~/.local/share/rt/']) assert.ok(text.includes(s), s);
});

test('an old file opened with O_CREAT is written, not created; a file missing first then written is created', () => {
  const p = createProbe({ cwd: '/home/u/game', home: '/home/u' });
  p.line(T(1, 'openat(AT_FDCWD</home/u/game>, "old.cfg", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 3</home/u/game/old.cfg>'));
  p.line(T(2, 'openat(AT_FDCWD</home/u/game>, "new.cfg", O_RDONLY) = -1 ENOENT (No such file or directory)'));
  p.line(T(3, 'openat(AT_FDCWD</home/u/game>, "new.cfg", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 3</home/u/game/new.cfg>'));
  p.line(T(4, 'openat(AT_FDCWD</home/u/game>, "lock", O_WRONLY|O_CREAT|O_EXCL, 0666) = 3</home/u/game/lock>'));
  const created = Object.fromEntries(p.report().witness.filesWritten.map((f) => [f.path, f.created]));
  assert.deepEqual(created, { lock: true, 'new.cfg': true, 'old.cfg': false });
});

test('a product that chdirs (a Gradle test JVM into app/) keeps the folder it started in as its project — under /tmp too', () => {
  const p = createProbe({ cwd: '/tmp/work/settle', home: '/home/u' });
  p.line(T(1, 'chdir("/tmp/work/settle/app") = 0'));
  p.line(T(2, 'openat(AT_FDCWD</tmp/work/settle/app>, "/tmp/work/settle/motu/android/build/classpath.txt", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 3</tmp/work/settle/motu/android/build/classpath.txt>'));
  const r = p.report();
  assert.equal(r.cwd, '/tmp/work/settle');
  assert.equal(r.ranIn, '/tmp/work/settle/app');
  const f = r.witness.filesWritten.find((w) => w.path.endsWith('classpath.txt'));
  assert.equal(f.path, 'motu/android/build/classpath.txt', 'a project file, named from the project, never as temp');
  assert.match(formatProbe(r, { color: false }), /started in \/tmp\/work\/settle, then working in \/tmp\/work\/settle\/app/);
});

test('a product still launching processes at the end of the window is said to be cut off while starting', () => {
  const p = createProbe({ cwd: '/home/u/game', home: '/home/u' });
  p.line(T(1, 'execve("/usr/bin/java", [...], 0x7ffe /* 9 vars */) = 0'));
  p.line(T(19.5, 'execve("/usr/bin/clang", [...], 0x7ffe /* 9 vars */) = 0'));
  p.line(T(20, 'write(1<pipe:[77]>, ""..., 12) = 12'));
  const r = p.report();
  assert.equal(r.stillStarting, 18.5);
  assert.match(formatProbe(r, { color: false }), /still starting .* give it longer \(--for 60\)/);
  const calm = createProbe({ cwd: '/home/u/game' });
  calm.line(T(1, 'execve("/usr/bin/java", [...], 0x7ffe /* 9 vars */) = 0'));
  calm.line(T(20, 'write(1<pipe:[77]>, ""..., 12) = 12'));
  assert.equal(calm.report().stillStarting, undefined);
});

test('helpers: processes that start and end in the window are folded per executable, out of the grid', () => {
  const p = createProbe({ cwd: '/home/u/app', home: '/home/u' });
  const lines = [T(1, 'execve("/usr/bin/make", [...], 0x7ffe /* 9 vars */) = 0')];
  for (const [i, pid] of [201, 202, 203].entries()) {
    lines.push(
      T(1.1 + i / 10, `clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7f) = ${pid}`),
      T(1.11 + i / 10, 'execve("/usr/bin/clang", [...], 0x7ffe /* 9 vars */) = 0', pid),
      T(1.12 + i / 10, `openat(AT_FDCWD</home/u/app>, "src/f${i}.c", O_RDONLY) = 3</home/u/app/src/f${i}.c>`, pid),
      T(1.13 + i / 10, `openat(AT_FDCWD</home/u/app>, "build/obj/f${i}.o", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 4</home/u/app/build/obj/f${i}.o>`, pid),
      T(1.14 + i / 10, 'exit_group(0)                           = ?', pid),
    );
  }
  // the product itself (make's process, still running) writes its own file; a thread of it too
  lines.push(
    T(2, 'openat(AT_FDCWD</home/u/app>, "out/app.log", O_WRONLY|O_CREAT|O_APPEND, 0666) = 5</home/u/app/out/app.log>'),
    T(2.1, 'clone3({flags=CLONE_VM|CLONE_FS|CLONE_FILES|CLONE_SIGHAND|CLONE_THREAD|CLONE_SYSVSEM, exit_signal=0}, 88) = 301'),
    T(2.2, 'openat(AT_FDCWD</home/u/app>, "out/cache.bin", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 6</home/u/app/out/cache.bin>', 301),
    T(2.3, 'exit_group(0)                           = ?', 301), // the thread ending the process would be the end: not before the window does
  );
  for (const l of lines.slice(0, -1)) p.line(l);
  const r = p.report();
  assert.deepEqual(r.witness.filesWritten.map((f) => f.path), ['out/app.log', 'out/cache.bin']);
  assert.ok(!r.reachIn.filesRead.some((d) => d.dir.startsWith('src')), 'the compiler\'s reads are folded');
  assert.equal(r.aroundBasis, 'exited');
  assert.deepEqual(r.around.map(({ exe, processes, exited, written, writtenIn, read }) => ({ exe, processes, exited, written, writtenIn, read })),
    [{ exe: 'clang', processes: 3, exited: 3, written: 3, writtenIn: ['build/obj'], read: 3 }]);
  assert.match(formatProbe(r), /helpers {3}clang ×3 \(exited\) — wrote 3 file\(s\) in build\/obj\/, read 3; started and ended in the window/);
});

test('around: with a lab, every process but the one serving it (and what it started) is folded', () => {
  const p = createProbe({ cwd: '/home/u/app', home: '/home/u', labPort: null });
  const lines = [
    T(1, 'execve("/opt/jdk/bin/java", [...], 0x7ffe /* 9 vars */) = 0'), // the build tool
    T(1.1, 'openat(AT_FDCWD</home/u/app>, "build/classes/A.class", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 3</home/u/app/build/classes/A.class>'),
    T(1.2, 'clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7f) = 400'),
    T(1.3, 'execve("/opt/jdk/bin/java", [...], 0x7ffe /* 9 vars */) = 0', 400), // the test worker: the product
    T(1.4, 'openat(AT_FDCWD</home/u/app>, "/tmp/motu-lab-x1/port.partial", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 4</tmp/motu-lab-x1/port.partial>', 400),
    T(1.5, 'openat(AT_FDCWD</home/u/app>, "data/ledger.json", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 5</home/u/app/data/ledger.json>', 400),
    T(1.6, 'clone(child_stack=NULL, flags=CLONE_CHILD_CLEARTID|CLONE_CHILD_SETTID|SIGCHLD, child_tidptr=0x7f) = 401', 400),
    T(1.7, 'openat(AT_FDCWD</home/u/app>, "data/export.csv", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 6</home/u/app/data/export.csv>', 401), // started by the product: the product's
    T(1.8, 'connect(7<TCP:[12]>, {sa_family=AF_INET, sin_port=htons(41000), sin_addr=inet_addr("127.0.0.1")}, 16) = 0'), // the build tool's daemon
  ];
  for (const l of lines) p.line(l);
  const r = p.report();
  assert.deepEqual(r.witness.filesWritten.map((f) => f.path), ['data/export.csv', 'data/ledger.json']);
  assert.deepEqual(r.both.connections, []);
  assert.equal(r.aroundBasis, 'lab');
  assert.deepEqual(r.around.map(({ exe, processes, written, connections }) => ({ exe, processes, written, connections })),
    [{ exe: 'java', processes: 1, written: 1, connections: 1 }]);
  assert.match(formatProbe(r), /around {4}java ×1 — wrote 1 file\(s\) in build\/classes\/, 1 connection\(s\); not the process serving the lab/);
});
