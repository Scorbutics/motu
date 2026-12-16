// Lagoon EVIDENCE for check-in: before the inspector checks in, and once checked in. InspectionActivity
// never disables the button alone: onLocationChanged first says where the check-in happened
// (R.string.checked_in, "Checked in at %1$s · %2$d m from the site (±%3$d m)"), then calls setCheckedIn.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'not checked in', seed: {} },
  { name: 'checked in', seed: { status: ['Checked in at 09:14 · 12 m from the site (±6 m)', false], checkedIn: true } },
];
