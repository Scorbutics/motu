// THE SCREENS' EVIDENCE, for the lagoon: what `src/screens/screens.evidence.ts` declares, read here in node
// (as `motu screen verify` and `motu renderer reach` read it) and baked into the build as
// `__MOTU_SCREEN_EVIDENCE__`, so the dock lists each screen's flows and the recipes around its state.
//
// A recipe goes in WITHOUT its params: they can be paths on this computer (a game archive to import), and
// a published lagoon is reachable by anyone. The page plays a recipe by asking the renderer hub, which
// reads the params in the project itself (`/__hub/play`).
import { existsSync } from 'node:fs';
import { declaredScreens } from './screens.mjs';
import { readRecipes } from './recipes.mjs';
import { readScenarios } from '../commands/verify/island-runtime.mjs';
import { screenFlowsFile } from '../commands/verify/screens-runtime.mjs';

/** A recipe step as the dock lists it: the verb, never its params. */
export function stepSummary(step) {
  if (step.fire) return { verb: 'fire', name: step.fire.action, expects: Object.keys(step.expect ?? {}) };
  if (step.advance !== undefined) return { verb: 'advance', name: String(step.advance), expects: Object.keys(step.expect ?? {}) };
  return { verb: 'read', name: '', expects: Object.keys(step.expect ?? {}) };
}

/**
 * { flows: { '<screen id>': [{ name, world?, steps }] }, recipes: [{ name, from, enter, steps, screens }] }
 * — `screens`: the screens that open on that recipe's snapshot. Null when the project declares no screens.
 */
export function screenEvidence() {
  let declared;
  try { declared = declaredScreens(); } catch { return null; }
  if (!declared?.screens?.length) return null;
  const file = screenFlowsFile();
  if (!existsSync(file)) return { flows: {}, recipes: [] };
  const flows = {};
  try {
    for (const f of readScenarios(file)) {
      if (!f?.screen) continue;
      (flows[f.screen] ??= []).push({ name: f.name ?? `flow ${(flows[f.screen]?.length ?? 0) + 1}`, ...(f.world ? { world: f.world } : {}), steps: f.steps ?? [] });
    }
  } catch { /* no flows readable: the screens still open, and `motu screen verify` says why */ }
  let recipes = [];
  try {
    recipes = readRecipes(file).map((r) => ({
      name: r.name,
      from: r.from,
      enter: r.enter.state,
      steps: r.steps.map(stepSummary),
      screens: declared.screens.filter((s) => s.native && s.snapshot === r.name).map((s) => s.id),
    }));
  } catch { /* unreadable recipes: `motu renderer states` says why */ }
  return { flows, recipes, snapshots: Object.fromEntries(declared.screens.filter((s) => s.native).map((s) => [s.id, s.snapshot ?? null])) };
}
