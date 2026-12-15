// Lagoon EVIDENCE for group-summary: the sample group (the app's first launch), seen by nobody yet,
// by the one the group owes most, and by one who owes.
import type { Scenario } from '@motujs/runtime/mock';
import { expenses, groupName, members } from '../shared/sample';

const group = { groupName, members, expenses };
export const scenarios: Scenario[] = [
  { name: 'nobody picked yet', seed: { ...group } },
  { name: 'Ana is owed', seed: { ...group, me: 'ana' } },
  { name: 'Dev owes', seed: { ...group, me: 'dev' } },
];
