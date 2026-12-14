// The counter region's FLOWS. The coupling is one key: `controls` writes `count`, `summary` shows it;
// the host feeds `step`, which only `controls` reads. Every flow ends on what the OTHER island renders,
// so a broken write, a broken bind or a renderer that ignores its seed each fail a step.
import type { RegionScenario } from '@motujs/runtime/mock';

export const scenarios: RegionScenario[] = [
  {
    name: 'each slot renders its own island',
    seed: { count: 2 },
    steps: [{ expectRender: { controls: '2 taps', summary: 'Count: 2', actions: 'History' } }],
  },
  {
    name: 'tapping Add counts in the summary',
    // No seed: the count starts where the host starts it (0, the region's lagoon seed), so the only
    // thing that can move it is the island's own tap — which is what `expect` then proves.
    steps: [
      { expectRender: { summary: 'Nothing counted yet' } },
      { click: 'Add', expect: { count: 1 }, expectRender: { summary: 'Count: 1', controls: '1 tap' } },
      { click: 'Add', expect: { count: 2 }, expectRender: { summary: 'Count: 2', controls: '2 taps' } },
    ],
  },
  {
    name: 'a step from Settings counts by it',
    // The host moves `step` (Settings answered 5); the summary — another island — shows what a tap then adds.
    steps: [
      { provide: { step: 5 }, expectRender: { controls: 'Add 5' } },
      { click: 'Add 5', expect: { count: 5 }, expectRender: { summary: 'Count: 5' } },
    ],
  },
];
