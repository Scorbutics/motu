import { nativeElement } from '@motujs/native-islands';

// The lab's controls probe (../LabProbes/Sources/ControlsProbe.swift), not a sample: controls in the states and styles apps use most: a disabled button, plain and borderless buttons.
// Counted among the most used APIs in open-source apps (oracle/coverage/weights.json).
export const element = nativeElement({
  tag: 'x-controls-probe',
  platform: 'ios',
  target: 'LabProbes.ControlsProbe',
  contract: { input: [], output: {} },
});
