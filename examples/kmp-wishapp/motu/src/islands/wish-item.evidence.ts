// Lagoon EVIDENCE for wish-item: one wish of the classic list, in each state the list draws it in.
import type { Scenario } from '@motujs/runtime/mock';
import { coffeeMachine, headphones, smartSpeaker } from '../shared/demo';

export const scenarios: Scenario[] = [
  { name: 'a wish with links and a label', seed: { wishItem: headphones } },
  { name: 'two labels, selected', seed: { wishItem: coffeeMachine, isSelected: true } },
  { name: 'being reordered', seed: { wishItem: headphones, reorderButtonState: { $type: 'Visible', isEnabled: true } } },
  { name: 'came true', seed: { wishItem: smartSpeaker } },
];
