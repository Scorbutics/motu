import { nativeElement } from '@motujs/native-islands';

// The lab's animation curves probe (../LabProbes/Sources/AnimationCurvesProbe.swift), not a sample: the animations apps ask for most, each moving a marker, sampled frame by frame, and the spring presets' own curves. It moves
// only when mounted with `run` (oracle/motion/run.mjs), and reports what it sampled as its `onReport` event
// when its `round` changes; every other capture draws it at rest.
export const element = nativeElement({
  tag: 'x-animation-curves-probe',
  platform: 'ios',
  target: 'LabProbes.AnimationCurvesProbe',
  contract: { input: ['run', 'round'], output: { onReport: 'report' } },
});
