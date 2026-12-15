// Lagoon EVIDENCE for split-preview: what is still missing, an even split, and one whose cents do
// not divide (the first in the group's order take the extra cent).
import type { Scenario } from '@motujs/runtime/mock';
import { members, startDraft } from '../shared/sample';

export const scenarios: Scenario[] = [
  { name: 'what is missing', seed: { members, draft: startDraft } },
  { name: 'four ways', seed: { members, draft: { ...startDraft, title: 'Taxi to the airport', amount: '32.40', paidBy: 'chloe' } } },
  { name: 'uneven cents', seed: { members, draft: { title: 'Sardines', amount: '10', paidBy: 'ana', shares: ['ana', 'ben', 'dev'] } } },
];
