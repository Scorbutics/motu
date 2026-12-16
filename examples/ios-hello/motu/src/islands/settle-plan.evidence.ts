// Lagoon EVIDENCE for settle-plan: the plan for the sample weekend, and a group with nothing to settle.
import type { Scenario } from '@motujs/runtime/mock';
import { expenses, members } from '../shared/sample';

export const scenarios: Scenario[] = [
  { name: 'the sample weekend', seed: { members, expenses } },
  { name: 'nothing to settle', seed: { members, expenses: [] } },
];
