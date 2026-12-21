// motu's renderer protocol on WjASM's Node runner (snap/jvm-node.js), as its plugin: JVM_PLUGIN=<this file>.
// run-node.sh sets it.
//
// JVM_SCRIPT=<file>: live standard input, fed one NRP message at a time: the next line goes in once the
// renderer has answered the previous one ("NRP {...seq...}"). A line "!snapshot" takes a snapshot there
// (snapshot mode: written to <file>, then the process exits). Each answer is logged with its time.
//   SNAP_GC=1         before the snapshot, ask the JVM to collect and zero its free heap (MotuSnapGc,
//                     started with -Dmotu.snapgc=true), through a file in its /tmp; both files are gone again
//                     before the snapshot
//   SNAP_CONTINUE=<script>  after the snapshot, resume the same workers in place and go on with that script
// /dev/motu-frames (PAGE=1): the renderer's raw frames. Counted here; a page turns them into pictures.
"use strict";
const fs = require("fs");
const { frameDevice } = require("../page/frames-device.js");

module.exports = (api) => {
  const script = process.env.JVM_SCRIPT ? fs.readFileSync(process.env.JVM_SCRIPT, "utf8").split("\n").filter((l) => l.trim()) : [];
  let framesSeen = 0;
  const preRun = (FS) => {
    // Robolectric's native runtime as a separate module (link/side.sh): where it is, loaded before main
    // (link/android_onload_side.c). Only a run that starts the JVM reads it; a restore reloads it by itself.
    if (process.env.MOTU_ANDROID_RUNTIME) api.Module.ENV.MOTU_ANDROID_RUNTIME = process.env.MOTU_ANDROID_RUNTIME;
    frameDevice(FS, () => { framesSeen++; });
    process.on("exit", () => { if (framesSeen) console.error(`[jvm-node] ${framesSeen} raw frames on /dev/motu-frames`); });
  };
  if (!script.length) return { preRun };

  let at = 0, sentAt = 0, waiting = null;
  const collectBeforeSnapshot = () => new Promise((resolve, reject) => {
    const FS = api.Module.FS, ask = "/tmp/motu-snapgc", done = ask + ".done", t = performance.now();
    FS.writeFile(ask, "");
    const poll = () => {
      // Complete once its line ends (the file exists, empty, a moment before it is written).
      const text = FS.analyzePath(done).exists ? new TextDecoder().decode(FS.readFile(done)) : "";
      if (text.endsWith("\n")) {
        const answer = text.trim();
        FS.unlink(ask); FS.unlink(done);
        if (answer.startsWith("error")) return reject(new Error(`snapshot GC: ${answer}`));
        const [zeroed, javaMs, ...pools] = answer.split(" ");
        console.error(`[jvm-node] collected before the snapshot: ${(zeroed / 1048576).toFixed(0)} MB of free heap zeroed, ${javaMs} ms in Java, ${(performance.now() - t).toFixed(0)} ms in all; pools used/committed:${pools.map((x) => " " + x).join("")}`);
        return resolve();
      }
      if (performance.now() - t > 120000) return reject(new Error("snapshot GC: no answer after 120 s (is -Dmotu.snapgc=true set?)"));
      setTimeout(poll, 20);
    };
    poll();
  });
  const next = async () => {
    while (at < script.length) {
      const line = script[at++];
      if (line.startsWith("!snapshot")) {
        if (process.env.SNAP_GC === "1") await collectBeforeSnapshot();
        await api.snapshot();
        if (!process.env.SNAP_CONTINUE) api.exit(0);
        script.push(...fs.readFileSync(process.env.SNAP_CONTINUE, "utf8").split("\n").filter((l) => l.trim()));
        api.resume();
        continue;
      }
      const msg = JSON.parse(line);
      waiting = msg.seq;
      sentAt = performance.now();
      api.push(line + "\n");
      return;
    }
  };
  const line = (l) => {
    if (!l.startsWith("NRP ")) return;
    let m;
    try { m = JSON.parse(l.slice(4)); } catch { return; }
    if (m.seq !== waiting || m.type === "event") return; // events come before the answer, under its seq
    console.error(`[jvm-node] seq ${m.seq} ${m.type} at ${api.ms()} ms, answered in ${(performance.now() - sentAt).toFixed(0)} ms`);
    waiting = null;
    next();
  };
  return { stdin: true, preRun, line, start: () => next() };
};
