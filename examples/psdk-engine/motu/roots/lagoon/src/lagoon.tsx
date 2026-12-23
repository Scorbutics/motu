// Lagoon overrides for the PSDK engine example: the region starts where MainActivity does, with the
// quadrants at a game's 60 frames a second.
import type { LagoonOverrides } from '@motujs/react';
import { engineArchipelago } from '../../../src/archipelagos/engine/engine.archipelago';

export const regions: LagoonOverrides['regions'] = {
  [engineArchipelago.id]: { seed: { scene: 'quadrants', rate: 60 } },
};
