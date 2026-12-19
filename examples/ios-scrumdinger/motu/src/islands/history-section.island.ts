import { nativeElement } from '@motujs/native';

// The app's HistorySection(history:onHistoryTap:), unchanged: the detail list's past meetings, or that
// there are none yet. ../upstream/Library/Sources/Scrum/Detail/Subviews/HistorySection.swift
export const element = nativeElement({
  tag: 'x-history-section',
  platform: 'ios',
  target: 'Scrum.HistorySection',
  contract: {
    input: [{ name: 'history', default: [] }],
    output: { onHistoryTap: 'history-tap' },
  },
});
