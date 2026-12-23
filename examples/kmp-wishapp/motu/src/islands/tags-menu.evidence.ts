// Lagoon EVIDENCE for tags-menu: the classic look's labels menu: the demo's four labels with each way of filtering, and a first launch
// (no labels, so nothing to edit).
import type { Scenario } from '@motujs/runtime/mock';
import { completedWishes, electronics, tagsWithWishCount, wishes, type WishesFilter } from '../shared/demo';

const counts = { tagsWithWishCount, currentWishesCount: wishes.length, completedWishesCount: completedWishes.length };
const byElectronics: WishesFilter = { $type: 'ByTag', tag: electronics };

export const scenarios: Scenario[] = [
  { name: 'every current wish', seed: { ...counts, wishesFilter: 'All' } },
  { name: 'one label picked', seed: { ...counts, wishesFilter: byElectronics } },
  { name: 'the ones that came true', seed: { ...counts, wishesFilter: 'Completed' } },
  { name: 'no labels yet', seed: { tagsWithWishCount: [], currentWishesCount: 0, completedWishesCount: 0, wishesFilter: 'All' } },
];
