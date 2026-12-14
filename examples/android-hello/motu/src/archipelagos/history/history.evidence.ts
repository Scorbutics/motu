// The history region's FLOWS. Its one island only reads, so the host drives it: what MainActivity
// hands over is what the list shows, newest first, with what each tap added.
import type { RegionScenario } from '@motujs/runtime/mock';

export const scenarios: RegionScenario[] = [
  {
    name: 'the counts handed over are listed',
    steps: [
      { expectRender: { history: 'No taps yet' } },
      { provide: { totals: [1, 3, 8] }, expectRender: { history: '+5 → 8' } },
    ],
  },
];
