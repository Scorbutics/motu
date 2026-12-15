// The people region's FLOWS. `me` is the list's own write; `members` is the host's, moved when
// PeopleActivity stores someone added.
import type { RegionScenario } from '@motujs/runtime/mock';
import { members } from '../../shared/sample';

export const scenarios: RegionScenario[] = [
  {
    name: 'each slot renders its own island',
    steps: [{ expectRender: { people: 'Chloé', add: 'Joins Ana, Ben, Chloé and Dev' } }],
  },
  {
    name: 'picking yourself',
    steps: [{ click: 'Ben', expect: { me: 'ben' }, expectRender: { people: 'This is me' } }],
  },
  {
    name: 'someone added joins the list',
    steps: [{ provide: { members: [...members, { id: 'eve', name: 'Eve' }] }, expectRender: { people: 'Eve', add: 'Joins Ana, Ben, Chloé, Dev and Eve' } }],
  },
];
