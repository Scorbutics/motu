// Lagoon EVIDENCE for settle-plan: the payments that settle the sample weekend, and a group that is
// already even.
import type { Scenario } from '@motujs/runtime/mock';
import { expenses, members } from '../shared/sample';

export const scenarios: Scenario[] = [
  { name: 'the sample weekend', seed: { members, expenses } },
  { name: 'already settled', seed: { members, expenses: [] } },
];
