import { nativeElement } from '@motujs/native-islands';
import { designMeeting } from '../shared/scrums';

// The app's EditScreen, the sheet the detail screen presents for a scrum (motu's ScrumIslands.Edit,
// ../../Islands/Screens.swift): a form with the title field, the length slider, the theme picker and the
// attendees, Cancel and Done.
export const element = nativeElement({
  tag: 'x-edit',
  platform: 'ios',
  target: 'ScrumIslands.Edit',
  contract: {
    input: [{ name: 'scrum', default: designMeeting }],
    output: {},
  },
});
