import { nativeElement } from '@motujs/native-islands';
import { designMeeting } from '../shared/scrums';

// The app's ScrumCard(_ scrum: DailyScrum), unchanged: a scrum's row in the list, its title, attendee count
// and length. ../upstream/Library/Sources/Scrum/Subviews/ScrumCard.swift, mounted through motu's Card
// (../../../Islands/Card.swift): the app's init is main-actor isolated, so the registry may not call it.
export const element = nativeElement({
  tag: 'x-scrum-card',
  platform: 'ios',
  target: 'ScrumIslands.Card',
  contract: {
    input: [{ name: 'scrum', default: designMeeting }],
    output: {},
  },
});
