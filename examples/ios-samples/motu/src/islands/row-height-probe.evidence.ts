// Lagoon EVIDENCE for row-height-probe: rows of known contents, and what the list keeps around them.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'shapes', seed: { rows: 'shapes' } },
  { name: 'shapes, plain', seed: { rows: 'shapes', plain: true } },
  { name: 'texts', seed: { rows: 'texts' } },
  { name: 'links', seed: { rows: 'links' } },
  { name: 'controls', seed: { rows: 'controls' } },
];
