// Lagoon EVIDENCE for wish-row: the same wish as the row the new look draws when it shows wishes as a list.
import type { Scenario } from '@motujs/runtime/mock';
import { coffeeMachineCard, headphonesCard, smartSpeakerCard } from '../shared/new-look';

export const scenarios: Scenario[] = [
  { name: 'a wish with links and a label', seed: { model: headphonesCard } },
  { name: 'two labels', seed: { model: coffeeMachineCard } },
  { name: 'came true', seed: { model: smartSpeakerCard } },
];
