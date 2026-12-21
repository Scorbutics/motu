import { nativeElement } from '@motujs/native-islands';

// The lab's keyframe-curves probe (../LabProbes/Sources/KeyframeCurvesProbe.swift), not a sample:
// KeyframeTimeline's values for every kind of keyframe, alone and beside the others.
export const element = nativeElement({
  tag: 'x-keyframe-curves-probe',
  platform: 'ios',
  target: 'LabProbes.KeyframeCurvesProbe',
  contract: { input: [], output: {} },
});
