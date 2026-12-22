// Lagoon EVIDENCE for floating-dock: the new look's dock on each of its places, the last one a label picked from its sheet.
import type { Scenario } from '@motujs/runtime/mock';
import { completedWishes } from '../shared/demo';

const doneCount = completedWishes.length;

export const scenarios: Scenario[] = [
  { name: 'on the wishes', seed: { selected: 'Wishes', doneCount } },
  { name: 'on what came true', seed: { selected: 'Done', doneCount } },
  { name: 'on one label', seed: { selected: { $type: 'Tag', title: 'Electronics', tone: 'BUTTER' }, doneCount } },
  { name: 'nothing came true yet', seed: { selected: 'Wishes', doneCount: 0 } },
];
