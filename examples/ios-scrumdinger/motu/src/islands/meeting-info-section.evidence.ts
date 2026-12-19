// Lagoon EVIDENCE for meeting-info-section: the UI tests' scrum, and DailyScrumTests'.
import type { Scenario } from '@motujs/runtime/mock';
import { designMeeting, testScrum } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'design meeting', seed: { scrum: designMeeting } },
  { name: 'ten minutes, seafoam', seed: { scrum: testScrum } },
];
