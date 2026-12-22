// Lagoon EVIDENCE for wish-tags: a wish's labels: the one shown on its card is filled with its colour.
import type { Scenario } from '@motujs/runtime/mock';
import { coffeeMachine } from '../shared/demo';

const { tags } = coffeeMachine;

export const scenarios: Scenario[] = [
  { name: 'two labels, the first on the card', seed: { tags, shownTagId: 'home' } },
  { name: 'the other on the card', seed: { tags, shownTagId: 'electronics' } },
  { name: 'no labels', seed: { tags: [], shownTagId: null } },
];
