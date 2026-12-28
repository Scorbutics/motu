// Lagoon EVIDENCE for sort-menu: the classic look's sort order, as a first launch has it and with one picked.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'by position', seed: { currentSortMode: 'Default' } },
  { name: 'title A-Z', seed: { currentSortMode: 'TitleAZ' } },
];
