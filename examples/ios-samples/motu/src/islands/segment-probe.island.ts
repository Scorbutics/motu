import { nativeElement } from '@motujs/native-islands';

// The lab's segmented-picker probe (../LabProbes/Sources/SegmentProbe.swift), not a sample: segmented
// pickers at set widths with titles short and long, so the oracle's view tree says how a segmented
// control splits its width between its segments.
export const element = nativeElement({
  tag: 'x-segment-probe',
  platform: 'ios',
  target: 'LabProbes.SegmentProbe',
  contract: { input: [], output: {} },
});
