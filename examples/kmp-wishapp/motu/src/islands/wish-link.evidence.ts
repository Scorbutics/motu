// Lagoon EVIDENCE for wish-link: one link of a wish: its site, then its address.
import type { Scenario } from '@motujs/runtime/mock';
import { coffeeMachine, headphones } from '../shared/demo';

export const scenarios: Scenario[] = [
  { name: 'the only link', seed: { link: coffeeMachine.links[0] } },
  { name: 'another site', seed: { link: headphones.links[1] } },
];
