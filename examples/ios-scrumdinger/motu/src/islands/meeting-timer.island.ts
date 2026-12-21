import { nativeElement } from '@motujs/native-islands';

// The app's MeetingTimerView (motu's ScrumIslands.MeetingTimer only calls it, ../../Islands/MeetingTimer.swift):
// the meeting's ring, a SpeakerArc per speaker done, who is speaking and whether it is transcribed.
export const element = nativeElement({
  tag: 'x-meeting-timer',
  platform: 'ios',
  target: 'ScrumIslands.MeetingTimer',
  contract: {
    input: ['activeSpeaker', 'speakers', 'scrumTheme', 'isRecording'],
    output: {},
  },
});
