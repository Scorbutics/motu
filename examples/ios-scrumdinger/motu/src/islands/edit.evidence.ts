// Lagoon EVIDENCE for edit: the UI tests' scrum (EditScrumTests), and DailyScrumTests' with nobody yet.
import type { Scenario } from '@motujs/runtime/mock';
import { designMeeting, testScrum } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'design meeting', seed: { scrum: designMeeting } },
  { name: 'nobody yet', seed: { scrum: testScrum } },
];
