// Lagoon overrides for the old-app example. Everything a View island needs is in the renderer
// (motu/android) and in the region's evidence; what is set here is where each region STARTS.
import type { LagoonOverrides } from '@motujs/react';
import { inspectionArchipelago } from '../../../src/archipelagos/inspection/inspection.archipelago';
import { checklist, inspectionOf, sites } from '../../../src/shared/round';

// The inspection starts where InspectionActivity does when the round's first site is opened: the site
// from the database a first launch seeds (res/raw/todays_round.json), the office's form, no reading yet
// and no check-in.
export const regions: LagoonOverrides['regions'] = {
  [inspectionArchipelago.id]: {
    seed: { ...inspectionOf(sites[0]), checklist, angle: null, checkInStatus: null, checkedIn: false },
  },
};

// The app's screens (src/screens/screens.ts): the gallery reads them from this module.
export { SCREENS as screens } from '../../../src/screens/screens';
