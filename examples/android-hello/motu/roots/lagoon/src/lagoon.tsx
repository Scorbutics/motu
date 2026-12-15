// Lagoon overrides for the Android example. Everything a native island needs is in the renderer
// (motu/android) and in the region's evidence; what is set here is where each region STARTS.
import type { LagoonOverrides } from '@motujs/react';
import { addExpenseArchipelago } from '../../../src/archipelagos/add-expense/add-expense.archipelago';
import { balancesArchipelago } from '../../../src/archipelagos/balances/balances.archipelago';
import { groupArchipelago } from '../../../src/archipelagos/group/group.archipelago';
import { peopleArchipelago } from '../../../src/archipelagos/people/people.archipelago';
import { expenses, groupName, members, startDraft } from '../../../src/shared/sample';

// Each region starts where its Activity does on a first launch: LedgerStore's sample group
// (res/raw/sample_group.json), nobody picked as "me", the list unfiltered, and AddExpenseActivity's
// draft with no payer, split between everyone.
export const regions: LagoonOverrides['regions'] = {
  [groupArchipelago.id]: { seed: { groupName, members, expenses } },
  [addExpenseArchipelago.id]: { seed: { members, draft: startDraft } },
  [balancesArchipelago.id]: { seed: { members, expenses } },
  [peopleArchipelago.id]: { seed: { members } },
};

// The app's screens (src/screens/screens.ts): the gallery reads them from this module.
export { SCREENS as screens } from '../../../src/screens/screens';
