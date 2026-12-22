// Lagoon EVIDENCE for wish-card: a wish as the new look's paper card.
import type { Scenario } from '@motujs/runtime/mock';
import { coffeeMachineCard, coffeeMachineInHome, headphonesCard, smartSpeakerCard } from '../shared/new-look';

export const scenarios: Scenario[] = [
  { name: 'a wish with links and a label', seed: { model: headphonesCard } },
  { name: 'two labels', seed: { model: coffeeMachineCard } },
  { name: 'in the list of one label', seed: { model: coffeeMachineInHome } },
  { name: 'came true', seed: { model: smartSpeakerCard } },
  { name: 'selected', seed: { model: headphonesCard, selection: 'SELECTED' } },
];
