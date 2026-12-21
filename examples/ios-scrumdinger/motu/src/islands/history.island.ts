import { nativeElement } from '@motujs/native-islands';
import { mockHistory } from '../shared/scrums';

// The app's HistoryScreen, as the detail screen pushes it for a past meeting (motu's ScrumIslands.HistoryDetail,
// ../../Islands/Screens.swift): who attended, and the transcript.
export const element = nativeElement({
  tag: 'x-history',
  platform: 'ios',
  target: 'ScrumIslands.HistoryDetail',
  contract: {
    input: [{ name: 'history', default: mockHistory }],
    output: {},
  },
});
