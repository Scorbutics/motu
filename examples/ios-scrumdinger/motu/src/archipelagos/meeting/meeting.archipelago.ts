// SURVEY of the meeting screen (MeetingScreen, upstream/Library/Sources/Scrum/Meeting/MeetingScreen+View.swift):
//
//   region     the meeting screen: MeetingScreen's column of header, timer and footer.                   stated (the app)
//   header     MeetingHeaderView — SHOWS the progress, seconds elapsed and remaining: an island.           stated
//   timer      MeetingTimerView — SHOWS the speaker ring and who is speaking: an island.                   stated
//   footer     MeetingFooterView — SHOWS which speaker of how many and ACTS (skip): an island.            stated
//   host       MeetingLayout — MeetingScreen's arrangement, ARRANGES only: the region's ROOT (motu's,      inferred
//              ../../../../Islands/MeetingRegion.swift: MeetingScreen takes no views, so its arrangement is
//              restated with places; its timer, speech recording and sounds are not part of this region).
//              MeetingHost composes it as MeetingScreen does.
//   speakers, scrumTheme, secondsElapsed, secondsRemaining
//              HOST-FED: the scrum MeetingScreen runs, and its clock.                                     stated
//   activeSpeaker
//              OWNED by footer: in the app the skip moves MeetingScreen's clock to the next speaker's     inferred
//              turn; here the footer reports that speaker, and the timer and the footer show it.
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { MeetingRegion, ProducedMeetingKeys } from './meeting.region';

export const meetingArchipelago = archipelago<MeetingRegion, ElementTypes, ProducedMeetingKeys>()(
  {
    id: 'meeting',
    // MeetingLayout(theme, header, timer, footer), in Islands/MeetingRegion.swift.
    root: nativeRoot({ platform: 'ios', target: 'ScrumIslands.MeetingLayout' }),
    slots: { header: 'header', timer: 'timer', footer: 'footer' },
    islands: [
      { slot: 'header', element: 'x-meeting-header', bind: ['secondsElapsed', 'secondsRemaining', 'scrumTheme'] },
      { slot: 'timer', element: 'x-meeting-timer', bind: ['activeSpeaker', 'speakers', 'scrumTheme'] },
      { slot: 'footer', element: 'x-meeting-footer', bind: ['activeSpeaker', 'speakers'], writes: { skip: 'activeSpeaker' } },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
