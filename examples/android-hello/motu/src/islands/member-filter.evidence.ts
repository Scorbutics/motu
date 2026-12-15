// Lagoon EVIDENCE for member-filter: everyone, and one of the sample group picked.
import type { Scenario } from '@motujs/runtime/mock';
import { members } from '../shared/sample';

export const scenarios: Scenario[] = [
  { name: 'everyone', seed: { members } },
  { name: 'Ben picked', seed: { members, selected: 'ben' } },
];
