import { nativeElement } from '@motujs/native-islands';

// The lab's font-weight probe (../LabProbes/Sources/WeightProbe.swift), not a sample: a line of text
// at each Font.Weight and the samples' sizes, over colour fills whose frames the oracle reports, so
// its widths can say which point of the lab font's weight axis each weight is set at.
export const element = nativeElement({
  tag: 'x-weight-probe',
  platform: 'ios',
  target: 'LabProbes.WeightProbe',
  contract: { input: [], output: {} },
});
