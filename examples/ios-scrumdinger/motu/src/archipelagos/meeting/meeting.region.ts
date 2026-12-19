import type { Attendee } from '../../shared/scrums';

/** The meeting screen's region state (MeetingScreen, upstream/Library/Sources/Scrum/Meeting/MeetingScreen.swift). */
export interface MeetingRegion {
  /** HOST-FED: the scrum's attendees, in order (MeetingScreen's `scrum.attendees`). */
  speakers: Attendee[];
  /** HOST-FED: the scrum's theme, a Theme's raw value. */
  scrumTheme: string;
  /** HOST-FED: MeetingScreen's clock, which its timer moves. */
  secondsElapsed: number;
  secondsRemaining: number;
  /** Who is speaking. PRODUCED by `footer` (its `skip`: the speaker the skip moves to). */
  activeSpeaker: Attendee | null;
}

/** Keys an island writes; the page may not assign them. */
export type ProducedMeetingKeys = 'activeSpeaker';
