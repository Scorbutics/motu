// Lagoon EVIDENCE for meeting-timer: the view's own previews (MeetingTimerView.swift).
import type { Scenario } from '@motujs/runtime/mock';
import { bob, jane, john } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'active speaker, recording', seed: { activeSpeaker: john, speakers: [john, jane, bob], scrumTheme: 'yellow', isRecording: true } },
  { name: 'no active speaker', seed: { activeSpeaker: null, speakers: [john, jane], scrumTheme: 'yellow', isRecording: false } },
];
