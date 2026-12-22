// Lagoon EVIDENCE for scroll-edge-probe: its content at both ends.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'content under the bottom edge', seed: { scrolled: false } },
  { name: 'scrolled to the end', seed: { scrolled: true } },
];
