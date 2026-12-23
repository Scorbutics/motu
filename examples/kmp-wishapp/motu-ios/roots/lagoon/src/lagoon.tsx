// Lagoon overrides: none. The app renders from its own database; the renderer is motu-ios/linux.
import type { LagoonOverrides } from '@motujs/react';

export const regions: LagoonOverrides['regions'] = {};

export { SCREENS as screens } from '../../../src/screens/screens';
