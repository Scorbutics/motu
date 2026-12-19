// Lagoon EVIDENCE for theme-row: the UI tests' themes (Orange, Oxblood) and DailyScrumTests' (Seafoam).
import type { Scenario } from '@motujs/runtime/mock';
import { designMeeting, testScrum } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'orange', seed: { scrumTheme: designMeeting.theme } },
  { name: 'seafoam', seed: { scrumTheme: testScrum.theme } },
  // AddScrumRobot's other theme button.
  { name: 'oxblood', seed: { scrumTheme: 'oxblood' } },
];
