// Lagoon EVIDENCE for expense-list: the sample group's expenses, Ben's part of them, and a group
// with nothing spent yet.
import type { Scenario } from '@motujs/runtime/mock';
import { expenses, members } from '../shared/sample';

export const scenarios: Scenario[] = [
  { name: 'the whole group', seed: { members, expenses } },
  { name: "Ben's part", seed: { members, expenses, filter: 'ben' } },
  { name: 'nothing yet', seed: { members, expenses: [] } },
];
