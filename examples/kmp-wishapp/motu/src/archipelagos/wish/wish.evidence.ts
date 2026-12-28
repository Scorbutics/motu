// One wish's FLOWS. Everything is host-fed: WishViewModel changes the wish in the shared module's repository
// and reads it again.
import type { RegionScenario } from '@motujs/runtime/mock';
import { headphones } from '../../shared/demo';

export const scenarios: RegionScenario[] = [
  {
    name: 'each slot renders its own island',
    steps: [{ expectRender: { tags: 'Home', link: 'example.com/coffee-machine', actions: 'It came true' } }],
  },
  {
    name: 'a wish that came true can be wanted again',
    steps: [{ provide: { isCompleted: true }, expectRender: { actions: { text: 'Want it again', notText: 'It came true' } } }],
  },
  {
    name: 'a link added to a wish can be opened',
    seed: { hasLink: false },
    steps: [
      { expectRender: { actions: { notText: 'Open link' } } },
      { provide: { hasLink: true }, expectRender: { actions: 'Open link' } },
    ],
  },
  {
    name: 'another wish brings its labels and its link',
    steps: [
      { provide: { tags: headphones.tags, shownTagId: 'electronics', link: headphones.links[1] }, expectRender: { tags: { text: 'Electronics', notText: 'Home' }, link: 'example.org' } },
    ],
  },
];
