#!/usr/bin/env node
// A renderer a lagoon can PUBLISH: one directory holding the page, the runtime, a snapshot and the
// host files that snapshot reads, at the relative paths the page uses — so any static host serves it.
//   node packages/android-browser/wjasm/stage-web.js <out dir> <snapshot> <files pack>
//
//   motu-web.json          what motu publishes (motu lagoon publish --native-web <out dir>): the
//                          renderer page, the file that needs its own isolation, the brotli copies
//   snap/web/…             the page (snap-web.js) and its plugin, motu/motu.js (`&bridge` answers the lagoon)
//   browser-jvm/web/…      the JDK host it loads
//   site/…                 java.wasm, java.js, the JDK bundle (+ .br copies)
//   snap/app.snap.<i>      the snapshot in parts (+ .br; SNAP_PART), and app.files its host-file pack
//   snap/ahead.json        with AHEAD: the pages somebody is likely to need next, snap/ahead.<i> their bytes in
//                          parts of 1 MB, fetched in the background once the app runs (WjASM's snap/web/ahead.js)
//   host.json              what the page asked /host-mounts and /host-stat/ for, answered ahead
//   host/<absolute path>   every host file the snapshot may read (symbolic links: motu publishes
//                          what they point at); the page reads the 4 KB pages its pack lacks from
//                          here, by byte range, as it reads them from serve.js's /host/
//
// AHEAD=<reads.json,...>: what longer sessions of the same snapshot read (JVM_READS, as robo/pack-reads.js takes it);
// robo/tour.js makes them from steps. What only happens in a page (a permission, the camera, a share) is not in
// those: there, a renderer opened with &misskb=4 lists each page it lacked in `window.__spike.missed` ([path, page]).
// The first sessions come first; a page in several is taken once.
//
// HOST_FILES=<path,...>: files the app reads that neither the snapshot nor its replay did, served as the others are (an
// asset only one screen opens).
//
// MISS_KB=<KB>: how much the page asks for at once of a file its pack lacks (default 256), for an app that reads a large one
// (a model: 106 MB is 424 requests of 256 KB, one after the other).
//
// Files are hard links into out/ where they can be (same disk), copies otherwise.
"use strict";
const fs = require("fs");
const path = require("path");
const env = require("./wjasm.js").env, app = require("./app.js"), nativeLibraries = require("../native-libraries.js");

