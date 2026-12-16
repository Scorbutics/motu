// Lagoon overrides for the iOS example. Everything a native island needs is in the renderer (motu/ios)
// and in the region's evidence; what is set here is where each region STARTS.
import type { LagoonOverrides } from '@motujs/react';
import { balancesArchipelago } from '../../../src/archipelagos/balances/balances.archipelago';
import { expenses, members } from '../../../src/shared/sample';

// The balances screen starts where BalancesHost does on a first launch: the sample group, nobody "me".
export const regions: LagoonOverrides['regions'] = {
  [balancesArchipelago.id]: { seed: { members, expenses, me: null } },
};
