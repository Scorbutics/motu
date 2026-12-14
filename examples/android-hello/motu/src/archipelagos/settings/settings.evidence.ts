// The settings region's FLOWS. One island, and it is stateless: its choice only moves when its
// `step` output reaches the key and the key comes back to it — so asserting what it then shows
// proves the round trip, not the tap.
import type { RegionScenario } from '@motujs/runtime/mock';

export const scenarios: RegionScenario[] = [
  {
    name: 'choosing a step selects it',
    // No seed: the step starts where SettingsActivity starts it (1, the region's lagoon seed), so only
    // the island's own tap can move it.
    steps: [
      { expectRender: { picker: '1 selected' } },
      { click: '5', expect: { step: 5 }, expectRender: { picker: '5 selected' } },
    ],
  },
];
