import { nativeElement } from '@motujs/native-islands';
import { designMeeting } from '../shared/scrums';

// The app's MeetingInfoSection(scrum:startMeetingAction:), unchanged: the detail list's first section,
// start the meeting, its length and theme. ../upstream/Library/Sources/Scrum/Detail/Subviews/MeetingInfoSection.swift
// Mounted through motu's wrapper in ../../../Islands/MeetingInfo.swift: the app's view is main-actor isolated,
// so the registry may not construct it.

export const element = nativeElement({
  tag: 'x-meeting-info-section',
  platform: 'ios',
  target: 'ScrumIslands.MeetingInfo',
  contract: {
    input: [{ name: 'scrum', default: designMeeting }],
    output: { startMeetingAction: 'start-meeting' },
  },
});
