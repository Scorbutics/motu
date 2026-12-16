// The inspection region's FLOWS. Everything is host-fed: InspectionActivity hands each Fragment what it
// learned (a reading, a check-in), so a flow provides what the Activity would hand, and asserts what the
// Fragments make of it.
import type { RegionScenario } from '@motujs/runtime/mock';
import { checklist, inspectionOf, sites } from '../../shared/round';

const first = inspectionOf(sites[0]);

export const scenarios: RegionScenario[] = [
  {
    name: "the round's first site, as the inspection opens",
    steps: [
      {
        expectRender: {
          site: first.name,
          checkin: 'CHECK IN',
          checklist: checklist[0],
          tilt: `Expected ${first.expected}° ± 3°`,
          photos: 'No photos yet',
        },
      },
    ],
  },
  {
    name: 'a reading within tolerance',
    steps: [{ provide: { angle: first.expected - 1 }, expectRender: { tilt: 'Within tolerance' } }],
  },
  {
    name: 'a reading out of tolerance',
    steps: [{ provide: { angle: first.expected + 8 }, expectRender: { tilt: 'Out of tolerance' } }],
  },
  {
    name: 'a site never inspected',
    steps: [{ provide: { ...inspectionOf(sites[1]) }, expectRender: { site: 'Never inspected' } }],
  },
  {
    // R.string.location_off, as InspectionActivity hands it when Location is off.
    name: 'check-in with Location off',
    steps: [{ provide: { checkInStatus: ['GPS is off. Turn on Location to check in.', true] }, expectRender: { checkin: 'GPS is off. Turn on Location to check in.' } }],
  },
];