const [outArg, snapArg, filesArg] = process.argv.slice(2);
if (!outArg || !snapArg || !filesArg) {
  console.error("usage: node packages/android-browser/wjasm/stage-web.js <out dir> <snapshot> <files pack>");
  process.exit(2);
}
const ROOT = env.ROOT;
const out = path.resolve(outArg);
const snapFile = path.resolve(snapArg);
const site = (() => {
  // The site the snapshot was taken on: the one whose SHA256SUMS hashes to the header's siteId
  // (snap/integrity.js). A snapshot restores only on its own java.wasm.
  // (the header at its own length: one that keeps modules, as sowasm's JIT does, is tens of megabytes)
  const fd = fs.openSync(snapFile, "r"), head = Buffer.alloc(8);
  fs.readSync(fd, head, 0, 8, 0);
  const b = Buffer.alloc(head.readUInt32LE(4));
  fs.readSync(fd, b, 0, b.length, 8); fs.closeSync(fd);
  const h = JSON.parse(b.toString("utf8"));
  const { siteSums } = require(path.join(require("./wjasm.js").root, "snap/integrity.js"));
  const sites = fs.readdirSync(path.join(ROOT, "out"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(ROOT, "out", d.name));
  const found = sites.filter((d) => fs.existsSync(path.join(d, "java.wasm")) && siteSums(d)?.id === h.siteId);
  if (!h.siteId || found.length === 0) throw new Error(`${snapFile}: no site in out/ has its siteId (${h.siteId}): package the site it was taken on`);
  return found[0];
})();

const place = (from, to) => {
  const dest = path.join(out, to);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.rmSync(dest, { force: true });
  try { fs.linkSync(from, dest); } catch { fs.copyFileSync(from, dest); }
};
// A file and its brotli copy when there is one (aot/compress-site.js writes them).
const withBr = (from, to) => {
  place(from, to);
  if (!fs.existsSync(from + ".br")) return [];
  // A copy that no longer decodes to its file is refused here, before a host serves it to every viewer
  // (this disk has damaged files after a clean write): compress it again (aot/compress-site.js).
  let same = false;
  try { same = require("zlib").brotliDecompressSync(fs.readFileSync(from + ".br")).equals(fs.readFileSync(from)); } catch { /* does not decode */ }
  if (!same) throw new Error(`${from}.br does not decode to ${from}: run node aot/compress-site.js ${from}`);
  place(from + ".br", to + ".br");
  return [to];
};

fs.mkdirSync(out, { recursive: true });
const encoded = [];
for (const f of ["index.html", "pipes.js", "ahead.js", "snap-web.js"]) place(path.join(ROOT, "snap/web", f), `snap/web/${f}`);
// motu's protocol, the page's plugin (page/: the lagoon bridge, the frames), beside it.
for (const f of ["motu.js", "frames-device.js"]) place(path.join(__dirname, "page", f), `snap/web/motu/${f}`);
place(path.join(ROOT, "browser-jvm/web/jvm-host.js"), "browser-jvm/web/jvm-host.js");
for (const f of ["java.wasm", "java.js"]) encoded.push(...withBr(path.join(site, f), `site/${f}`));
place(path.join(site, "jdk.bundle.gz"), "site/jdk.bundle.gz");
// The GPU pipeline (aosp-wasm/gl), when this engine has it in the runtime's own library: the page reaches it
// through the glue's snapSymbol. Without that the live view falls back to the CPU and nothing says so.
{
  const so = path.join(site, "libandroid_runtime.so");
  if (fs.existsSync(so) && fs.readFileSync(so).includes("motu_webgl_arm") && !/Module\["snapSymbol"\]/.test(fs.readFileSync(path.join(site, "java.js"), "utf8")))
    throw new Error(`${site}: its Android runtime draws on the GPU, but its java.js cannot reach it (no snapSymbol): run WjASM's snap/patch-glue.js on java.js (package.sh does), and take the snapshot again`);
}
if (fs.existsSync(path.join(site, "SHA256SUMS"))) place(path.join(site, "SHA256SUMS"), "site/SHA256SUMS");
// The snapshot in parts of SNAP_PART bytes (default 16 MB; 0: one file), each compressed apart: a browser
// keeps pieces of a few MB in its cache where it would not keep one file of 70 MB, and a host shares each
// piece that did not change. The page puts them back together (snap-web.js, &snapsplit). The parts and
// their brotli copies are kept beside the snapshot (<snapshot>.parts/) for the next staging.
const PART = Number(process.env.SNAP_PART ?? 16 * 1048576);
const snapSize = fs.statSync(snapFile).size;
let snapQuery = "snap=../app.snap";
if (PART > 0 && snapSize > PART) {
  const zlib = require("zlib"), dir = `${snapFile}.parts`, whole = fs.readFileSync(snapFile);
  fs.mkdirSync(dir, { recursive: true });
  const n = Math.ceil(snapSize / PART);
  for (let i = 0; i < n; i++) {
    const bytes = whole.subarray(i * PART, Math.min(snapSize, (i + 1) * PART)), f = path.join(dir, `app.snap.${i}`);
    let kept = false;
    try { kept = fs.readFileSync(f).equals(bytes) && zlib.brotliDecompressSync(fs.readFileSync(f + ".br")).equals(bytes); } catch { /* not there, or damaged */ }
    if (!kept) {
      // Another app's staged build may hold these very files (place() links them): new ones, never written over.
      for (const old of [f, f + ".br"]) fs.rmSync(old, { force: true });
      fs.writeFileSync(f, bytes);
      // As aot/compress-site.js: quality 9, a 16 MB window.
      fs.writeFileSync(f + ".br", zlib.brotliCompressSync(bytes, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } }));
    }
    encoded.push(...withBr(f, `snap/app.snap.${i}`));
  }
  for (const f of fs.readdirSync(dir)) if (Number(f.split(".")[2]) >= n) fs.rmSync(path.join(dir, f)); // parts of an older, longer snapshot
  snapQuery = `snap=../app.snap&snapsplit=${PART},${snapSize}`;
} else encoded.push(...withBr(snapFile, "snap/app.snap"));

