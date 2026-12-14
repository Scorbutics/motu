// Lagoon EVIDENCE for tap-history: nothing yet, and counts reached with the app's own steps (1, 2, 5).
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'no taps yet', seed: { totals: [] } },
  { name: 'three taps', seed: { totals: [1, 3, 8] } },
];
