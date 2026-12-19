// Lagoon EVIDENCE for scrum-card: the UI tests' scrum, and DailyScrumTests' (nobody yet).
import type { Scenario } from '@motujs/runtime/mock';
import { designMeeting, testScrum } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'design meeting', seed: { scrum: designMeeting } },
  { name: 'a scrum with nobody yet', seed: { scrum: testScrum } },
];
