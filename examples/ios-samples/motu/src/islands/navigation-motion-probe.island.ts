import { nativeElement } from '@motujs/native-islands';

// The lab's navigation motion probe (../LabProbes/Sources/NavigationMotionProbe.swift), not a sample: a push and a pop, sampled frame by frame (Motion.swift). It moves
// only when mounted with `run` (oracle/motion/run.mjs), and reports what it sampled as its `onReport` event
// when its `round` changes; every other capture draws it at rest.
export const element = nativeElement({
  tag: 'x-navigation-motion-probe',
  platform: 'ios',
  target: 'LabProbes.NavigationMotionProbe',
  contract: { input: ['run', 'round'], output: { onReport: 'report' } },
});
