import { nativeElement } from '@motujs/native-islands';

// The app's MeetingHeaderView (motu's ScrumIslands.MeetingHeader only calls it, ../../Islands/MeetingHeader.swift):
// the meeting's progress, seconds elapsed and minutes remaining.
export const element = nativeElement({
  tag: 'x-meeting-header',
  platform: 'ios',
  target: 'ScrumIslands.MeetingHeader',
  contract: {
    input: ['secondsElapsed', 'secondsRemaining', 'scrumTheme'],
    output: {},
  },
});
