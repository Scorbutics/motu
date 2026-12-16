// Lagoon EVIDENCE for site-info: the first site of today's round, and one that was never inspected.
import type { Scenario } from '@motujs/runtime/mock';
import { inspectionOf, sites } from '../shared/round';

const site = (i: number) => {
  const { name, address, reference, lastInspected } = inspectionOf(sites[i]);
  return { name, address, reference, lastInspected };
};

export const scenarios: Scenario[] = [
  { name: 'inspected before', seed: site(0) },
  { name: 'never inspected', seed: site(1) },
];
