// Lagoon overrides for WishApp. Everything a native island needs is in the renderer (motu/android) and in
// the regions' evidence; what is set here is where each region STARTS: the app's own demo data.
import type { LagoonOverrides } from '@motujs/react';
import { classicListArchipelago } from '../../../src/archipelagos/classic-list/classic-list.archipelago';
import { wishArchipelago } from '../../../src/archipelagos/wish/wish.archipelago';
import { wishesArchipelago } from '../../../src/archipelagos/wishes/wishes.archipelago';
import { coffeeMachine, completedWishes, headphones, tagsWithWishCount, wishes } from '../../../src/shared/demo';
import { headphonesCard } from '../../../src/shared/new-look';

export const regions: LagoonOverrides['regions'] = {
  [wishesArchipelago.id]: { seed: { wish: headphonesCard, tab: 'Wishes', doneCount: completedWishes.length } },
  // The coffee machine: two labels and a link.
  [wishArchipelago.id]: {
    seed: { tags: coffeeMachine.tags, shownTagId: 'home', link: coffeeMachine.links[0], hasLink: true, isCompleted: false },
  },
  // Every current wish, in the order they were put in; reordering offered and off.
  [classicListArchipelago.id]: {
    seed: {
      wishes, wish: headphones, tagsWithWishCount, currentWishesCount: wishes.length, completedWishesCount: completedWishes.length,
      reorder: { $type: 'Visible', isEnabled: false }, filter: 'All', sort: 'Default',
    },
  },
};

// The app's screens (src/screens/screens.ts): the gallery reads them from this module.
export { SCREENS as screens } from '../../../src/screens/screens';
