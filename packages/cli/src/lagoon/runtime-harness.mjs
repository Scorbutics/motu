// Runtime lagoon check, run in-process under happy-dom (no browser download, no vite). It mounts ONE
// island by tag against MockTransport fixtures and reports whether it produced a non-empty shadow DOM.
// Run via `node --import tsx runtime-harness.mjs <tag> <fixturesPath> <fit> [mode]`; prints a single
// JSON line. mode 'mount' (default) = the render/remount check; mode 'differentiate' = mount once per
// declared `scenario` seed and report whether distinct inputs produced distinct output (data-flow).
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import * as React from 'react';
import { stringifyEvidence } from '../lib/evidence-json.mjs';
import { installIslandRender } from '../lib/island-render.mjs';
import { judgeRenders } from '../lib/data-flow.mjs';

/**
 * GENERATED IDS ARE MEANT TO DIFFER between mounts. React's `useId` counter is module state and Radix
 * builds `aria-controls` from it, so comparing raw HTML across two mounts compares a counter: the
 * browser reloads and the counter resets (pass), node reuses the registry (fail). Neither was testing
 * what `remount-stable` claims, and the failure it printed — "likely accidental module-level state" —
 * named the one thing that was not the cause.
 */
function withoutGeneratedIds(html) {
  return String(html)
    .replace(/(_r_|:r|«r)[0-9a-z]+(_|:|»)/gi, '<id>')
    .replace(/\bradix-[\w:-]+/gi, 'radix-<id>');
}

