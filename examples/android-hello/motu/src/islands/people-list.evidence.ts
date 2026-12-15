// Lagoon EVIDENCE for people-list: the sample group before anyone is picked, and with Ben as "me".
import type { Scenario } from '@motujs/runtime/mock';
import { members } from '../shared/sample';

export const scenarios: Scenario[] = [
  { name: 'nobody picked', seed: { members } },
  { name: 'Ben is me', seed: { members, me: 'ben' } },
];
