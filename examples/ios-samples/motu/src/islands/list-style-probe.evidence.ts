// Lagoon EVIDENCE for list-style-probe: the same list in each style.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'the default style', seed: { style: '' } },
  { name: 'plain', seed: { style: 'plain' } },
  { name: 'grouped', seed: { style: 'grouped' } },
  { name: 'inset', seed: { style: 'inset' } },
  { name: 'inset grouped', seed: { style: 'insetGrouped' } },
  { name: 'sidebar', seed: { style: 'sidebar' } },
];
