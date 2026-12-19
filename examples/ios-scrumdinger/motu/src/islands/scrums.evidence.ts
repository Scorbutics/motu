// Lagoon EVIDENCE for scrums: a first launch (nothing saved), and the app after the UI tests created their scrum.
import type { Scenario } from '@motujs/runtime/mock';
import { designMeeting, testScrum } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'first launch', seed: { scrums: [] } },
  { name: 'design meeting saved', seed: { scrums: [designMeeting] } },
  { name: 'two scrums', seed: { scrums: [designMeeting, testScrum] } },
];