// host.json: the mounts, and a listing of every directory the JVM may look into that the pack does not
// create: the classpath's directories, whole, and the way down to each from its mount (only the next
// directory on the way: nothing else of the machine is listed).
const mounts = app.mounts();
const stats = {};
const listing = (dir) => {
  const entries = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    try {
      const s = fs.statSync(path.join(dir, d.name));
      entries.push(s.isDirectory() ? { name: d.name, dir: true } : { name: d.name, size: s.size });
    } catch { /* a dangling link: not listed */ }
  }
  return entries;
};
const whole = (dir) => {
  stats[dir] = { dir: true, entries: listing(dir) };
  for (const e of stats[dir].entries) if (e.dir) whole(path.join(dir, e.name));
};
const wayDown = (dir) => {
  const mount = mounts.find((m) => dir.startsWith(m + "/"));
  if (!mount) return;
  let at = mount;
  for (const part of dir.slice(mount.length + 1).split("/")) {
    const s = (stats[at] ??= { dir: true, entries: [] });
    if (!s.entries.some((e) => e.name === part)) s.entries.push({ name: part, dir: true });
    at = path.join(at, part);
  }
};
const pack = fs.readFileSync(path.resolve(filesArg));
const packed = JSON.parse(pack.toString("utf8", 8, 8 + pack.readUInt32LE(4)));
// Staged with another app's settings than the snapshot was taken with (app.js: APP, CLASSPATH_FILE,
// JVM_MOUNTS), the page would look for classes where there are none: only what the snapshot had already
// loaded would work. The files the snapshot read say where its app is.
const astray = packed.find((f) => !mounts.some((m) => f.path.startsWith(m + "/")));
if (astray) throw new Error(`${astray.path}: the snapshot reads it, and it is in none of the mounts (${mounts.join(", ")}): stage with the APP, CLASSPATH_FILE and JVM_MOUNTS the snapshot was taken with`);
const classpath = app.classpath().filter((e) => fs.existsSync(e));
const known = new Set(packed.map((f) => f.path));
const jars = []; // the classpath's jars the snapshot never opened, and HOST_FILES: served like the packed ones, by range
const loose = []; // its files in directories (classes): small, so whole in the pack, no request for each
for (const e of [...classpath, ...(process.env.HOST_FILES || "").split(",").filter(Boolean)]) {
  if (!mounts.some((m) => e.startsWith(m + "/"))) throw new Error(`${e}: in none of the mounts (${mounts.join(", ")})`);
  if (fs.statSync(e).isDirectory()) {
    wayDown(e);
    whole(e);
  } else if (!known.has(e)) {
    const dir = path.dirname(e), size = fs.statSync(e).size;
    wayDown(dir);
    const s = (stats[dir] ??= { dir: true, entries: [] });
    if (!s.entries.some((x) => x.name === path.basename(e))) s.entries.push({ name: path.basename(e), size });
    jars.push({ path: e, size });
  }
}
for (const e of classpath) {
  if (!fs.statSync(e).isDirectory()) continue;
  for (const [dir, s] of Object.entries(stats)) {
    if (dir !== e && !dir.startsWith(e + "/")) continue;
    for (const x of s.entries) if (!x.dir && !known.has(path.join(dir, x.name))) loose.push({ path: path.join(dir, x.name), size: x.size });
  }
}
fs.writeFileSync(path.join(out, "host.json"), JSON.stringify({ mounts, stats }));

// The pack (robo/pack-reads.js's format), the loose files added: a class the snapshot had not loaded
// (another screen, an island on its own) must be there, and a host may refuse names like A$B.class.
{
  const PG = 4096, added = loose.map((f) => ({ ...f, pages: Array.from({ length: Math.ceil(f.size / PG) }, (_, i) => i) }));
  const head = Buffer.from(JSON.stringify([...packed, ...added])), pre = Buffer.alloc(8);
  pre.write("FILS", 0);
  pre.writeUInt32LE(head.length, 4);
  const data = added.map((f) => { const b = Buffer.alloc(f.pages.length * PG); fs.readFileSync(f.path).copy(b); return b; });
  const dest = path.join(out, "snap/app.files");
  fs.rmSync(dest, { force: true });
  fs.writeFileSync(dest, Buffer.concat([pre, head, pack.subarray(8 + pack.readUInt32LE(4)), ...data]));
}

// What the sessions in AHEAD read beyond the pack, in that order: parts of their own, so that several come at once
// (a browser asks for ranges of one file one after the other) and stay in the browser's cache.
let aheadQuery = "";
for (const f of fs.readdirSync(path.join(out, "snap"))) if (/^ahead\./.test(f)) fs.rmSync(path.join(out, "snap", f));
if (process.env.AHEAD) {
  const PG = 4096, PART = 256, inPack = new Map(packed.map((f) => [f.path, new Set(f.pages)])), files = [], at = new Map(), pages = [], taken = new Set();
  for (const f of loose) inPack.set(f.path, null); // whole
  for (const list of process.env.AHEAD.split(",").filter(Boolean)) for (const f of JSON.parse(fs.readFileSync(list, "utf8"))) for (const page of f.pages) {
    const p = f.path;
    const key = `${p}\n${page}`;
    if (taken.has(key) || inPack.get(p) === null || inPack.get(p)?.has(page)) continue;
    taken.add(key);
    if (!at.has(p)) { at.set(p, files.length); files.push({ path: p, size: fs.statSync(p).size }); }
    pages.push([at.get(p), page]);
  }
  const parts = [];
  for (let i = 0; i < pages.length; i += PART) {
    // Within a part the order says nothing: sorted, it makes long runs.
    const mine = pages.slice(i, i + PART).sort((a, b) => a[0] - b[0] || a[1] - b[1]), runs = [], bytes = Buffer.alloc(mine.length * PG);
    mine.forEach(([f, page], k) => {
      const last = runs[runs.length - 1];
      if (last && last[0] === f && last[1] + last[2] === page) last[2]++; else runs.push([f, page, 1]);
      const fd = fs.openSync(files[f].path, "r");
      fs.readSync(fd, bytes, k * PG, PG, page * PG);
      fs.closeSync(fd);
    });
    const url = `ahead.${parts.length}`;
    fs.writeFileSync(path.join(out, "snap", url), bytes);
    parts.push({ url, runs });
  }
  if (parts.length) { fs.writeFileSync(path.join(out, "snap/ahead.json"), JSON.stringify({ files, parts })); aheadQuery = "&ahead=../ahead.json"; }
  console.log(`ahead: ${pages.length} pages of ${files.length} files, ${(pages.length * PG / 1048576).toFixed(1)} MB in ${parts.length} parts`);
}

