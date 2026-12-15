// The group region's FLOWS. The coupling is `filter`: the filter island writes it, the expense list
// shows one person's part. The host feeds the group and "me"; the summary shows where "me" stands.
// Data is the app's sample group (src/shared/sample.ts → res/raw/sample_group.json).
import type { RegionScenario } from '@motujs/runtime/mock';

export const scenarios: RegionScenario[] = [
  {
    name: 'each slot renders its own island',
    steps: [{ expectRender: { summary: 'Lisbon weekend', filter: 'Everyone', expenses: 'Dinner in Alfama', actions: 'Add expense' } }],
  },
  {
    name: "picking a person shows their part of each expense",
    steps: [
      { click: 'Ben', expect: { filter: 'ben' }, expectRender: { expenses: "Ben's part: €32.10" } },
      { click: 'Everyone', expect: { filter: null }, expectRender: { expenses: 'Pastéis de nata' } },
    ],
  },
  {
    name: 'knowing who you are shows where you stand',
    steps: [
      { provide: { me: 'ana' }, expectRender: { summary: 'You are owed €212.06' } },
      { provide: { me: 'dev' }, expectRender: { summary: 'You owe €96.68' } },
    ],
  },
];
