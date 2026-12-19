import { nativeElement } from '@motujs/native';

// The app's AttendeeSection(attendees:), unchanged: the detail list's attendees, one row each.
// ../upstream/Library/Sources/Scrum/Detail/Subviews/AttendeeSection.swift
export const element = nativeElement({
  tag: 'x-attendee-section',
  platform: 'ios',
  target: 'Scrum.AttendeeSection',
  contract: {
    input: [{ name: 'attendees', default: [] }],
    output: {},
  },
});
