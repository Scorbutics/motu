import { nativeElement } from '@motujs/native-islands';

// The lab's scroll motion probe (../LabProbes/Sources/ScrollMotionProbe.swift), not a sample: a long list the script pulls past its top edge and flings at three speeds, each drag sampled until the content rests. It moves
// only when mounted with `run` (oracle/motion/run.mjs), and reports what it sampled as its `onReport` event
// when its `round` changes; every other capture draws it at rest.
export const element = nativeElement({
  tag: 'x-scroll-motion-probe',
  platform: 'ios',
  target: 'LabProbes.ScrollMotionProbe',
  contract: { input: ['run', 'round'], output: { onReport: 'report' } },
});
