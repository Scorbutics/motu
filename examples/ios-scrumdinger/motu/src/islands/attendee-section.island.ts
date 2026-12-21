import { nativeElement } from '@motujs/native-islands';

// The app's AttendeeSection(attendees:), unchanged: the detail list's attendees, one row each.
// ../upstream/Library/Sources/Scrum/Detail/Subviews/AttendeeSection.swift
// Mounted through motu's wrapper in ../../../Islands/Attendees.swift: the app's view is main-actor isolated,
// so the registry may not construct it.

export const element = nativeElement({
  tag: 'x-attendee-section',
  platform: 'ios',
  target: 'ScrumIslands.Attendees',
  contract: {
    input: [{ name: 'attendees', default: [] }],
    output: {},
  },
});
