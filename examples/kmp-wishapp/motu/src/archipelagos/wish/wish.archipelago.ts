// SURVEY of one wish's screen (WishScreen, upstream/app/src/main/java/…/ui/screens/wish/WishScreen.kt):
//
//   region     what the screen says of a wish and lets one do with it.                                  stated (the app)
//   tags       WishTags — SHOWS its labels, ACTS (a label's sheet, add one): an island.                  stated
//   link       LinkRow — SHOWS a link, ACTS (open it, its menu): an island; the screen draws one each.   stated
//   actions    WishActions — ACTS (open the link, it came true, want it again): an island.               stated
//   host       WishRoot — motu's (motu/android/app/Roots.kt), after WishSheetBody and BottomActions.      inferred
//   title, comment, photos
//              edited in place through the app's WishEditor: not values an island could be seeded with.  stated
//   tags, shownTagId, link, hasLink, isCompleted
//              HOST-FED: WishViewModel's wish, read again from the shared repository after every change.  stated
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { ProducedWishKeys, WishRegion } from './wish.region';

export const wishArchipelago = archipelago<WishRegion, ElementTypes, ProducedWishKeys>()(
  {
    id: 'wish',
    root: nativeRoot({ platform: 'android', target: 'dev.motu.android.RootsKt.WishRoot' }),
    slots: { tags: 'tags', link: 'link', actions: 'actions' },
    islands: [
      { slot: 'tags', element: 'x-wish-tags', bind: ['tags', 'shownTagId'] },
      { slot: 'link', element: 'x-wish-link', bind: ['link'] },
      { slot: 'actions', element: 'x-wish-actions', bind: ['hasLink', 'isCompleted'] },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
