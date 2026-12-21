import { nativeElement } from '@motujs/native-islands';
import { designMeeting } from '../shared/scrums';

// The app's DetailScreen, as the list pushes it for a scrum (motu's ScrumIslands.Detail, ../../Islands/Screens.swift):
// the meeting's info, its attendees and its history, the Edit button.
export const element = nativeElement({
  tag: 'x-detail',
  platform: 'ios',
  target: 'ScrumIslands.Detail',
  contract: {
    input: [{ name: 'scrum', default: designMeeting }],
    output: {},
  },
});
