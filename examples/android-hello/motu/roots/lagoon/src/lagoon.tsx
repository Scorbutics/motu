// Lagoon overrides for the Android example. Everything a native island needs is in the renderer
// (motu/android) and in the region's evidence; nothing is overridden here.
import type { LagoonOverrides } from '@motujs/react';
import { counterArchipelago } from '../../../src/archipelagos/counter/counter.archipelago';
import { historyArchipelago } from '../../../src/archipelagos/history/history.archipelago';
import { settingsArchipelago } from '../../../src/archipelagos/settings/settings.archipelago';

// Each region starts where its Activity does on a first launch: CounterStore's count 0,
// SettingsActivity's `getIntExtra(EXTRA_STEP, 1)`, HistoryActivity's `.orEmpty()`.
export const regions: LagoonOverrides['regions'] = {
  [counterArchipelago.id]: { seed: { count: 0 } }, // step: unset, so CounterControls' own default (1) applies
  [settingsArchipelago.id]: { seed: { step: 1 } },
  [historyArchipelago.id]: { seed: { totals: [] } },
};

// The app's screens (src/screens/screens.ts): the gallery reads them from this module.
export { SCREENS as screens } from '../../../src/screens/screens';