// The host files themselves, under host/: the pack has only the pages a replay read, and a class the
// replay never loaded (a tap on something it never touched, another screen) is read from these.
fs.rmSync(path.join(out, "host"), { recursive: true, force: true });
let hostBytes = 0;
// A class file of a classpath folder that the pack holds whole is not linked: a host may refuse its name (A$B.class),
// and the page never asks the host for it.
const inFolder = (f) => classpath.some((e) => f.path.startsWith(e + "/") && fs.statSync(e).isDirectory());
const packedWhole = (f) => f.pages && f.pages.length >= Math.ceil(fs.statSync(f.path).size / 4096);
for (const f of new Map([...packed, ...jars].map((f) => [f.path, f])).values()) {
  if (!fs.existsSync(f.path)) throw new Error(`${f.path}: in the pack, not on this machine`);
  if (inFolder(f) && !/^[\w.@+-]+$/.test(path.basename(f.path))) {
    if (packedWhole(f)) continue;
    throw new Error(`${f.path}: a name a host may refuse, and the pack holds only part of it`);
  }
  const dest = path.join(out, "host", f.path);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.symlinkSync(fs.realpathSync(f.path), dest);
  hostBytes += fs.statSync(f.path).size;
}

// The snapshot's and the JDK bundle's content hashes: the page keeps what they decode to under them
// (snap-web.js, &snaphash, &jdkhash) and reads it back instead of decoding the same bytes on every load.
const sha = (f) => require("crypto").createHash("sha256").update(fs.readFileSync(f)).digest("hex").slice(0, 32);
const hashQuery = `&snaphash=${sha(snapFile)}&jdkhash=${sha(path.join(site, "jdk.bundle.gz"))}`;
// EXTRA_PROPS: the JVM's options, as the snapshot was taken with.
const shipped = nativeLibraries.shipped(app.motuHome(), app.classpath());
const libraries = shipped && nativeLibraries.told(shipped.loaded, process.env.EXTRA_PROPS);
if (libraries?.translated.length) console.log(`native libraries, translated in the page: ${libraries.translated.join(", ")}`);
if (libraries?.notRun.length) console.log(`native libraries this renderer does not run: ${libraries.notRun.join(", ")}`);
const renderer = `snap/web/index.html?mode=restore&site=../../site&${snapQuery}${hashQuery}&files=../app.files&hoststat=../../host.json&host=../../host${aheadQuery}${process.env.MISS_KB ? `&misskb=${Number(process.env.MISS_KB)}` : ""}&plugin=motu/motu.js&bridge`;
fs.writeFileSync(path.join(out, "motu-web.json"), JSON.stringify({
  motu: "native-web-tree/1",
  renderer,
  // The page runs threads (SharedArrayBuffer): it isolates itself, inside a lagoon that is not isolated.
  isolate: ["snap/web/index.html"],
  // Served with Content-Encoding: br from these .br copies.
  encoded,
  // The app's native code: what this renderer translates and what it does not run, said beside the phone.
  ...(libraries ? { nativeLibraries: libraries } : {}),
  credit: { text: "WjASM: OpenJDK in WebAssembly", href: "https://github.com/Scorbutics/WjASM" },
}, null, 2) + "\n");

let bytes = 0;
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else bytes += fs.statSync(p).size; } };
walk(out);
console.log(`staged ${out} from ${path.relative(ROOT, site)}: ${(bytes / 1048576).toFixed(0)} MB on disk (hard links), ${packed.length + jars.length} host files linked and ${loose.length} class files packed (${(hostBytes / 1048576).toFixed(0)} MB), ${Object.keys(stats).length} directories listed in host.json, renderer ${renderer}`);
