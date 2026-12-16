// Lagoon EVIDENCE for checklist: the office's form, and a form with nothing on it.
import type { Scenario } from '@motujs/runtime/mock';
import { checklist } from '../shared/round';

export const scenarios: Scenario[] = [
  { name: "the office's form", seed: { items: checklist } },
  { name: 'no items', seed: { items: [] } },
];
