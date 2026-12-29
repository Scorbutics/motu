#!/usr/bin/env node
// The engine (java.js, java.wasm, jdk.bundle.gz, libandroid_runtime.so) back from a lagoon published with it, for a
// machine that has no build of it: what WjASM's `link/side.sh` and `link.sh` make takes hours and AOSP's sources.
//   node robo/engine-from-lagoon.js <lagoon url: https://host/owner/repo/latest/slug> <out dir>
// The page serves three of the files. The fourth is only in the snapshot, whose memory holds the module's bytes as the
// program read them: found there by its checksum. Nothing is kept unless it matches the lagoon's own SHA256SUMS.
"use strict";
const fs = require("fs"), path = require("path"), { createHash } = require("crypto");
const [url, out] = process.argv.slice(2), PAGE = 65536;
if (!url || !out) { console.error("usage: engine-from-lagoon.js <lagoon url> <out dir>"); process.exit(2); }
const get = async (at) => {
  const r = await fetch(at);
  if (!r.ok) throw new Error(`${at}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
};
/** The wasm module in [mem] whose SHA-256 is [want]: hashed up to the end of each of its sections. */
function moduleIn(mem, want) {
  const leb = (o) => { let r = 0, s = 1, x; do { x = mem[o++]; r += (x & 127) * s; s *= 128; } while (x & 128); return [r, o]; };
  for (let at = mem.indexOf("\0asm\x01\0\0\0", 0, "latin1"); at >= 0; at = mem.indexOf("\0asm\x01\0\0\0", at + 8, "latin1")) {
    const hash = createHash("sha256").update(mem.subarray(at, at + 8));
    for (let o = at + 8; o < mem.length && mem[o] <= 13;) {
      const [size, body] = leb(o + 1), end = body + size;
      if (end > mem.length) break;
      hash.update(mem.subarray(o, end));
      if (hash.copy().digest("hex") === want) return mem.subarray(at, end);
      o = end;
    }
  }
  return null;
}
(async () => {
  const frame = (await get(`${url.replace(/\/+$/, "")}/__motu_frame`)).toString();
  const named = /__MOTU_NATIVE_URL__=("(?:[^"\\]|\\.)*")/.exec(frame);
  if (!named) throw new Error(`${url} carries no in-browser renderer`);
  const page = new URL(JSON.parse(named[1]), url), q = page.searchParams;
  if (!q.get("site")) throw new Error(`${url} runs on another engine than WjASM`);
  const site = new URL(`${q.get("site")}/`, page), snap = new URL(q.get("snap"), page).href;
  const text = (await get(new URL("SHA256SUMS", site))).toString();
  const sums = Object.fromEntries(text.trim().split("\n").map((l) => l.split(/\s+\*?/)).map(([sum, name]) => [name, sum]));
  fs.mkdirSync(out, { recursive: true });
  const keep = (name, bytes) => {
    if (createHash("sha256").update(bytes).digest("hex") !== sums[name]) throw new Error(`${name} does not match the lagoon's SHA256SUMS`);
    fs.writeFileSync(path.join(out, name), bytes);
    console.log(`${name}  ${(bytes.length / 1048576).toFixed(1)} MB`);
  };
  const SO = "libandroid_runtime.so";
  for (const name of Object.keys(sums)) if (name !== SO) keep(name, await get(new URL(name, site)));
  if (sums[SO]) {
    const [part, total] = (q.get("snapsplit") || "").split(",").map(Number), parts = [];
    if (part) for (let i = 0; i * part < total; i++) parts.push(await get(`${snap}.${i}`)); else parts.push(await get(snap));
    const file = Buffer.concat(parts), n = file.readUInt32LE(4), header = JSON.parse(file.subarray(8, 8 + n)), mem = Buffer.alloc(header.byteLength);
    header.pages.forEach((p, i) => file.copy(mem, p * PAGE, 8 + n + i * PAGE, 8 + n + (i + 1) * PAGE));
    const found = moduleIn(mem, sums[SO]);
    if (!found) throw new Error(`${SO} is not in the snapshot's memory: build it (README, "An engine with Android's natives")`);
    keep(SO, found);
  }
  fs.writeFileSync(path.join(out, "SHA256SUMS"), text); // last: a site with it is whole
})().catch((e) => { console.error(e.message); process.exit(1); });
