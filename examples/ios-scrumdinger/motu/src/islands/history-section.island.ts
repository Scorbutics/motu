import { nativeElement } from '@motujs/native-islands';

// The app's HistorySection(history:onHistoryTap:), unchanged: the detail list's past meetings, or that
// there are none yet. ../upstream/Library/Sources/Scrum/Detail/Subviews/HistorySection.swift
// Mounted through motu's wrapper in ../../../Islands/HistoryList.swift: the app's view is main-actor isolated,
// so the registry may not construct it.

export const element = nativeElement({
  tag: 'x-history-section',
  platform: 'ios',
  target: 'ScrumIslands.HistoryList',
  contract: {
    input: [{ name: 'history', default: [] }],
    output: { onHistoryTap: 'history-tap' },
  },
});
