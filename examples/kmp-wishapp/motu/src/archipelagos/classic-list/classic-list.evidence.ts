// The classic list's FLOWS. The couplings are `filter` (the labels menu writes it) and `sort` (the sort order
// writes it): the bottom bar reads both, offering to share only what is still wished, and to reorder only what
// stands in its own order. Data is the app's demo (src/shared/demo.ts).
import type { RegionScenario } from '@motujs/runtime/mock';
import { books, coffeeMachine, smartSpeaker } from '../../shared/demo';

export const scenarios: RegionScenario[] = [
  {
    name: 'each slot renders its own island',
    steps: [{ expectRender: { wish: 'Wireless headphones', tags: 'Current wishes', sort: 'Newest first', bar: 'Share wishes' } }],
  },
  {
    name: 'what came true is not shared',
    steps: [
      { click: 'Completed wishes', expect: { filter: 'Completed' }, expectRender: { bar: { notText: 'Share wishes' } } },
      { click: 'Current wishes', expect: { filter: 'All' }, expectRender: { bar: 'Share wishes' } },
    ],
  },
  {
    // The bar answers an order by tinting its icon: a picture, not text, so the step ends on the key.
    name: 'picking an order moves the region',
    steps: [
      { click: 'Title A-Z', expect: { sort: 'TitleAZ' } },
      { click: 'Newest first', expect: { sort: 'CreatedDateNewest' } },
    ],
  },
  {
    // A class of a sealed type, there and back: the app's WishesFilter.ByTag, holding the shared module's TagEntity.
    name: 'picking a label filters by it',
    steps: [{ click: 'Books', expect: { filter: { $type: 'ByTag', tag: books } } }],
  },
  {
    name: 'the host shows another wish',
    steps: [
      { provide: { wish: coffeeMachine }, expectRender: { wish: 'Espresso machine with a milk frother' } },
      { provide: { wish: smartSpeaker }, expectRender: { wish: 'Smart speaker' } },
    ],
  },
];
