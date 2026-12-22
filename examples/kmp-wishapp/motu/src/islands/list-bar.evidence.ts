// Lagoon EVIDENCE for list-bar: the classic look's bottom bar: everything it offers over the current wishes, reordering off once the
// list is sorted, no sharing of what came true, and only the menu and + with nothing to list.
import type { Scenario } from '@motujs/runtime/mock';
import { completedWishes, wishes } from '../shared/demo';

const canReorder = { $type: 'Visible', isEnabled: false };

export const scenarios: Scenario[] = [
  { name: 'current wishes', seed: { wishes, reorderButtonState: canReorder } },
  { name: 'sorted by title', seed: { wishes, sortMode: 'TitleAZ', reorderButtonState: canReorder } },
  { name: 'the ones that came true', seed: { wishes: completedWishes, wishesFilter: 'Completed' } },
  { name: 'nothing wished yet', seed: { wishes: [], wishesFilter: 'All', reorderButtonState: 'Hidden' } },
];