async function main() {
  const [, , tag, fixturesPath, fit = 'native', mode = 'mount'] = process.argv;

  // 'scenarios' mode: print the fixtures' declared scenarios as JSON and exit BEFORE importing the DOM
  // or the element registry (which may pull in vite-only `?raw` imports). Lets the plain-node verify
  // CLI read scenarios without a happy-dom mount.
  // 'recipes' mode: the native states' RECIPES (screens.evidence.ts `recipes`): how each snapshot is reached.
  if (mode === 'recipes') {
    let recipes = {};
    try {
      recipes = (await import(fixturesPath)).recipes ?? {};
    } catch (err) {
      process.stderr.write(`harness: could not load recipes ${fixturesPath}: ${err?.message}\n`);
      process.exit(3);
    }
    process.stdout.write(JSON.stringify({ recipes }) + '\n');
    process.exit(0);
  }
  if (mode === 'scenarios') {
    let scenarios = [];
    if (fixturesPath) {
      try {
        const mod = await import(fixturesPath);
        scenarios = mod.scenarios ?? [];
      } catch (err) {
        process.stderr.write(`harness: could not load scenarios ${fixturesPath}: ${err?.message}\n`);
      }
    }
    // stringifyEvidence, not JSON.stringify: a Date in a seed has to reach the CLI as a Date.
    // See lib/evidence-json.mjs — this hop silently flattened them for as long as it existed.
    process.stdout.write(stringifyEvidence({ scenarios }) + '\n');
    process.exit(0);
  }

  // 'catalogue' mode: resolve a catalogue region's declared members against the app's own capture.
  // Runs here rather than in the CLI for one reason: `@motujs/core` is TS source, so `checkCatalogue`
  // is importable under tsx and nowhere else — and a second copy of that set arithmetic in the CLI
  // would drift from the one the framework actually ships.
  if (mode === 'catalogue') {
    const declared = JSON.parse(process.env.MOTU_CATALOGUE_DECLARED ?? '[]');
    try {
      const { capture } = await import(fixturesPath);
      if (!capture) {
        process.stdout.write(JSON.stringify({ error: 'no `capture` export' }) + '\n');
        process.exit(0);
      }
      const { checkCatalogue } = await import('@motujs/core');
      const present = (typeof capture.present === 'function' ? capture.present() : capture.present) ?? [];
      const universe = typeof capture.universe === 'function' ? capture.universe() : capture.universe;
      process.stdout.write(JSON.stringify({ report: checkCatalogue({ declared, universe, present }), present: present.length }) + '\n');
    } catch (err) {
      process.stdout.write(JSON.stringify({ error: err?.message ?? String(err) }) + '\n');
    }
    process.exit(0);
  }

  GlobalRegistrator.register();
  // The islands rely on the JSX transform and never `import React`. tsx/esbuild compiles the classic
  // runtime (React.createElement) here, so expose React as a free global for the island modules.
  globalThis.React = React;

  // Diagnostics: any console.error the island emits (incl. React warnings) or unhandled rejection.
  const diagnostics = [];
  const realConsoleError = console.error.bind(console);
  console.error = (...args) => {
    diagnostics.push('console.error: ' + args.map((a) => (a instanceof Error ? a.message : String(a))).join(' '));
  };
  process.on('unhandledRejection', (reason) => {
    diagnostics.push('unhandledrejection: ' + String(reason instanceof Error ? reason.stack || reason.message : reason));
  });

  // Imported AFTER the DOM globals exist so custom elements / shadow roots / constructable stylesheets
  // resolve against happy-dom.
  const { configure } = await import('@motujs/runtime');
  const { MockTransport } = await import('@motujs/runtime/mock');
  const { defineLagoon } = await import('@motujs/react');
  // Import the app barrel by resolved path (from motu.config.json), not by a hardcoded package name,
  // so the harness works for any project layout.
  const { pathToFileURL } = await import('node:url');
  const { paths } = await import('../lib/util.mjs');
  const { ELEMENT_REGISTRY } = await import(pathToFileURL(paths.barrel).href);

  let fixtures = [];
  let roles = [];
  let scenarios = [];
  if (fixturesPath) {
    try {
      const mod = await import(fixturesPath);
      fixtures = mod.fixtures ?? [];
      roles = mod.roles ?? [];
      scenarios = mod.scenarios ?? [];
    } catch (err) {
      // Missing/broken fixtures shouldn't crash the mount; the default render doesn't need them.
      process.stderr.write(`harness: could not load fixtures ${fixturesPath}: ${err?.message}\n`);
    }
  }

  configure(new MockTransport(fixtures, roles));

  const mountOne = (seed = { criteria: {} }) => {
    const node = defineLagoon({ kind: 'island', tag, fit }, { elements: ELEMENT_REGISTRY, seed });
    document.body.appendChild(node);
    return node;
  };

  // The lagoon wraps every island target in a one-island <motu-archipelago> that owns the shadow
  // boundary; the island renders LIGHT inside it, so pierce the archipelago shadow to find the tag and
  // read its light DOM (a standalone island would instead have its own shadowRoot).
  const findIsland = () => {
    let node = document.querySelector(tag);
    if (!node) {
      for (const arch of document.querySelectorAll('motu-archipelago')) {
        const hit = arch.shadowRoot && arch.shadowRoot.querySelector(tag);
        if (hit) {
          node = hit;
          break;
        }
      }
    }
    return node;
  };
  // The same reading of "what the island rendered" as the browser lane: its own DOM plus what its own
  // mount portaled to <body> (lib/island-render.mjs) — so `--fast` and the browser agree on a dialog.
  installIslandRender(window);
  const rendered = (node) => window.__motuRendered(node);

  // DIFFERENTIATION mode: mount once per declared scenario seed and diff the rendered output. Distinct
  // inputs producing distinct output prove data flows criteria -> contract -> render (not just wiring).
  if (mode === 'differentiate') {
    const result = { differentiates: null, scenarioCount: scenarios.length, diagnostics };
    if (scenarios.length >= 2) {
      const outputs = [];
      const portals = [];
      for (const scenario of scenarios) {
        document.body.innerHTML = '';
        const mounted = mountOne(scenario.seed ?? {});
        await new Promise((r) => setTimeout(r, 80));
        // `afterMount`: provided once the island is up, as the browser lane does.
        if (scenario.afterMount && typeof mounted?.provide === 'function') {
          for (const [k, v] of Object.entries(scenario.afterMount)) mounted.provide(k, v);
          await new Promise((r) => setTimeout(r, 80));
        }
        const island = findIsland();
        outputs.push(rendered(island));
        portals.push(island ? window.__motuPortals(island).length : 0);
      }
      result.portals = portals;
      // The same judgement as the browser lane (lib/data-flow.mjs): every scenario rendered something
      // or DECLARED it would not (`blank`), and not every output is identical.
      Object.assign(result, judgeRenders(outputs, scenarios));
      // WHICH scenarios collide, not just whether any two do. `size > 1` passes a set where two of
      // three render identically, while the report says "distinct inputs produce distinct output" —
      // claiming more than it tested, and leaving one scenario that is fake evidence by the project's
      // own definition. Named here so the caller can say so.
      result.distinctOutputs = new Set(outputs).size;
    }
    console.error = realConsoleError;
    process.stdout.write(JSON.stringify(result) + '\n');
    process.exit(0);
  }

  const el = mountOne();

  // Let the custom-element upgrade + React render flush.
  await new Promise((r) => setTimeout(r, 60));

  const island = findIsland();
  const renderedHtml = rendered(island);
  const ok = Boolean(island) && renderedHtml.trim().length > 0;

  // Re-mount identical: dispose this element and mount a fresh one, diff the rendered output.
  //
  // BOTH RENDERS MUST BE SETTLED, or this compares a finished render against a half-finished one. The
  // first mount had 60ms plus whatever the module graph took; the second got a flat 60ms, so any
  // island that loads asynchronously "changed on remount" — reported as accidental module-level state,
  // which is a specific and alarming accusation to make on a timing artefact.
  let remountIdentical = null;
  if (ok) {
    document.body.removeChild(el); // disconnectedCallback -> __motuDispose
    mountOne();
    let previous = null;
    let stable = 0;
    const deadline = Date.now() + 2000;
    for (;;) {
      await new Promise((r) => setTimeout(r, 60));
      const now = rendered(findIsland());
      stable = now === previous ? stable + 1 : 0;
      previous = now;
      if (stable >= 2 || Date.now() > deadline) break;
    }
    remountIdentical = withoutGeneratedIds(previous) === withoutGeneratedIds(renderedHtml);
  }

  console.error = realConsoleError;

  process.stdout.write(
    JSON.stringify({
      ok,
      fit,
      mounted: Boolean(island),
      shadowLength: renderedHtml.length,
      diagnostics,
      remountIdentical,
      portals: island ? window.__motuPortals(island).length : 0,
    }) + '\n',
  );
  process.exit(0);
}

main().catch((err) => {
  process.stderr.write(`harness-fatal: ${err?.stack || err}\n`);
  process.exit(3);
});
