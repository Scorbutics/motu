// Lagoon EVIDENCE for balance-list: the sample weekend, the same as Ben sees it, and a group with
// nothing spent (everyone even).
import type { Scenario } from '@motujs/runtime/mock';
import { expenses, members } from '../shared/sample';

export const scenarios: Scenario[] = [
  { name: 'the sample weekend', seed: { members, expenses } },
  { name: 'as Ben', seed: { members, expenses, me: 'ben' } },
  { name: 'nothing spent', seed: { members, expenses: [] } },
];
