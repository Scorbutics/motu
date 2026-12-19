// Lagoon EVIDENCE for attendee-section: the UI tests' attendees, and nobody.
import type { Scenario } from '@motujs/runtime/mock';
import { designMeeting } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'john, alice and bob', seed: { attendees: designMeeting.attendees } },
  { name: 'nobody', seed: { attendees: [] } },
];
