// Lagoon EVIDENCE for meeting-header: the view's own preview (MeetingHeaderView.swift), and the UI tests'
// thirty-minute scrum as it starts.
import type { Scenario } from '@motujs/runtime/mock';
import { designMeeting } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'a minute in', seed: { secondsElapsed: 60, secondsRemaining: 180, scrumTheme: 'bubblegum' } },
  { name: 'design meeting starting', seed: { secondsElapsed: 0, secondsRemaining: designMeeting.length, scrumTheme: designMeeting.theme } },
];
