// Lagoon EVIDENCE for counter-controls. The states its own text distinguishes: the plural and the
// singular. Counts are plain numbers — the app has no fixtures, and a count needs none.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'nothing counted', seed: { count: 0 } },
  { name: 'one tap', seed: { count: 1 } },
];
