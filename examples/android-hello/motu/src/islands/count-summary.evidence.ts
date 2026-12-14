// Lagoon EVIDENCE for count-summary: the empty state has its own line, any other count does not.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'nothing counted yet', seed: { count: 0 } },
  { name: 'three counted', seed: { count: 3 } },
];
