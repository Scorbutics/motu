import { nativeElement } from '@motujs/native-islands';

// The app's MeetingFooterView (motu's ScrumIslands.MeetingFooter only calls it, ../../Islands/MeetingFooter.swift):
// which speaker of how many, and the button that skips to the next; `onSkip` reports the speaker it moves to.
export const element = nativeElement({
  tag: 'x-meeting-footer',
  platform: 'ios',
  target: 'ScrumIslands.MeetingFooter',
  contract: {
    input: ['activeSpeaker', 'speakers'],
    output: { onSkip: 'skip' },
  },
});
