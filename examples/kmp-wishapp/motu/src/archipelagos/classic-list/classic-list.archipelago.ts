// SURVEY of the classic list screen (WishListScreen, upstream/app/src/main/java/…/ui/old/screens/wish_list/WishListScreen.kt):
//
//   region     the classic look's list: its wishes, its bottom bar, and the two sheets the bar opens.   stated (the app)
//   wish       WishItemBlock — SHOWS one wish and ACTS (open, select, move): an island. The list          stated
//              draws one per wish; the first is drawn here.
//   tags       TagsSheetContent — ACTS: what the list shows (a label, everything, what came true).        stated
//   sort       SortBottomSheetContent — ACTS: the list's order.                                           stated
//   bar        WishListBottomBar — SHOWS what can be done with what the list shows, and ACTS.             stated
//   host       ClassicListRoot — motu's (motu/android/app/Roots.kt): the screen takes a ViewModel, not    inferred
//              places, and opens the sheets over the list; the root stands them open under it.
//   wishes, wish, tagsWithWishCount, currentWishesCount, completedWishesCount, reorder
//              HOST-FED: WishListViewModel reads them from the shared module's repositories.              stated
//   filter     OWNED by tags: `onNavItemSelected` → WishListViewModel.onNavItemSelected is its writer     stated
//              (Back also returns it to "all": the host's). The bar and the menu itself read it.
//   sort       OWNED by sort: `onSortModeSelected` → onSortModeChanged. The bar reads it.                 stated
//   the bar's own outputs open the sheets, the share menu and a new wish: the app's, no key.             stated
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { ClassicListRegion, ProducedClassicListKeys } from './classic-list.region';

export const classicListArchipelago = archipelago<ClassicListRegion, ElementTypes, ProducedClassicListKeys>()(
  {
    id: 'classic-list',
    root: nativeRoot({ platform: 'android', target: 'dev.motu.android.RootsKt.ClassicListRoot' }),
    slots: { wish: 'wish', tags: 'tags', sort: 'sort', bar: 'bar' },
    islands: [
      { slot: 'wish', element: 'x-wish-item', bind: [{ wishItem: 'wish', reorderButtonState: 'reorder' }] },
      {
        slot: 'tags', element: 'x-tags-menu',
        bind: ['tagsWithWishCount', 'currentWishesCount', 'completedWishesCount', { wishesFilter: 'filter' }],
        writes: { filter: 'filter' },
      },
      { slot: 'sort', element: 'x-sort-menu', bind: [{ currentSortMode: 'sort' }], writes: { sort: 'sort' } },
      { slot: 'bar', element: 'x-list-bar', bind: ['wishes', { wishesFilter: 'filter', sortMode: 'sort', reorderButtonState: 'reorder' }] },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
