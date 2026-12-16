// Lagoon EVIDENCE for tilt: the first site's expected tilt, before a reading, level, and off.
import type { Scenario } from '@motujs/runtime/mock';
import { inspectionOf, sites } from '../shared/round';

const { expected } = inspectionOf(sites[0]);

export const scenarios: Scenario[] = [
  { name: 'waiting for a reading', seed: { expected } },
  { name: 'within tolerance', seed: { expected, angle: expected - 1 } },
  { name: 'out of tolerance', seed: { expected, angle: expected + 8 } },
];
