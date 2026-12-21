import { nativeElement } from '@motujs/native-islands';

// The lab's keyframe-animator probe (../LabProbes/Sources/KeyframeAnimatorProbe.swift), not a sample:
// keyframe animators at rest, each saying the value it rests at.
export const element = nativeElement({
  tag: 'x-keyframe-animator-probe',
  platform: 'ios',
  target: 'LabProbes.KeyframeAnimatorProbe',
  contract: { input: [], output: {} },
});
