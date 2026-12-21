import { nativeElement } from '@motujs/native-islands';

// The lab's rounded-corner probe (../LabProbes/Sources/CornerProbe.swift), not a sample: continuous
// and circular rounded rectangles side by side, solid over white, so the oracle's pixels trace the
// curve of a continuous corner.
export const element = nativeElement({
  tag: 'x-corner-probe',
  platform: 'ios',
  target: 'LabProbes.CornerProbe',
  contract: { input: [], output: {} },
});
