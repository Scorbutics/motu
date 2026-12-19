import { nativeElement } from '@motujs/native';
import { designMeeting } from '../shared/scrums';

// The app's MeetingInfoSection(scrum:startMeetingAction:), unchanged: the detail list's first section,
// start the meeting, its length and theme. ../upstream/Library/Sources/Scrum/Detail/Subviews/MeetingInfoSection.swift
export const element = nativeElement({
  tag: 'x-meeting-info-section',
  platform: 'ios',
  target: 'Scrum.MeetingInfoSection',
  contract: {
    input: [{ name: 'scrum', default: designMeeting }],
    output: { startMeetingAction: 'start-meeting' },
  },
});
