import { nativeElement } from '@motujs/native-islands';

// The lab's phase-animator probe (../LabProbes/Sources/PhaseAnimatorAppearProbe.swift), not a sample:
// phase animators triggered as they appear, each saying the phase it rests at.
export const element = nativeElement({
  tag: 'x-phase-animator-appear-probe',
  platform: 'ios',
  target: 'LabProbes.PhaseAnimatorAppearProbe',
  contract: { input: [], output: {} },
});
