// Lagoon EVIDENCE for wish-actions: what can be done with a wish: open its link and say it came true, or want it again once it has.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'a wish with a link', seed: { isCompleted: false, hasLink: true } },
  { name: 'a wish without one', seed: { isCompleted: false, hasLink: false } },
  { name: 'it came true', seed: { isCompleted: true, hasLink: true } },
];
