import { nativeElement } from '@motujs/native-islands';

// The lab's list-style probe (../LabProbes/Sources/ListStyleProbe.swift), not a sample: one list in each style, with links.
export const element = nativeElement({
  tag: 'x-list-style-probe',
  platform: 'ios',
  target: 'LabProbes.ListStyleProbe',
  contract: { input: [{ name: 'style', default: '' }], output: {} },
});
