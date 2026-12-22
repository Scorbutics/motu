#!/usr/bin/env node
// The live view draws on the GPU, in a published (or locally hosted) lagoon: opens an app screen, drags on it,
// and fails unless the renderer armed the WebGL pipeline AND its pictures reach the page. The CPU fallback
// shows the same screen, so nothing else notices when the GPU is lost (it was, from 2026-12-21 to 12-22).
//   node bench/gl-check.js <lagoon url>/?screen=<id> [--channel=chrome]
// Exit: 0 on the GPU · 1 on the CPU, or no picture · 2 could not tell (no WebGL2 here, the page never answered).
"use strict";
const { chromium } = require("../wjasm.js").env.playwright();
const url = process.argv[2], channel = (process.argv.find((a) => a.startsWith("--channel=")) || "").slice(10) || undefined;
if (!url) { console.error("usage: gl-check.js <lagoon url>/?screen=<id> [--channel=chrome]"); process.exit(2); }
(async () => {
  const browser = await chromium.launch({ channel, args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await page.addInitScript(() => {
      window.__glPictures = 0;
      addEventListener("message", (e) => { if (e.data?.motuNrpPicture || (e.data?.motuNrpBitmap && /"frame":"bitmap"/.test(e.data.motuNrp || ""))) window.__glPictures++; }, true);
    });
    await page.goto(url);
    const renderer = () => page.frames().find((f) => /snap\/web\/index\.html/.test(f.url()));
    const info = () => renderer()?.evaluate(() => window.__spike?.info).catch(() => null);
    let i = null;
    for (let k = 0; k < 480 && i?.gl === undefined; k++) { await page.waitForTimeout(250); i = await info(); }
    if (i?.gl === undefined) { console.log("could not tell: the renderer never asked for its live view"); return 2; }
    if (!i.gl) { console.log("NOT on the GPU: " + (i.glWhy || "(this page does not say why)")); return i.glWhy === "no WebGL2 in a worker" ? 2 : 1; }
    // Where the live screen is, and a drag on it.
    // The renderer asks for the GPU before the page has made the screen: wait for it.
    let at = null;
    for (let k = 0; k < 120 && !at; k++) { if (k) await page.waitForTimeout(500); for (const f of page.frames()) {
      const r = await f.evaluate(() => {
        let el = null;
        const walk = (n) => { for (const e of n.querySelectorAll("*")) { if (e.localName === "canvas" && e.getBoundingClientRect().width > 100) el = e; if (e.shadowRoot) walk(e.shadowRoot); } };
        walk(document);
        const b = el?.getBoundingClientRect();
        return b && { x: b.x + b.width / 2, y: b.y + b.height * 0.7 };
      }).catch(() => null);
      if (r) { const o = f === page.mainFrame() ? { x: 0, y: 0 } : await (await f.frameElement()).boundingBox(); at = { x: o.x + r.x, y: o.y + r.y }; }
    } }
    if (!at) { console.log("could not tell: no live screen on this page"); return 2; }
    await page.waitForTimeout(2000);
    const count = async () => (await Promise.all(page.frames().map((f) => f.evaluate(() => window.__glPictures).catch(() => 0)))).reduce((a, b) => a + (b || 0), 0);
    const before = await count();
    await page.mouse.move(at.x, at.y); await page.mouse.down();
    for (let k = 1; k <= 30; k++) { await page.mouse.move(at.x, at.y - k * 5); await page.waitForTimeout(16); }
    await page.mouse.up(); await page.waitForTimeout(1500);
    const n = (await count()) - before;
    console.log(n > 0 ? `on the GPU: ${n} pictures in a drag` : "the GPU pipeline is armed, but no picture came");
    return n > 0 ? 0 : 1;
  } finally { await browser.close(); }
})().then((c) => process.exit(c), (e) => { console.error(e); process.exit(2); });
