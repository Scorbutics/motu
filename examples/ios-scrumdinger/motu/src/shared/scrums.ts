// The app's own SCRUMS, as its tests and previews make them: evidence takes its data from here, in the
// field names of the app's Codable models (upstream/Models/Sources/Models/DailyScrum.swift, History.swift).

/** `DailyScrum.Attendee: Codable { id, name }`. */
export interface Attendee {
  id: string;
  name: string;
}

/** `History: Codable { id, date, attendees, length, transcript? }` (date: seconds since 2001-01-01). */
export interface History {
  id: string;
  date: number;
  attendees: Attendee[];
  length: number;
  transcript?: string;
}

/** `DailyScrum: Codable { id, title, attendees, length, theme, history }`; `theme` is a Theme's raw value. */
export interface DailyScrum {
  id: string;
  title: string;
  attendees: Attendee[];
  length: number;
  theme: string;
  history: History[];
}

const attendee = (id: string, name: string): Attendee => ({ id: `A77E0000-0000-4000-8000-${id}`, name });

// The meeting previews' speakers (MeetingTimerView.swift, MeetingFooterView.swift): John, Jane and Bob.
export const john = attendee('000000000001', 'John');
export const jane = attendee('000000000002', 'Jane');
export const bob = attendee('000000000003', 'Bob');

// `History.mock()` (History.swift): Jon and Darla, five minutes, and the transcript it carries. Its date is
// `.now`; a lagoon state must draw the same frame every time, so one fixed day stands for it (the day the
// rebuild's models were written, 2025-02-15 09:00 UTC).
export const mockHistory: History = {
  id: 'B157C000-0000-4000-8000-000000000001',
  date: 761302800,
  attendees: [attendee('000000000004', 'Jon'), attendee('000000000005', 'Darla')],
  length: 300,
  transcript: "    Darla, would you like to start today? Sure, yesterday I reviewed Luis' PR\n    and met with the design team to finalize the UI...",
};

/** The UI tests' scrum (AppRobot.launchAppWithNewScrum): "Design Meeting", John, Alice and Bob, 30 minutes,
 *  the Orange theme. */
export const designMeeting: DailyScrum = {
  id: 'D5C10000-0000-4000-8000-000000000001',
  title: 'Design Meeting',
  attendees: [attendee('000000000011', 'John'), attendee('000000000012', 'Alice'), attendee('000000000013', 'Bob')],
  length: 1800,
  theme: 'orange',
  history: [],
};

/** The same scrum after the meeting `History.mock()` records. */
export const designMeetingWithHistory: DailyScrum = { ...designMeeting, history: [mockHistory] };

/** DailyScrumTests: "Test", ten minutes, Seafoam, nobody yet. */
export const testScrum: DailyScrum = {
  id: 'D5C10000-0000-4000-8000-000000000002',
  title: 'Test',
  attendees: [],
  length: 600,
  theme: 'seafoam',
  history: [],
};
