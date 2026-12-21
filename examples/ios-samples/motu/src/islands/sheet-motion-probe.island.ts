import { nativeElement } from '@motujs/native-islands';

// The lab's sheet motion probe (../LabProbes/Sources/SheetMotionProbe.swift), not a sample: a sheet presented and dismissed, then an alert, sampled frame by frame. It moves
// only when mounted with `run` (oracle/motion/run.mjs), and reports what it sampled as its `onReport` event
// when its `round` changes; every other capture draws it at rest.
export const element = nativeElement({
  tag: 'x-sheet-motion-probe',
  platform: 'ios',
  target: 'LabProbes.SheetMotionProbe',
  contract: { input: ['run', 'round'], output: { onReport: 'report' } },
});
