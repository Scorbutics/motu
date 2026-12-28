// Lagoon EVIDENCE for engine-screen: the two scenes engine.rb draws, at a game's 60 frames a second.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'quadrants', seed: { scene: 'quadrants', rate: 60 } },
  { name: 'bounce', seed: { scene: 'bounce', rate: 60 } },
];
