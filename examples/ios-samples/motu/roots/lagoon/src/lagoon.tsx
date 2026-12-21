// Lagoon overrides for the samples: none. Every island renders from its evidence and its contract's
// defaults; the renderer is motu/ios (or motu/linux, off a Mac).
import type { LagoonOverrides } from '@motujs/react';

export const regions: LagoonOverrides['regions'] = {};

// The apps' screens (src/screens/screens.ts): each sample app on the phone, used live.
export { SCREENS as screens } from '../../../src/screens/screens';
