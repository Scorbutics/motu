// SURVEY of the new look's list (WishListScreen, upstream/app/src/main/java/…/ui/screens/wishlist/WishListScreen.kt):
//
//   region     the list of wishes and the dock over it: what a first launch opens on.                   stated (the app)
//   card, row  WishCard, WishRow — SHOW one wish, as the grid's paper card or the list's row (the        stated
//              header's menu switches between them); ACT (open, select). Both are drawn here.
//   dock       FloatingDock — SHOWS where the list stands and ACTS (wishes, came true, labels, +).       stated
//   host       WishesRoot — motu's (motu/android/app/Roots.kt): the screen takes ViewModels, not places.  inferred
//   header     WishListHeader, the sheets and the tour stay the app's, seen in the screen `app`.         default
//   wish, tab, doneCount
//              HOST-FED: every tap goes to WishListViewModel, which answers with the next state; no       stated
//              component holds a value another reads, so nothing here is produced by an island.
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { ProducedWishesKeys, WishesRegion } from './wishes.region';

export const wishesArchipelago = archipelago<WishesRegion, ElementTypes, ProducedWishesKeys>()(
  {
    id: 'wishes',
    root: nativeRoot({ platform: 'android', target: 'dev.motu.android.RootsKt.WishesRoot' }),
    slots: { card: 'card', row: 'row', dock: 'dock' },
    islands: [
      { slot: 'card', element: 'x-wish-card', bind: [{ model: 'wish' }] },
      { slot: 'row', element: 'x-wish-row', bind: [{ model: 'wish' }] },
      { slot: 'dock', element: 'x-floating-dock', bind: [{ selected: 'tab' }, 'doneCount'] },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
