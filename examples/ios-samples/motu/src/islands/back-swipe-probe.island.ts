import { nativeElement } from '@motujs/native-islands';

// The lab's back swipe probe (../LabProbes/Sources/BackSwipeProbe.swift), not a sample: a pushed level the script pops by a swipe from the screen's leading edge, sampled frame by frame. It moves
// only when mounted with `run` (oracle/motion/run.mjs), and reports what it sampled as its `onReport` event
// when its `round` changes; every other capture draws it at rest.
export const element = nativeElement({
  tag: 'x-back-swipe-probe',
  platform: 'ios',
  target: 'LabProbes.BackSwipeProbe',
  contract: { input: ['run', 'round'], output: { onReport: 'report' } },
});
