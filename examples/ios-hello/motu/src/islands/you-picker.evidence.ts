// Lagoon EVIDENCE for you-picker: nobody picked yet (a first launch), and Ben picked.
import type { Scenario } from '@motujs/runtime/mock';
import { members } from '../shared/sample';

export const scenarios: Scenario[] = [
  { name: 'nobody yet', seed: { members } },
  { name: 'Ben picked', seed: { members, me: 'ben' } },
];
