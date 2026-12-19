// Lagoon EVIDENCE for meeting-footer: the view's own previews (MeetingFooterView.swift).
import type { Scenario } from '@motujs/runtime/mock';
import { bob, jane, john } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'no speakers', seed: { activeSpeaker: null, speakers: [] } },
  { name: 'one speaker', seed: { activeSpeaker: john, speakers: [john] } },
  { name: 'multiple speakers', seed: { activeSpeaker: john, speakers: [john, jane, bob] } },
  { name: 'last speaker', seed: { activeSpeaker: bob, speakers: [john, jane, bob] } },
];
