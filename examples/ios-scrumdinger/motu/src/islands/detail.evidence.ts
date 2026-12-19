// Lagoon EVIDENCE for detail: the UI tests' scrum (DetailScrumTests), before and after a meeting.
import type { Scenario } from '@motujs/runtime/mock';
import { designMeeting, designMeetingWithHistory } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'design meeting', seed: { scrum: designMeeting } },
  { name: 'after a meeting', seed: { scrum: designMeetingWithHistory } },
];
