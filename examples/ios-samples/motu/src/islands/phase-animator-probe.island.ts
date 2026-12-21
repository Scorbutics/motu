import { nativeElement } from '@motujs/native-islands';

// The lab's phase-animator probe (../LabProbes/Sources/PhaseAnimatorProbe.swift), not a sample:
// phase animators at rest, each saying the phase it rests at.
export const element = nativeElement({
  tag: 'x-phase-animator-probe',
  platform: 'ios',
  target: 'LabProbes.PhaseAnimatorProbe',
  contract: { input: [], output: {} },
});
