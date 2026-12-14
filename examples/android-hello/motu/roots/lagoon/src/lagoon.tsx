// Lagoon overrides for the Android example. Everything a native island needs is in the renderer
// (motu/android) and in the region's evidence; nothing is overridden here.
import type { LagoonOverrides } from '@motujs/react';
import { counterArchipelago } from '../../../src/archipelagos/counter/counter.archipelago';

// The region's starting state is the host's: MainActivity starts the count at 0.
export const regions: LagoonOverrides['regions'] = {
  [counterArchipelago.id]: { seed: { count: 0 } },
};
