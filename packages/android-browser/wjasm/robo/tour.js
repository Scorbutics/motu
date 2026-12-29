#!/usr/bin/env node
// Steps a person takes, added to a recorded tour: the menus, fields and screens the recording never touched.
// What a tour does before the snapshot is loaded and compiled in it; what it never does is read from the app's
// files when somebody does it, file by file, while the page waits (a first tap on a text field: over 100 requests).
//   node robo/tour.js <tour.nrp> <steps.txt> > <longer tour.nrp>
//   node robo/tour.js - <steps.txt> > <tour.nrp>          no recording: the tour is these steps, ending in !snapshot
//   node robo/tour.js --after - <steps.txt> > <session>   the steps after the file's `snapshot` line, on their own
//
// Without a recording the file says what the lagoon's page asks: `app <applicationId>`, `display 412x795` (dp) and
// `observe <what the page observes, space-separated>`. SIZE is then that display's.
// With one it may say where it is, `recording <path from this file>` (robo/lagoon.sh reads it); the steps follow it.
//
// A step a line ("#" starts a comment), coordinates as fractions of the screen:
//   launch            the app again, fresh        tap 0.5 0.22          one finger, down and up
//   text Dinner       typed one letter at a time  hold 0.5 0.5          down for 700 ms, then up
//   back              the system's Back           drag 0.5 0.7 0.5 0.3  over 20 frames
//   wait 20           frames of 16 ms (every step is followed by 25)
//   press Check in    what a person reads on screen, tapped     key Backspace     one key
//   turn 795x412      the display, in dp                         answer allow      the system's question (or deny)
//   snapshot          the snapshot is taken here: what follows is a longer session (--after)
//   quiet             from here on, no state asked after each step: an app whose animations go on refuses it
// They go before the tour's last launch, which leaves the app as a page finds it. env SIZE=720x1280 (the display).
// PRESS over TAP: a label the app no longer has is an error in the run's log; a place that moved is not.
"use strict";
const fs = require("fs");
const args = process.argv.slice(2), after = args[0] === "--after" && !!args.shift();
const said = {}, all_steps = [];
for (const raw of fs.readFileSync(args[1], "utf8").split("\n")) {
  const l = raw.replace(/(^|\s)#.*/, "").trim(), m = /^(app|display|observe|recording)\s+(.*)$/.exec(l);
  if (m) said[m[1]] = m[2]; else if (l) all_steps.push(l);
}
const cut = all_steps.indexOf("snapshot");
if (after && cut < 0) { console.error("no `snapshot` line: nothing after it"); process.exit(1); }
const steps = after ? all_steps.slice(cut + 1) : cut < 0 ? all_steps : all_steps.slice(0, cut);
const dp = args[0] === "-" && said.display ? said.display.split("x").map(Number) : null;
const [W, H] = dp ? dp.map((n) => n * 2) : (process.env.SIZE || "720x1280").split("x").map(Number); // the renderer's density is 2
// What a lagoon's page sends when it opens an app's screen.
function opened() {
  if (!said.app || !dp) { console.error("without a recording the steps need `app <applicationId>` and `display <w>x<h>`"); process.exit(1); }
  const observe = said.observe ? said.observe.split(/\s+/) : [], ticks = [100, 100, 100, 100, ...Array(20).fill(16)].map((dtMs) => ({ type: "tick", dtMs, slot: "app" }));
  const launch = { type: "app", action: "launch", fresh: true, picture: true, observe, slot: "app" }, state = { type: "app", action: "state", picture: true, observe, slot: "app" };
  return [{ type: "hello", expect: said.app }, { type: "display", reset: true }, { type: "display", width: dp[0], height: dp[1], app: true, slot: "app" },
    launch, state, ...ticks, ...(after ? [{ type: "shutdown" }] : [launch, state, ...ticks])].map((m) => JSON.stringify(m)).concat(after ? [] : ["!snapshot"]);
}
const lines = args[0] === "-" ? opened() : fs.readFileSync(args[0], "utf8").split("\n").filter((l) => l.trim());
const tail = lines.length && lines[lines.length - 1].startsWith("!") ? [lines.pop()] : [];
const tour = lines.map((l) => JSON.parse(l)), launches = tour.flatMap((m, i) => (m.type === "app" && m.action === "launch" ? [i] : []));
if (!launches.length) { console.error("no launch in the tour: nothing added"); process.exit(1); }
// Before the last of several launches, else at the end (before a shutdown).
let at = launches.length > 1 ? launches[launches.length - 1] : tour.findIndex((m) => m.type === "shutdown");
if (at < 0) at = tour.length;
const { slot, observe } = tour[launches[0]], out = [], app = (m) => out.push({ type: "app", ...m, ...(observe ? { observe } : {}), slot });
let t = Math.max(0, ...tour.slice(0, at).map((m) => m.t || 0)) + 2000;
const start = t, frames = (n) => { for (let i = 0; i < n; i++) { out.push({ type: "tick", dtMs: 16, slot }); t += 16; } };
const px = (x, y) => ({ x: Math.round(x * W), y: Math.round(y * H) });
let quiet = false;
const finger = (phase, p) => app({ action: "pointer", phase, ...(phase === "move" ? { pointers: [{ id: 1, ...p }] } : { id: 1, ...p }), t });
for (const l of steps) {
  const [step, ...rest] = l.split(/\s+/), n = rest.map(Number);
  if (step === "quiet") { quiet = true; continue; }
  if (step === "launch") { out.push({ ...tour[launches[0]] }); frames(20); }
  else if (step === "tap") { finger("down", px(...n)); frames(3); finger("up", px(...n)); }
  else if (step === "hold") { finger("down", px(...n)); frames(44); finger("up", px(...n)); }
  else if (step === "drag") {
    finger("down", px(n[0], n[1]));
    for (let i = 1; i <= 20; i++) { t += 16; finger("move", px(n[0] + ((n[2] - n[0]) * i) / 20, n[1] + ((n[3] - n[1]) * i) / 20)); out.push({ type: "tick", dtMs: 16, slot }); }
    finger("up", px(n[2], n[3]));
  } else if (step === "text") for (const c of l.slice(5)) { app({ action: "text", text: c }); frames(2); }
  else if (step === "back") app({ action: "back" });
  else if (step === "press") app({ action: "tap", text: l.slice(6).trim() });
  else if (step === "key") app({ action: "key", key: rest[0] });
  else if (step === "answer") app({ action: "answer", allow: rest[0] === "allow" });
  else if (step === "turn") { const [w, h] = rest[0].split("x").map(Number); out.push({ type: "display", width: w, height: h, app: true, slot }); }
  else if (step !== "wait") { console.error(`${step}? (${l})`); process.exit(1); }
  frames(step === "wait" ? n[0] : 25);
  if (!quiet) app({ action: "state", picture: true });
}
const later = t - start + 2000;
const all = [...tour.slice(0, at), ...out, ...tour.slice(at).map((m) => (m.t === undefined ? m : { ...m, t: m.t + later }))];
all.forEach((m, i) => { delete m.seq; m.seq = i + 1; });
process.stdout.write([...all.map((m) => JSON.stringify(m)), ...tail].join("\n") + "\n");
