import { nativeElement } from '@motujs/native-islands';

// The lab's row-height probe (../LabProbes/Sources/RowHeightProbe.swift), not a sample: list rows of known contents.
export const element = nativeElement({
  tag: 'x-row-height-probe',
  platform: 'ios',
  target: 'LabProbes.RowHeightProbe',
  contract: { input: [{ name: 'rows', default: 'shapes' }, { name: 'plain', default: false }], output: {} },
});
